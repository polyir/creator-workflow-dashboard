// The connections of this install: which services are set up, their keys, the models each one offers
// and which service does which media job. Keys live in .data/connections.json (owner-only file), are
// written from the Connections page and are never sent back to the browser.
import fs from 'node:fs'
import path from 'node:path'
import { execFile, execFileSync, spawn } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { APP, getUiLang } from './config.mjs'
import { store } from './lite/src/store.mjs'
import { check } from './lite/src/integrations.mjs'
import { finishOAuth, startOAuth } from './lite/src/oauth.mjs'
import { CAPABILITIES, CATALOG, CUSTOM } from './catalog.mjs'
import { HOME, childEnv, command, isMac, macKeychain } from './platform.mjs'

export const DATA = path.resolve(process.env.STUDIO_DATA ?? path.join(APP, '.data'))
let file = null
export const db = () => (file ??= store(DATA, 'connections.json', {}))

const L = text => text?.[getUiLang()] ?? text?.en ?? ''
const say = (fa, en) => (getUiLang() === 'en' ? en : fa)
const list = text => String(text ?? '').split(/[,\n]/).map(s => s.trim()).filter(Boolean)
const isCustom = id => /^custom-[a-z0-9]{6}$/.test(id)

/** The definition of a connection id: a catalog entry, or the form of a custom one. */
export function definition(id) {
  const found = CATALOG.find(p => p.id === id)
  if (found) return found
  if (!isCustom(id)) return null
  const saved = db().value[id]
  const type = saved?.type
  if (!type) return null
  return {
    ...CUSTOM[type], id, custom: type, name: saved.label,
    ...(type === 'llm' ? { protocol: saved.protocol } : { caps: [saved.cap] }),
  }
}

export const saved = id => db().value[id]

// ——— command line agents ———
const cliCache = new Map() // id → { at, value }
export const forgetCli = () => cliCache.clear()

/** Claude Code installed by the desktop app (macOS) or anywhere on PATH. */
export function claudeCommand() {
  if (process.env.DASHBOARD_CLI) return { file: process.env.DASHBOARD_CLI, args: [] }
  const appDir = path.join(HOME, 'Library/Application Support/Claude/claude-code')
  try {
    const versions = fs.readdirSync(appDir).filter(v => /^\d+\.\d+\.\d+$/.test(v))
      .sort((a, b) => a.split('.').map(Number).reduce((r, x, i) => r || x - b.split('.').map(Number)[i], 0)).reverse()
    for (const v of versions) {
      for (const h of fs.readdirSync(path.join(appDir, v))) {
        const p = path.join(appDir, v, h, 'claude.app/Contents/MacOS/claude')
        if (fs.existsSync(p)) return { file: p, args: [] }
      }
    }
  } catch {}
  return command('claude')
}
export const cliCommand = id => {
  if (id === 'claude-code') return claudeCommand()
  if (id === 'codex' && process.env.STUDIO_CODEX) return { file: process.execPath, args: [process.env.STUDIO_CODEX] }
  return command(id)
}

/** A long-lived token from `claude setup-token` in the Keychain, if the person stored one there. */
export const claudeEnv = () => {
  const token = macKeychain('claude-dashboard-oauth-token')
  return childEnv(token ? { CLAUDE_CODE_OAUTH_TOKEN: token } : {})
}

export function cliStatus(id, fresh = false) {
  const hit = cliCache.get(id)
  if (!fresh && hit && Date.now() - hit.at < (hit.value.loggedIn ? 60_000 : 5_000)) return hit.value
  const cmd = cliCommand(id)
  let value = { installed: !!cmd, loggedIn: false }
  if (cmd) {
    const args = id === 'claude-code' ? ['auth', 'status'] : ['login', 'status']
    try {
      const out = execFileSync(cmd.file, [...cmd.args, ...args], { env: id === 'claude-code' ? claudeEnv() : childEnv(), timeout: 20_000, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true }).toString()
      if (id === 'claude-code') {
        try { value.loggedIn = JSON.parse(out).loggedIn !== false } catch { value.loggedIn = true }
      } else value.loggedIn = !/not logged in/i.test(out)
    } catch {}
  }
  cliCache.set(id, { at: Date.now(), value })
  return value
}

