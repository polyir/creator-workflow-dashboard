// Voice, image, video, music, sound effect and transcription calls on whichever service is connected for
// the job (Connections page → "Which service does what"). Used by bin/media.mjs, which runs call.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawn } from 'node:child_process'
import { setTimeout as pause } from 'node:timers/promises'
import { cliCommand, definition, elevenUrl, llmConnection, route, saved, secretOf } from './connections.mjs'
import { HOME, childEnv, killTree } from './platform.mjs'

const ELEVEN = elevenUrl()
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

// ——— ElevenLabs images and video (Pro plan or above) ———
const inline = file => ({ type: 'inline_base64', content_base64: fs.readFileSync(file).toString('base64'), mime_type: mimeOf(file) })
const PRO = 'ElevenLabs images and video need a Pro plan or above. Make pictures with Codex instead, and build the video from them with: node bin/assemble.mjs help'

export async function elevenFlow(kind, body, out, note = () => {}) {
  const headers = { 'xi-api-key': secretOf('elevenlabs') }
  let job
  try { job = await (await request(`${ELEVEN}/flows/${kind}`, json(headers, body))).json() } catch (err) {
    throw new Error(/HTTP 402/.test(err.message) ? PRO : err.message)
  }
  note(`generation_id: ${job.id}`)
  for (let i = 0; job.status !== 'completed'; i++) {
    if (job.status === 'failed') throw new Error(`ElevenLabs ${kind}: ${job.error_message ?? job.failure_reason}`)
    if (i > 450) throw new Error(`ElevenLabs ${kind} did not finish; its id is ${job.id}`)
    await pause(Number(process.env.STUDIO_POLL_MS ?? 4000))
    job = await (await request(`${ELEVEN}/flows/${kind}/${encodeURIComponent(job.id)}`, { headers })).json()
  }
  return { generation_id: job.id, file: await download(job.content_url, out) }
}

/** The request for a clip: a talking head when there is audio, else a text- or image-to-video clip. */
export function elevenVideoBody(model, args) {
  if (args.audio) {
    if (!args.image) throw new Error('a talking head needs both --image (the face) and --audio')
    return { model_id: /aurora/.test(model) ? model : 'creatify-aurora', image: inline(args.image), audio: inline(args.audio), resolution: '720p' }
  }
  const seconds = Number(args.seconds) || (/^veo/.test(model) ? 8 : 5)
  return {
    model_id: model, prompt: args.prompt, aspect_ratio: args.aspect ?? '9:16', resolution: '720p',
    duration_secs: /^veo/.test(model) ? [4, 6, 8].find(d => d >= seconds) ?? 8 : Math.round(seconds),
    ...(args.image ? { start_frame: inline(args.image) } : {}),
  }
}

// ——— images with Codex, on the person's ChatGPT plan ———
const PICTURE = /\.(png|jpe?g|webp)$/i
/** Picture files under `dir` written after `since`, newest first. */
function pictures(dir, since, depth = 2) {
  let entries = []
  try { entries = fs.readdirSync(dir, { withFileTypes: true }) } catch { return [] }
  return entries.flatMap(e => {
    const full = path.join(dir, e.name)
    if (e.isDirectory()) return depth ? pictures(full, since, depth - 1) : []
    return PICTURE.test(e.name) && fs.statSync(full).mtimeMs >= since ? [full] : []
  }).sort((a, b) => fs.statSync(b).mtimeMs - fs.statSync(a).mtimeMs)
}

async function codexImage(args, out, note) {
  const cmd = cliCommand('codex')
  if (!cmd) throw new Error('Codex is not installed; open the Connections page')
  const work = fs.mkdtempSync(path.join(os.tmpdir(), 'studio-image-'))
  const since = Date.now() - 2000
  const aspect = args.aspect ?? '9:16'
  const prompt = `Use your built-in image generation tool to make exactly one picture with aspect ratio ${aspect}${args.image ? ', based on the attached picture' : ''}. Save it as image.png in the current folder. Do not draw it with code and do nothing else.\n\nThe picture: ${args.prompt}`
  note('codex: drawing (this can take a few minutes)')
  try {
    let log = ''
    await new Promise((ok, fail) => {
      const flags = ['exec', '--skip-git-repo-check', '--sandbox', 'workspace-write', '-C', work, ...(args.image ? [`--image=${path.resolve(args.image)}`] : []), '-']
      const child = spawn(cmd.file, [...cmd.args, ...flags], { env: childEnv(), detached: process.platform !== 'win32', windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] })
      const timer = setTimeout(() => { killTree(child.pid); fail(new Error('Codex took more than 10 minutes to draw')) }, 600_000)
      for (const stream of [child.stdout, child.stderr]) stream.on('data', d => { log = (log + d).slice(-4000) })
      child.on('error', fail)
      child.on('close', () => { clearTimeout(timer); ok() })
      child.stdin.on('error', () => {})
      child.stdin.end(prompt)
    })
    // Codex keeps its own copy under generated_images; used when it did not copy the picture into the folder.
    const made = pictures(work, since).find(f => path.basename(f) !== path.basename(args.image ?? ''))
      ?? pictures(path.join(process.env.CODEX_HOME ?? path.join(HOME, '.codex'), 'generated_images'), since)[0]
    if (!made) throw new Error(`Codex made no picture: ${log.trim().split('\n').slice(-4).join(' ').slice(-400)}`)
    return { file: write(out, fs.readFileSync(made)) }
  } finally {
    fs.rmSync(work, { recursive: true, force: true })
  }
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
  if (r.provider === 'codex') return done(await codexImage(args, out, note))

  if (definition(r.provider)?.custom) {
    const values = { prompt: args.prompt ?? args.text, text: args.text ?? args.prompt, voice: args.voice || r.voice, model, image: args.image ? dataUri(args.image) : args.file ? dataUri(args.file) : '' }
    return done(await custom(r.provider, values, out, extra))
  }
  if (r.provider === 'elevenlabs') {
    const headers = { 'xi-api-key': secretOf('elevenlabs') }
    if (cap === 'voice') {
      // With no voice chosen anywhere, the first one of the account speaks.
      const voice = args.voice || r.voice || (await voices())[0]?.id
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
    if (cap === 'image') return done(await elevenFlow('image', { model_id: model, prompt: args.prompt, aspect_ratio: args.aspect ?? '9:16', ...(args.image ? { images: [inline(args.image)] } : {}), ...extra }, out, note))
    if (cap === 'video') {
      const body = { ...elevenVideoBody(model, args), ...extra }
      return done({ ...(await elevenFlow('video', body, out, note)), model: body.model_id })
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
