// API spend for the dashboard's top bar and the per-run caps.
// fal: wallet balance (and a daily baseline to show today's spend); Hedra: cost of each job
// (the key has no usage:read scope, but every job carries its own `cost`); ElevenLabs:
// characters of the current cycle. Keys come from the macOS Keychain, as the MCP launchers do.
import fs from 'node:fs'
import path from 'node:path'
import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const STATE = path.join(HERE, '.usage')
fs.mkdirSync(STATE, { recursive: true })

const keys = {}
const keychain = (...services) => {
  const k = services.join('|')
  if (keys[k] !== undefined) return keys[k]
  for (const s of services) {
    try {
      const v = execFileSync('security', ['find-generic-password', '-a', process.env.USER, '-s', s, '-w'], { timeout: 5000 }).toString().trim()
      if (v) return (keys[k] = v)
    } catch {}
  }
  return (keys[k] = null)
}

const cached = (ms, fn) => {
  let at = 0, value = null, pending = null
  return async () => {
    if (value && Date.now() - at < ms) return value
    if (pending) return pending
    pending = fn().then(v => { value = v; at = Date.now(); return v }).catch(err => ({ error: String(err.message ?? err) })).finally(() => { pending = null })
    return pending
  }
}

const today = () => new Date().toLocaleDateString('en-CA')
const readJson = (f, d) => { try { return JSON.parse(fs.readFileSync(path.join(STATE, f), 'utf8')) } catch { return d } }
const writeJson = (f, v) => fs.writeFileSync(path.join(STATE, f), JSON.stringify(v, null, 2))

export const falBalance = cached(45_000, async () => {
  const key = keychain('fal-api-key')
  if (!key) throw new Error('کلید fal در Keychain نیست')
  const res = await fetch('https://api.fal.ai/v1/account/billing?expand=credits', { headers: { Authorization: `Key ${key}` }, signal: AbortSignal.timeout(10_000) })
  const d = await res.json()
  const balance = d?.credits?.current_balance
  if (typeof balance !== 'number') throw new Error('موجودی fal خوانده نشد')
  // The first balance seen each day is the baseline; a top-up moves it up so spend never goes negative.
  const days = readJson('fal-days.json', {})
  const t = today()
  if (days[t] === undefined || balance > days[t]) days[t] = Math.max(balance, days[t] ?? 0)
  writeJson('fal-days.json', Object.fromEntries(Object.entries(days).slice(-60)))
  return { balance, currency: d.credits.currency ?? 'USD', spentToday: Math.max(0, days[t] - balance) }
})

const hedraCosts = readJson('hedra-jobs.json', {})
export async function hedraJobsSince(sinceIso) {
  const key = keychain('codex-hedra-v3-api-key', 'codex-hedra-api-key', 'hedra-api-key')
  if (!key) throw new Error('کلید Hedra در Keychain نیست')
  const auth = key.includes(':') ? `Key ${key}` : `Bearer ${key}`
  const jobs = []
  let cursor = null
  for (let page = 0; page < 10; page++) {
    const u = new URL('https://api.hedra.com/v3/jobs')
    u.searchParams.set('limit', '50')
    if (cursor) u.searchParams.set('cursor', cursor)
    const d = await fetch(u, { headers: { Authorization: auth }, signal: AbortSignal.timeout(10_000) }).then(r => r.json())
    const batch = d.data ?? []
    jobs.push(...batch.filter(j => j.created_at >= sinceIso))
    if (!d.next_cursor || batch.some(j => j.created_at < sinceIso)) break
    cursor = d.next_cursor
  }
  let isDirty = false
  for (const j of jobs) {
    if (hedraCosts[j.job_id] !== undefined) continue
    const full = await fetch(`https://api.hedra.com/v3/jobs/${j.job_id}`, { headers: { Authorization: auth }, signal: AbortSignal.timeout(10_000) }).then(r => r.json())
    if (['COMPLETED', 'FAILED', 'CANCELLED'].includes(full.status)) { hedraCosts[j.job_id] = Number(full.cost ?? 0); isDirty = true }
    j.cost = Number(full.cost ?? 0)
  }
  if (isDirty) writeJson('hedra-jobs.json', hedraCosts)
  return jobs.map(j => ({ id: j.job_id, at: j.created_at, model: j.model, status: j.status, cost: hedraCosts[j.job_id] ?? j.cost ?? 0 }))
}