/** Starts the CLI's own browser sign-in on this computer. */
export function cliLogin(id) {
  const cmd = cliCommand(id)
  if (!cmd) throw new Error(say('این برنامه نصب نیست.', 'This program is not installed.'))
  const args = id === 'claude-code' ? ['auth', 'login'] : ['login']
  const child = spawn(cmd.file, [...cmd.args, ...args], { env: childEnv(), detached: true, stdio: 'ignore', windowsHide: true })
  child.on('error', () => {})
  child.unref()
  cliCache.delete(id)
}

let agOk = { at: 0, value: false }
export function antigravityReady() {
  if (!isMac) return false
  if (Date.now() - agOk.at < 30_000) return agOk.value
  let value = false
  try { execFileSync('/bin/sh', [path.join(APP, 'bin', 'ag-env.sh')], { timeout: 10_000, stdio: 'ignore' }); value = true } catch {}
  agOk = { at: Date.now(), value }
  return value
}

// ——— secrets ———
const ENV = { openai: 'OPENAI_API_KEY', anthropic: 'ANTHROPIC_API_KEY', gemini: 'GEMINI_API_KEY', elevenlabs: 'ELEVENLABS_API_KEY', fal: 'FAL_KEY', hedra: 'HEDRA_API_KEY', treg: 'TREG_TOKEN', jev: 'JEV_API_KEY', openrouter: 'OPENROUTER_API_KEY', deepseek: 'DEEPSEEK_API_KEY', glm: 'ZAI_API_KEY' }

/** The key of a connection: the saved one, else the usual environment variable. */
export const secretOf = id => db().value[id]?.key || (ENV[id] ? process.env[ENV[id]] ?? '' : '')

/** treg and Jev read their token from the environment. */
export function exportSignalKeys() {
  for (const id of ['treg', 'jev']) {
    const key = db().value[id]?.key
    if (key) process.env[ENV[id]] = key
  }
}
exportSignalKeys()

// ——— language model connections ———
export function llmConnection(id) {
  const def = definition(id)
  if (def?.kind !== 'llm') return null
  const data = db().value[id] ?? {}
  return {
    id, name: def.name, protocol: def.protocol,
    base: String(data.base || def.fields.find(f => f.name === 'base')?.def || '').replace(/\/+$/, ''),
    key: secretOf(id), keyless: !!def.keyless || !!def.custom, models: list(data.models), isSaved: !!db().value[id],
  }
}

const llmReady = c => !!c && c.isSaved && c.base && (c.key || c.keyless) && !db().value[c.id].disabled

