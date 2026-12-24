// Voice, image, video, music, sound effect and transcription calls on whichever service is connected for
// the job (Connections page → "Which service does what"). Used by bin/media.mjs, which runs call.
import fs from 'node:fs'
import path from 'node:path'
import { setTimeout as pause } from 'node:timers/promises'
import { definition, llmConnection, route, saved, secretOf } from './connections.mjs'

const ELEVEN = 'https://api.elevenlabs.io/v1'
const MIME = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.gif': 'image/gif', '.mp3': 'audio/mpeg', '.wav': 'audio/wav', '.m4a': 'audio/mp4', '.mp4': 'video/mp4', '.mov': 'video/quicktime', '.webm': 'video/webm' }
const mimeOf = f => MIME[path.extname(f).toLowerCase()] ?? 'application/octet-stream'
export const dataUri = file => `data:${mimeOf(file)};base64,${fs.readFileSync(file).toString('base64')}`

async function request(url, options = {}, timeout = 600_000) {
  const res = await fetch(url, { signal: AbortSignal.timeout(timeout), ...options })
  if (!res.ok) throw new Error(`HTTP ${res.status} from ${new URL(url).host}: ${(await res.text()).slice(0, 400)}`)
  return res
}
const json = (headers, data) => ({ method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(data) })

function write(out, data) {
  fs.mkdirSync(path.dirname(path.resolve(out)), { recursive: true })
  fs.writeFileSync(out, data)
  return out
}
async function download(url, out) {
  if (url.startsWith('data:')) return write(out, Buffer.from(url.slice(url.indexOf(',') + 1), 'base64'))
  if (!url.startsWith('https://') && !url.startsWith('http://127.') && !url.startsWith('http://localhost')) throw new Error(`refusing to download ${url.slice(0, 60)}`)
  return write(out, Buffer.from(await (await request(url)).arrayBuffer()))
}

export const get = (value, keys) => String(keys ?? '').split('.').filter(Boolean).reduce((v, k) => v?.[k], value)

/** The first media link in a provider's answer. */
export function findUrl(value) {
  if (typeof value === 'string') return /^https:\/\/\S+\.(png|jpe?g|webp|gif|mp4|mov|webm|mp3|wav|m4a|ogg)(\?\S*)?$/i.test(value) ? value : null
  if (!value || typeof value !== 'object') return null
  for (const key of ['video', 'image', 'audio', 'audio_file', 'images', 'output', 'outputs', 'result']) {
    const item = [value[key]].flat()[0]
    if (typeof item?.url === 'string') return item.url
  }
  for (const v of Object.values(value)) { const found = findUrl(v); if (found) return found }
  return null
}

// ——— fal ———
const falAuth = () => ({ Authorization: `Key ${secretOf('fal')}` })
export async function fal(model, input, out, note = () => {}) {
  if (!/^[\w.-]+(\/[\w.-]+)+$/.test(model)) throw new Error('give the fal endpoint id from the model page, e.g. fal-ai/flux/dev')
  const job = await (await request(`https://queue.fal.run/${model}`, json(falAuth(), input))).json()
  note(`request_id: ${job.request_id}`)
  const queued = u => { if (new URL(u).host !== 'queue.fal.run') throw new Error('unexpected fal status address'); return u }
  for (;;) {
    const s = await (await request(queued(job.status_url), { headers: falAuth() })).json()
    if (s.status === 'COMPLETED') break
    if (!['IN_QUEUE', 'IN_PROGRESS'].includes(s.status)) throw new Error(`fal job ${s.status}`)
    await pause(4000)
  }
  const result = await (await request(queued(job.response_url), { headers: falAuth() })).json()
  const url = findUrl(result)
  if (out && !url) throw new Error(`no file in the answer: ${JSON.stringify(result).slice(0, 500)}`)
  return { request_id: job.request_id, file: out ? await download(url, out) : undefined, result: out ? undefined : result }
}