/** Every paid fal job since `iso`, with the amount actually billed: [{ id, at, endpoint, cost }]. */
export async function falJobsSince(iso) {
  const key = keychain('fal-api-key')
  if (!key) throw new Error('کلید fal در Keychain نیست')
  const jobs = []
  let cursor = null
  for (let page = 0; page < 20; page++) {
    const u = new URL('https://api.fal.ai/v1/models/billing-events')
    u.searchParams.set('start', iso)
    u.searchParams.set('limit', '100')
    if (cursor) u.searchParams.set('cursor', cursor)
    const res = await fetch(u, { headers: { Authorization: `Key ${key}` }, signal: AbortSignal.timeout(15_000) })
    const d = await res.json()
    if (!res.ok || !Array.isArray(d.billing_events)) throw new Error(`fal billing-events ${res.status}`)
    jobs.push(...d.billing_events.map(e => ({ id: e.request_id, at: e.timestamp, endpoint: e.endpoint_id, cost: Number(e.cost_total ?? 0) })))
    cursor = d.has_more ? d.next_cursor : null
    if (!cursor) break
  }
  return jobs
}

export const hedraSummary = cached(120_000, async () => {
  const weekAgo = new Date(Date.now() - 7 * 864e5).toISOString()
  const startOfDay = new Date(new Date().setHours(0, 0, 0, 0)).toISOString()
  const jobs = await hedraJobsSince(weekAgo)
  const sum = list => list.reduce((s, j) => s + j.cost, 0)
  // The wallet balance needs a key with the usage:read scope; until then it stays null.
  let balance = null
  try {
    const key = keychain('codex-hedra-v3-api-key', 'codex-hedra-api-key', 'hedra-api-key')
    const b = await fetch('https://api.hedra.com/v3/balance', { headers: { Authorization: key.includes(':') ? `Key ${key}` : `Bearer ${key}` }, signal: AbortSignal.timeout(10_000) }).then(r => r.json())
    const v = b.balance ?? b.balance_usd ?? b.amount ?? b.credits
    if (typeof v === 'number') balance = v
  } catch {}
  return { balance, today: sum(jobs.filter(j => j.at >= startOfDay)), week: sum(jobs), jobsWeek: jobs.length }
})

export const elevenUsage = cached(300_000, async () => {
  const key = keychain('codex-elevenlabs-api-key')
  if (!key) throw new Error('کلید ElevenLabs در Keychain نیست')
  const d = await fetch('https://api.elevenlabs.io/v1/user/subscription', { headers: { 'xi-api-key': key }, signal: AbortSignal.timeout(10_000) }).then(r => r.json())
  return { used: d.character_count, limit: d.character_limit, tier: d.tier, resetAt: d.next_character_count_reset_unix ? new Date(d.next_character_count_reset_unix * 1000).toISOString() : null }
})

/** Claude cost and tokens of the dashboard's own background runs (desktop sessions are not visible here). */
export function claudeRunsUsage(runs) {
  const t = today()
  const acc = { today: { cost: 0, tokens: 0 }, total: { cost: 0, tokens: 0 } }
  for (const r of runs) {
    const u = r.usage ?? { cost: 0, tokens: 0 }
    acc.total.cost += u.cost; acc.total.tokens += u.tokens
    if (new Date(r.lastTurnAt ?? r.startedAt).toLocaleDateString('en-CA') === t) { acc.today.cost += u.cost; acc.today.tokens += u.tokens }
  }
  return acc
}

export async function usageSnapshot(runs) {
  const [fal, hedra, eleven] = await Promise.all([falBalance(), hedraSummary(), elevenUsage()])
  const { treg, jev } = await signalsSpend()
  return { at: new Date().toISOString(), fal, hedra, eleven, claude: claudeRunsUsage(runs), treg, jev }
}

/** treg + JEV spend from the shared ledger: { today, month, calls_today, cap_daily } in USD. Never throws. */
async function signalsSpend() {
  try {
    const core = (await import('./judge.mjs')).core
    const s = core.spend(), c = core.caps()
    return { treg: { ...s.treg, cap_daily: c.treg.daily_usd }, jev: { ...s.jev, cap_daily: c.jev.daily_usd } }
  } catch (e) {
    return { treg: { error: String(e.message ?? e) }, jev: { error: String(e.message ?? e) } }
  }
}