export async function fetchModels(c) {
  const headers = c.protocol === 'anthropic'
    ? { 'x-api-key': c.key, 'anthropic-version': '2023-06-01', ...(c.base.includes('api.anthropic.com') ? {} : c.key ? { Authorization: `Bearer ${c.key}` } : {}) }
    : c.key ? { Authorization: `Bearer ${c.key}` } : {}
  const res = await fetch(`${c.base}/models${c.protocol === 'anthropic' ? '?limit=100' : ''}`, { headers, redirect: 'error', signal: AbortSignal.timeout(20_000) })
  if (!res.ok) throw Object.assign(new Error(`HTTP ${res.status}`), { status: res.status })
  const body = await res.json()
  return (body.data ?? body.models ?? []).map(m => String(m.id ?? m.name ?? '').replace(/^models\//, '')).filter(Boolean)
}

/** Codex keeps the models the signed-in account may use in its cache. */
export function codexModels() {
  try {
    const cache = JSON.parse(fs.readFileSync(path.join(process.env.CODEX_HOME ?? path.join(HOME, '.codex'), 'models_cache.json'), 'utf8'))
    return (cache.models ?? []).filter(m => m.visibility === 'list').map(m => ({ id: m.slug, label: m.display_name || m.slug }))
  } catch { return [] }
}

const CLAUDE_MODELS = [
  { id: 'fable', label: 'Fable', hint: ['قوی‌ترین و گران‌ترین', 'Strongest, most expensive'] },
  { id: 'claude-opus-5-6', label: 'Opus 5.6', hint: ['قوی، برای طراحی و نوشتن', 'Strong, for design and writing'] },
  { id: 'claude-sonnet-5-6', label: 'Sonnet 5.6', hint: ['متعادل، برای کارهای روزمره', 'Balanced, for everyday work'] },
  { id: 'haiku', label: 'Haiku', hint: ['ارزان و سریع، برای کارهای ساده', 'Cheap and fast, for simple jobs'] },
]
const AG_MODELS = [
  { id: 'neon', label: 'Neon', agModel: 'gemini-pro-orchestrator-neon' },
  { id: 'hydrogen', label: 'Hydrogen', agModel: 'gemini-4-hydrogen-high' },
  { id: 'helium', label: 'Helium', agModel: 'gemini-helium-high' },
]

const usable = id => {
  if (db().value[id]?.disabled) return false
  const s = cliStatus(id)
  return s.installed && s.loggedIn
}

/**
 * Every model the dashboard may use right now:
 * { id, label, hint, engine: 'claude'|'codex'|'antigravity'|'api', provider, group, model, agModel? }
 */
export function availableModels() {
  const out = []
  const lang = getUiLang() === 'en' ? 1 : 0
  if (process.env.DASHBOARD_CLI || usable('claude-code')) {
    for (const m of CLAUDE_MODELS) out.push({ id: m.id, label: m.label, hint: m.hint[lang], engine: 'claude', provider: 'claude-code', group: 'Claude Code', model: m.id })
    for (const id of list(db().value['claude-code']?.models)) {
      if (!CLAUDE_MODELS.some(m => m.id === id)) out.push({ id, label: id, hint: 'Claude Code', engine: 'claude', provider: 'claude-code', group: 'Claude Code', model: id })
    }
  }
  if (usable('codex')) {
    const chosen = list(db().value.codex?.models)
    const known = codexModels()
    out.push({ id: 'codex:default', label: 'Codex', hint: say('مدل پیش‌فرض خود Codex', 'Codex’s own default model'), engine: 'codex', provider: 'codex', group: 'Codex', model: '' })
    for (const id of chosen.length ? chosen : known.slice(0, 4).map(m => m.id)) {
      out.push({ id: `codex:${id}`, label: known.find(m => m.id === id)?.label ?? id, hint: 'Codex', engine: 'codex', provider: 'codex', group: 'Codex', model: id })
    }
  }
  if (!db().value.antigravity?.disabled && antigravityReady()) {
    for (const m of AG_MODELS) out.push({ ...m, hint: 'Antigravity', engine: 'antigravity', provider: 'antigravity', group: 'Antigravity', model: m.id })
  }
  for (const id of Object.keys(db().value)) {
    const c = llmConnection(id)
    if (!llmReady(c)) continue
    for (const m of c.models) out.push({ id: `${id}:${m}`, label: m, hint: c.name, engine: 'api', provider: id, group: c.name, model: m })
  }
  return out
}

// ——— media routes ———
/** Connections able to do a media job, built-in and custom. */
export function providersFor(cap) {
  const spec = CAPABILITIES.find(c => c.id === cap)
  if (!spec) return []
  const out = []
  for (const id of Object.keys(spec.native)) {
    if (db().value[id]?.disabled) continue
    // Codex draws with the person's ChatGPT sign-in; ElevenLabs makes pictures and video only on plans that allow it.
    const usable = id === 'codex' ? cliStatus('codex').loggedIn : secretOf(id) && !(id === 'elevenlabs' && ['image', 'video'].includes(cap) && db().value[id]?.flows === false)
    if (usable) out.push({ id, name: definition(id).name, defaultModel: spec.native[id] })
  }
  for (const [id, v] of Object.entries(db().value)) if (v?.type === 'media' && v.cap === cap && !v.disabled) out.push({ id, name: v.label, defaultModel: '' })
  return out
}

/** The service that does a job now: the chosen one, else the first connected one. */
export function route(cap) {
  const options = providersFor(cap)
  const chosen = db().value._routes?.[cap] ?? {}
  const provider = options.find(o => o.id === chosen.provider) ?? options[0]
  if (!provider) return null
  const same = provider.id === chosen.provider
  return { provider: provider.id, name: provider.name, model: (same && chosen.model) || provider.defaultModel, voice: (same && chosen.voice) || '' }
}

export function setRoute(cap, input) {
  if (!CAPABILITIES.some(c => c.id === cap)) throw new Error('Unknown job.')
  const provider = String(input.provider ?? '')
  if (provider && !providersFor(cap).some(o => o.id === provider)) throw new Error(say('این سرویس وصل نیست.', 'That service is not connected.'))
  db().update(d => {
    d._routes ??= {}
    if (!provider) delete d._routes[cap]
    else d._routes[cap] = { provider, model: String(input.model ?? '').trim().slice(0, 200), voice: String(input.voice ?? '').trim().slice(0, 200) }
  })
}

// ——— saving, testing, removing ———
const LOCAL = /^(localhost|127\.\d+\.\d+\.\d+|\[::1\]|10\.\d+\.\d+\.\d+|192\.168\.\d+\.\d+|172\.(1[6-9]|2\d|3[01])\.\d+\.\d+|[\w-]+\.local)$/i

/** Keys only travel over https, except to this computer or the local network. */
export function checkUrl(value) {
  let url
  try { url = new URL(value) } catch { throw new Error(say('آدرس درست نیست.', 'That is not a valid URL.')) }
  if (url.username || url.password || !(url.protocol === 'https:' || (url.protocol === 'http:' && LOCAL.test(url.hostname)))) {
    throw new Error(say('آدرس باید https باشد (http فقط برای همین کامپیوتر یا شبکهٔ خانگی).', 'Use https (http only for this computer or your local network).'))
  }
  return value.replace(/\/+$/, '')
}
const hostOf = value => { try { return new URL(String(value).replace(/\{[^}]*\}/g, 'x')).host } catch { return '' } }

export function configure(id, input, type) {
  if (id === 'new') id = `custom-${randomUUID().replace(/-/g, '').slice(0, 6)}`
  const def = isCustom(id) ? { ...CUSTOM[type ?? db().value[id]?.type], custom: type ?? db().value[id]?.type } : definition(id)
  if (!def?.fields) throw new Error('Unknown connection.')
  const old = db().value[id] ?? {}
  const data = { revision: randomUUID(), ...(def.custom ? { type: def.custom } : {}) }
  const address = def.fields.find(f => f.name === 'base' || f.name === 'url')?.name
  // A saved key is only reused while it goes to the same host.
  const moved = address && old[address] && input[address] && hostOf(input[address]) !== hostOf(old[address])
  for (const f of def.fields) {
    let value = String(input[f.name] ?? '').trim()
    if (!value && f.secret && !moved) value = old[f.name] ?? ''
    if (!value && input[f.name] === undefined) value = old[f.name] ?? ''
    if (!value) value = f.def ?? ''
    if (!value && !f.optional && !(f.secret && ENV[id] && process.env[ENV[id]])) throw new Error(`${L(f.label)}: ${say('لازم است', 'is required')}`)
    if (value.length > 8000) throw new Error(`${L(f.label)}: ${say('خیلی بلند است', 'is too long')}`)
    if (value && f.type === 'url') checkUrl(value.replace(/\{[^}]*\}/g, 'x'))
    if (value && f.options && !f.options.includes(value)) throw new Error(`${L(f.label)}: ${say('گزینهٔ نامعتبر', 'invalid choice')}`)
    if (value) data[f.name] = value
  }
  if (data.pollUrl) {
    checkUrl(data.pollUrl.replace(/\{[^}]*\}/g, 'x'))
    if (hostOf(data.pollUrl) !== hostOf(data.url) && data.key) throw new Error(say('آدرس پیگیری باید روی همان میزبان آدرس درخواست باشد.', 'The status URL must be on the same host as the request URL.'))
  }
  for (const name of ['headers', 'body']) {
    if (!data[name] || def.custom !== 'media') continue
    try { JSON.parse(data[name]) } catch { throw new Error(`${name}: ${say('JSON درست نیست', 'is not valid JSON')}`) }
  }
  if (def.oauth && old.clientId === data.clientId && old.clientSecret === data.clientSecret) data.token = old.token
  if (old.available && !moved) data.available = old.available
  db().update(d => { d[id] = data })
  cliCache.delete(id)
  if (id === 'treg' || id === 'jev') exportSignalKeys()
  return id
}

