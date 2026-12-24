// Shared core for treg + JEV: keys, spend ledger, caps, guarded clients.
// Used by the MCP servers  and the dashboard.
// Dependency-free. Keys: env (TREG_TOKEN / JEV_API_KEY) first, then the macOS Keychain.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { execFileSync } from 'node:child_process'

export const STATE_DIR = path.join(os.homedir(), '.claude', 'mcp-shared', 'state')
export const LEDGER = path.join(STATE_DIR, 'signals-ledger.jsonl')
export const CAPS_FILE = path.join(STATE_DIR, 'signals-caps.json')
fs.mkdirSync(STATE_DIR, { recursive: true })

const DEFAULT_CAPS = {
  treg: { per_call_usd: 0.05, daily_usd: 1.0 },
  jev: { daily_usd: 0.5 },
}
if (!fs.existsSync(CAPS_FILE)) fs.writeFileSync(CAPS_FILE, JSON.stringify(DEFAULT_CAPS, null, 2) + '\n')

export function caps() {
  try {
    const c = JSON.parse(fs.readFileSync(CAPS_FILE, 'utf8'))
    return { treg: { ...DEFAULT_CAPS.treg, ...c.treg }, jev: { ...DEFAULT_CAPS.jev, ...c.jev } }
  } catch { return DEFAULT_CAPS }
}

const keyCache = {}
export function key(svc) {
  if (keyCache[svc]) return keyCache[svc]
  const env = svc === 'treg' ? process.env.TREG_TOKEN : process.env.JEV_API_KEY
  if (env) return (keyCache[svc] = env)
  try {
    const v = execFileSync('security', ['find-generic-password', '-a', process.env.USER ?? os.userInfo().username, '-s', `${svc}-api-key`, '-w'], { timeout: 5000 }).toString().trim()
    if (v) return (keyCache[svc] = v)
  } catch {}
  throw new SignalsError('no_key', `${svc} key not found (env or Keychain service ${svc}-api-key)`)
}

export class SignalsError extends Error {
  constructor(code, message, extra = {}) { super(message); this.code = code; Object.assign(this, extra) }
}

// ——— ledger ———
const localDay = d => new Date(d).toLocaleDateString('en-CA')
export function record(entry) {
  const line = { ts: new Date().toISOString(), ...entry }
  fs.appendFileSync(LEDGER, JSON.stringify(line) + '\n')
  return line
}
export function readLedger({ sinceDays = 31 } = {}) {
  let text = ''
  try { text = fs.readFileSync(LEDGER, 'utf8') } catch { return [] }
  const since = Date.now() - sinceDays * 86400_000
  return text.split('\n').filter(Boolean).map(l => { try { return JSON.parse(l) } catch { return null } })
    .filter(e => e && Date.parse(e.ts) >= since)
}
/** Spend summary in USD: { treg: {today, month, calls_today}, jev: {...} } */
export function spend() {
  const today = localDay(Date.now()), month = today.slice(0, 7)
  const out = { treg: { today: 0, month: 0, calls_today: 0 }, jev: { today: 0, month: 0, calls_today: 0 } }
  for (const e of readLedger({ sinceDays: 32 })) {
    const s = out[e.svc]; if (!s) continue
    const usd = (e.cost_micro ?? 0) / 1e6, d = localDay(e.ts)
    if (d.startsWith(month)) s.month += usd
    if (d === today) { s.today += usd; s.calls_today++ }
  }
  return out
}
function assertDaily(svc, upcomingUsd = 0) {
  const cap = caps()[svc].daily_usd, used = spend()[svc].today
  if (used + upcomingUsd > cap) throw new SignalsError('daily_cap', `${svc} daily cap $${cap} reached (today $${used.toFixed(4)}); raise it in ${CAPS_FILE} only with the user's approval`, { used, cap })
}

// ——— treg ———
export const TREG = 'https://treg.to'
export const TREG_ORG = process.env.TREG_ORG ?? ''
const catalogCache = new Map()

export async function tregSearch(q, limit = 10) {
  const r = await fetch(`${TREG}/catalog/search?q=${encodeURIComponent(q)}`, { signal: AbortSignal.timeout(20_000) })
  const d = await r.json()
  return (d.results ?? []).slice(0, limit).map(slimEntry)
}
export async function tregEntry(id) {
  if (catalogCache.has(id)) return catalogCache.get(id)
  const r = await fetch(`${TREG}/catalog/endpoints/${encodeURIComponent(id)}`, { signal: AbortSignal.timeout(20_000) })
  if (!r.ok) throw new SignalsError('unknown_tool', `treg catalog has no endpoint ${id} (HTTP ${r.status})`)
  const d = await r.json()
  const e = d.endpoint ?? d
  catalogCache.set(id, e)
  return e
}
export function slimEntry(e) {
  return {
    id: e.id, name: e.name, summary: e.summary, method: e.method, kind: e.kind, platform: e.platform,
    capability: e.capability, usd: e.cost?.usd ?? null, cost_note: e.cost?.note ?? null,
    input: e.input ?? null, ok_rate: e.observed?.ok_rate ?? null, allowed: allowedReason(e) === null,
  }
}

// Read-only data tools only: no publishing, writing, messaging or media generation.
const DENY = /(^|[._-])(publish|create|delete|remove|send|upload|update|edit|post-create|reply|follow|unfollow|like|dm|message-send|generate|generation|gen|tts|speech|voice|image|video-gen|music|container|checkout|order|pay)([._-]|$)/i
export function allowedReason(e) {
  if (!['data', 'routed'].includes(e.kind)) return `kind ${e.kind} is not a read-only data tool`
  if (e.async) return 'async (generation) tools are not allowed'
  if (DENY.test(e.id ?? '') || DENY.test(e.capability ?? '')) return 'write / publish / generation tools are not allowed'
  return null
}