// ——— Hedra ———
export async function hedra(model, input, out, note = () => {}) {
  if (!/^[\w-]{1,128}$/.test(model)) throw new Error('give a Hedra model id')
  const key = secretOf('hedra')
  const auth = { Authorization: key.includes(':') ? `Key ${key}` : `Bearer ${key}` }
  let job = await (await request(`https://api.hedra.com/v3/models/${model}`, json(auth, { input }))).json()
  const id = job.job_id ?? job.id
  note(`job_id: ${id}`)
  while (!['COMPLETED', 'FAILED', 'CANCELLED'].includes(job.status)) {
    await pause(5000)
    job = await (await request(`https://api.hedra.com/v3/jobs/${encodeURIComponent(id)}`, { headers: auth })).json()
  }
  if (job.status !== 'COMPLETED') throw new Error(`Hedra job ${job.status}: ${JSON.stringify(job.error ?? '').slice(0, 300)}`)
  const url = findUrl(job)
  if (out && !url) throw new Error(`no file in the answer: ${JSON.stringify(job).slice(0, 500)}`)
  return { job_id: id, file: out ? await download(url, out) : undefined, result: out ? undefined : job }
}

// ——— a service added by the person ———
export const fill = (value, values) => {
  if (typeof value === 'string') return value.replace(/\{(prompt|text|voice|model|image|key)\}/g, (_, k) => values[k] ?? '')
  if (Array.isArray(value)) return value.map(v => fill(v, values))
  if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, fill(v, values)]))
  return value
}

export async function custom(id, values, out, extra = {}) {
  const c = saved(id)
  const all = { ...values, key: c.key ?? '' }
  const headers = fill(JSON.parse(c.headers || '{}'), all)
  const body = { ...fill(JSON.parse(c.body || '{}'), all), ...extra }
  let res = await request(c.url, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body), redirect: 'error' })
  if (!c.result && !c.pollUrl) return { file: write(out, Buffer.from(await res.arrayBuffer())) }
  let answer = await res.json()
  if (c.pollUrl) {
    const jobId = get(answer, c.idPath || 'id')
    if (!jobId) throw new Error(`no job id in the answer: ${JSON.stringify(answer).slice(0, 300)}`)
    const url = c.pollUrl.replace('{id}', encodeURIComponent(jobId))
    const done = c.doneValue || 'completed'
    for (let i = 0; ; i++) {
      answer = await (await request(url, { headers, redirect: 'error' })).json()
      const status = String(get(answer, c.statusPath || 'status') ?? '')
      if (status === done) break
      if (/fail|error|cancel/i.test(status) || i > 900) throw new Error(`the job did not finish: ${status}`)
      await pause(4000)
    }
  }
  const found = c.result ? get(answer, c.result) : findUrl(answer)
  if (typeof found !== 'string') throw new Error(`no result at «${c.result}»: ${JSON.stringify(answer).slice(0, 300)}`)
  return { file: found.startsWith('http') || found.startsWith('data:') ? await download(found, out) : write(out, Buffer.from(found, 'base64')) }
}

// ——— jobs ———
const need = (cap) => {
  const r = route(cap)
  if (!r) throw new Error(`no service is connected for «${cap}»; connect one on the Connections page`)
  return r
}
const openai = () => llmConnection('openai')