export function remove(id) {
  const def = definition(id)
  if (!def) throw new Error('Unknown connection.')
  db().update(d => {
    delete d[id]
    for (const [cap, r] of Object.entries(d._routes ?? {})) if (r.provider === id) delete d._routes[cap]
    // A signed-in program or app stays signed in; the dashboard just stops using it.
    if (def.kind === 'cli' || def.kind === 'app') d[id] = { disabled: true }
  })
}

export const enable = id => db().update(d => { if (d[id]?.disabled) delete d[id].disabled })

export async function test(id) {
  const def = definition(id)
  if (!def) throw new Error('Unknown connection.')
  let result
  try {
    result = { ok: true, message: await probe(def, id) }
  } catch (err) {
    result = { ok: false, message: String(err.message ?? err).slice(0, 300) }
  }
  db().update(d => { d[id] = { ...d[id], checked: { ...result, at: new Date().toISOString() } } })
  return result
}

async function probe(def, id) {
  if (def.kind === 'cli') {
    const s = cliStatus(id, true)
    if (!s.installed) throw new Error(say('نصب نیست یا در PATH پیدا نشد.', 'Not installed, or not found in PATH.'))
    if (!s.loggedIn) throw new Error(say('وارد حساب نشده‌ای.', 'Not signed in.'))
    enable(id)
    return say('نصب و وارد حساب است.', 'Installed and signed in.')
  }
  if (def.kind === 'app') {
    agOk.at = 0
    if (!antigravityReady()) throw new Error(say('Antigravity باز نیست یا روی این سیستم در دسترس نیست.', 'Antigravity is not open, or not available on this computer.'))
    enable(id)
    return say('در دسترس است.', 'Available.')
  }
  if (def.kind === 'llm') {
    const c = llmConnection(id)
    if (!c.key && !c.keyless) throw new Error(say('کلید API لازم است.', 'An API key is required.'))
    try {
      const available = await fetchModels(c)
      db().update(d => { d[id] = { ...d[id], available } })
      return say(`وصل است؛ ${available.length} مدل.`, `Connected; ${available.length} models.`)
    } catch (err) {
      // Some compatible services have no model list: one tiny request proves the key and the model.
      if (![404, 405].includes(err.status) || !c.models.length) throw err
      const { complete } = await import('./llm.mjs')
      await complete(`${id}:${c.models[0]}`, { prompt: 'Reply with: ok', maxTokens: 16 })
      return say('وصل است.', 'Connected.')
    }
  }
  if (def.custom) return say('ذخیره شد؛ با اولین استفاده آزموده می‌شود.', 'Saved; it is tried on first use.')
  if (id === 'treg' || id === 'jev') return say('ذخیره شد.', 'Saved.')
  const config = { ...db().value[id], key: secretOf(id) }
  const message = await check(id, { config, secrets: db(), directory: DATA })
  if (id !== 'elevenlabs') return message
  const flows = await elevenFlows()
  db().update(d => { d[id] = { ...d[id], flows } })
  return flows === false
    ? say(`${message} صدا، موسیقی، افکت و زیرنویس فعال‌اند. تصویر و ویدیوی ElevenLabs پلن Pro یا بالاتر می‌خواهد.`, `${message} Voice, music, effects and transcription work. ElevenLabs images and video need a Pro plan or above.`)
    : message
}