/**
 * Call a treg catalog tool with guards. Returns { data, cost_usd, call_id, served_by, cache }.
 * opts: { src, maxCostUsd, noCache, meta }
 */
export async function tregCall(id, params = {}, opts = {}) {
  const e = await tregEntry(id)
  const why = allowedReason(e)
  if (why) throw new SignalsError('not_allowed', `${id}: ${why}`)
  const c = caps().treg
  const maxCost = Math.min(opts.maxCostUsd ?? c.per_call_usd, c.per_call_usd)
  assertDaily('treg', Math.min(maxCost, e.cost?.usd ?? maxCost))
  const method = (e.method ?? 'POST').toUpperCase()
  const headers = {
    'X-Treg-Token': key('treg'),
    'X-Treg-Org': TREG_ORG,
    'X-Treg-Route-Max-Cost': String(maxCost),
    'X-Treg-Meta': `project=studio,src=${String(opts.src ?? 'unknown').replace(/[^\w.:-]/g, '')}`,
  }
  if (opts.noCache) headers['Cache-Control'] = 'no-cache'
  let url = `${TREG}/call/${id}`, body
  if (method === 'GET') {
    const qs = new URLSearchParams(Object.entries(params).filter(([, v]) => v != null).map(([k, v]) => [k, String(v)]))
    if ([...qs].length) url += `?${qs}`
  } else {
    headers['Content-Type'] = 'application/json'
    body = JSON.stringify(params)
  }
  const r = await fetch(url, { method, headers, body, signal: AbortSignal.timeout(90_000) })
  const text = await r.text()
  let data; try { data = JSON.parse(text) } catch { data = text }
  const costMicro = Number(r.headers.get('x-treg-cost-micro') ?? 0)
  const out = {
    cost_usd: costMicro / 1e6, call_id: r.headers.get('x-treg-call-id'),
    served_by: r.headers.get('x-treg-served-by'), cache: r.headers.get('x-treg-cache'),
  }
  record({ svc: 'treg', tool: 'call', id, status: r.status, cost_micro: costMicro, call_id: out.call_id, served_by: out.served_by, src: opts.src ?? 'unknown' })
  if (!r.ok) {
    const own = r.headers.get('x-treg-error') === '1'
    throw new SignalsError(data?.error ?? data?.code ?? `http_${r.status}`, `treg ${id} → HTTP ${r.status}${own ? ' (treg)' : ' (provider)'}: ${typeof data === 'string' ? data.slice(0, 300) : JSON.stringify(data).slice(0, 300)}`, { status: r.status, body: data, retry_after_s: data?.retry_after_s })
  }
  return { data, ...out }
}

export async function tregTools() {
  const r = await fetch(`${TREG}/tools`, { headers: { 'X-Treg-Token': key('treg'), 'X-Treg-Org': TREG_ORG }, signal: AbortSignal.timeout(20_000) })
  return r.json()
}

// ——— JEV (TypeSafe AI) ———
export const JEV = 'https://api.typesafe.ai'
export const JEV_USD_PER_MTOK = 0.042

export async function jevModels() {
  const r = await fetch(`${JEV}/v1/models`, { headers: { Authorization: `Bearer ${key('jev')}` }, signal: AbortSignal.timeout(20_000) })
  if (!r.ok) throw new SignalsError(`http_${r.status}`, `jev models → HTTP ${r.status}`)
  return r.json()
}

/**
 * questions: { name: { type: 'choice'|'score'|'noul'|'box', instructions, criteria? } }
 * Write instructions/criteria in English; Persian text goes in state. Retries 429/529 with backoff.
 */
export async function jevDecide(state, questions, opts = {}) {
  assertDaily('jev', 0.001)
  const headers = { Authorization: `Bearer ${key('jev')}`, 'Content-Type': 'application/json' }
  if (opts.longContext) headers['TypeSafe-Danger-Zone-Long-Context'] = 'true'
  if (opts.images) headers['TypeSafe-Danger-Zone-Images'] = 'true'
  const payload = JSON.stringify({ model: opts.model ?? 'jev-latest', state, questions, ...(opts.assets ? { assets: opts.assets } : {}) })
  for (let attempt = 0; ; attempt++) {
    const r = await fetch(`${JEV}/v1/systemone`, { method: 'POST', headers, body: payload, signal: AbortSignal.timeout(60_000) })
    const text = await r.text()
    let data; try { data = JSON.parse(text) } catch { data = text }
    if ((r.status === 429 || r.status === 529) && attempt < 3) { await new Promise(res => setTimeout(res, 1000 * 2 ** attempt)); continue }
    const tokens = data?.usage?.input_tokens ?? 0
    const costMicro = Math.round(tokens * JEV_USD_PER_MTOK)
    record({ svc: 'jev', tool: 'systemone', id: data?.model ?? opts.model ?? 'jev-latest', status: r.status, cost_micro: costMicro, tokens, src: opts.src ?? 'unknown' })
    if (!r.ok) throw new SignalsError(`http_${r.status}`, `jev → HTTP ${r.status}: ${typeof data === 'string' ? data.slice(0, 300) : JSON.stringify(data).slice(0, 300)}`, { status: r.status, body: data })
    return { ...data, cost_usd: costMicro / 1e6 }
  }
}