/** args: { prompt, text, voice, model, image, file, seconds, input } → { provider, model, file } */
export async function media(cap, args, note = () => {}) {
  const r = need(cap)
  const model = args.model || r.model
  const out = args.out || path.join('media', `${cap}-${Date.now()}.${{ voice: 'mp3', image: 'png', video: 'mp4', music: 'mp3', sfx: 'mp3', transcribe: 'json' }[cap]}`)
  const extra = args.input ?? {}
  const done = result => ({ provider: r.provider, model, ...result })

  if (definition(r.provider)?.custom) {
    const values = { prompt: args.prompt ?? args.text, text: args.text ?? args.prompt, voice: args.voice || r.voice, model, image: args.image ? dataUri(args.image) : args.file ? dataUri(args.file) : '' }
    return done(await custom(r.provider, values, out, extra))
  }
  if (r.provider === 'elevenlabs') {
    const headers = { 'xi-api-key': secretOf('elevenlabs') }
    if (cap === 'voice') {
      const voice = args.voice || r.voice
      if (!voice) throw new Error('give a voice id (--voice); list them with: media.mjs voices')
      const res = await request(`${ELEVEN}/text-to-speech/${encodeURIComponent(voice)}?output_format=mp3_44100_128`, json(headers, { text: args.text, model_id: model, ...extra }))
      return done({ file: write(out, Buffer.from(await res.arrayBuffer())) })
    }
    if (cap === 'transcribe') {
      const form = new FormData()
      form.set('model_id', model)
      form.set('file', await fs.openAsBlob(args.file, { type: mimeOf(args.file) }), path.basename(args.file))
      for (const [k, v] of Object.entries(extra)) form.set(k, String(v))
      return done({ file: write(out, await (await request(`${ELEVEN}/speech-to-text`, { method: 'POST', headers, body: form })).text()) })
    }
    const [endpoint, body] = cap === 'music'
      ? ['music', { prompt: args.prompt, force_instrumental: true, ...(args.seconds ? { music_length_ms: Math.round(args.seconds * 1000) } : {}), ...extra }]
      : ['sound-generation', { text: args.prompt, ...(args.seconds ? { duration_seconds: Number(args.seconds) } : {}), ...extra }]
    return done({ file: write(out, Buffer.from(await (await request(`${ELEVEN}/${endpoint}`, json(headers, body))).arrayBuffer())) })
  }
  if (r.provider === 'openai') {
    const c = openai()
    const headers = { Authorization: `Bearer ${secretOf('openai')}` }
    const base = c.isSaved ? c.base : 'https://api.openai.com/v1'
    if (cap === 'voice') {
      const res = await request(`${base}/audio/speech`, json(headers, { model, voice: args.voice || r.voice || 'alloy', input: args.text, ...extra }))
      return done({ file: write(out, Buffer.from(await res.arrayBuffer())) })
    }
    if (cap === 'transcribe') {
      const form = new FormData()
      form.set('model', model)
      form.set('file', await fs.openAsBlob(args.file, { type: mimeOf(args.file) }), path.basename(args.file))
      return done({ file: write(out, await (await request(`${base}/audio/transcriptions`, { method: 'POST', headers, body: form })).text()) })
    }
    const res = await (await request(`${base}/images/generations`, json(headers, { model, prompt: args.prompt, ...extra }))).json()
    const item = res.data?.[0]
    if (item?.b64_json) return done({ file: write(out, Buffer.from(item.b64_json, 'base64')) })
    return done({ file: await download(String(item?.url ?? ''), out) })
  }
  if (r.provider === 'gemini') {
    const parts = [{ text: args.prompt }, ...(args.image ? [{ inlineData: { mimeType: mimeOf(args.image), data: fs.readFileSync(args.image).toString('base64') } }] : [])]
    const res = await (await request(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`, json({ 'x-goog-api-key': secretOf('gemini') }, { contents: [{ parts }], ...extra }))).json()
    const data = res.candidates?.[0]?.content?.parts?.find(p => p.inlineData)?.inlineData.data
    if (!data) throw new Error('the answer had no image')
    return done({ file: write(out, Buffer.from(data, 'base64')) })
  }
  if (!model) throw new Error(`choose a ${r.name} model: pass --model, or set one on the Connections page`)
  const input = { ...(args.prompt ? { prompt: args.prompt } : {}), ...(args.image ? { image_url: dataUri(args.image) } : {}), ...(args.seconds ? { duration: Number(args.seconds) } : {}), ...extra }
  return done(await (r.provider === 'hedra' ? hedra : fal)(model, input, out, note))
}

export async function voices() {
  const r = need('voice')
  if (r.provider !== 'elevenlabs') return []
  const res = await (await request(`${ELEVEN}/voices`, { headers: { 'xi-api-key': secretOf('elevenlabs') } })).json()
  return res.voices.map(v => ({ id: v.voice_id, name: v.name, labels: v.labels }))
}