let probing = false
/** For a key that was never tested (an environment variable): find out once what the plan allows. */
export function learnPlan() {
  if (probing || !secretOf('elevenlabs') || saved('elevenlabs')?.flows !== undefined) return
  probing = true
  elevenFlows().then(flows => { db().update(d => { d.elevenlabs = { ...d.elevenlabs, flows } }) }).finally(() => { probing = false })
}

export const elevenUrl = () => process.env.STUDIO_ELEVENLABS_URL ?? 'https://api.elevenlabs.io/v1'
/** Whether this ElevenLabs plan may make images and video (a free list request); null when it cannot be told. */
async function elevenFlows() {
  try {
    const res = await fetch(`${elevenUrl()}/flows/image?page_size=1`, { headers: { 'xi-api-key': secretOf('elevenlabs') }, signal: AbortSignal.timeout(20_000) })
    return res.ok ? true : [401, 402, 403].includes(res.status) ? false : null
  } catch { return null }
}

export const oauthStart = (id, origin) => {
  if (!definition(id)?.oauth || !db().value[id]) throw new Error(say('اول شناسه و رمز OAuth را ذخیره کن.', 'Save the OAuth client first.'))
  return startOAuth(id, db().value[id], origin)
}
export const oauthFinish = params => finishOAuth(params, db())

// ——— what the page shows ———
function statusOf(def, data) {
  if (data?.disabled) return 'off'
  if (def.kind === 'cli') {
    const s = process.env.DASHBOARD_CLI && def.id === 'claude-code' ? { installed: true, loggedIn: true } : cliStatus(def.id)
    return s.loggedIn ? 'connected' : s.installed ? 'signin' : 'missing'
  }
  if (def.kind === 'app') return antigravityReady() ? 'connected' : 'missing'
  if (def.id === 'openverse') return 'connected'
  if (def.oauth && data && !data.token) return 'signin'
  const hasKey = !!secretOf(def.id)
  if (!data) return hasKey && def.kind !== 'llm' ? 'connected' : 'none'
  if (data.checked && !data.checked.ok) return 'error'
  if (def.kind === 'llm' && !list(data.models).length) return 'choose'
  return data.checked?.ok ? 'connected' : 'saved'
}

function view(def) {
  const data = db().value[def.id]
  const fields = def.fields.map(f => ({
    name: f.name, label: L(f.label), secret: !!f.secret, optional: !!f.optional, type: f.type ?? 'text', options: f.options,
    value: f.secret ? '' : data?.[f.name] ?? f.def ?? '', isSaved: f.secret && !!data?.[f.name],
  }))
  return {
    id: def.id, name: def.name, group: def.group, kind: def.kind ?? null, custom: def.custom ?? null, oauth: !!def.oauth,
    status: statusOf(def, data), message: data?.checked?.message ?? '', fields, help: (def.help ?? []).map(L),
    console: def.console, docs: def.docs,
    available: def.id === 'codex' ? codexModels().map(m => m.id) : data?.available ?? [],
  }
}

export function overview() {
  const value = db().value
  const known = CATALOG.filter(p => !p.mac || isMac)
  const custom = Object.keys(value).filter(isCustom).map(definition).filter(Boolean)
  return {
    connections: [...known, ...custom].map(view),
    customForms: Object.fromEntries(Object.entries(CUSTOM).map(([type, form]) => [type, {
      help: form.help.map(L),
      fields: form.fields.map(f => ({ name: f.name, label: L(f.label), secret: !!f.secret, optional: !!f.optional, type: f.type ?? 'text', options: f.options, value: f.def ?? '' })),
    }])),
    capabilities: CAPABILITIES.map(c => ({ id: c.id, label: L(c.label), options: providersFor(c.id), chosen: value._routes?.[c.id] ?? null, active: route(c.id) })),
    models: availableModels().length,
  }
}
