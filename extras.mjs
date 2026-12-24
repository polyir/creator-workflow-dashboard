// Extra backend logic for the dashboard's newer tabs: today, pipeline stage, insights baseline, run history and cleanup.
// Everything here is cheap: existence checks only under Series 2, cached sizes, cached network figures.
import fs from 'node:fs'
import path from 'node:path'
import { execFile } from 'node:child_process'
import { ROOT } from './lib.mjs'
import { RUNS, authStatus, listRuns } from './runner.mjs'
import { trash as toTrash } from './platform.mjs'
import { falBalance } from './usage.mjs'

const toFa = s => String(s).replace(/[0-9]/g, d => '۰۱۲۳۴۵۶۷۸۹'[d])
const exists = rel => { try { return fs.existsSync(path.join(ROOT, rel)) } catch { return false } }

// ——— 2. pipeline stage ———
export const STAGES = ['idea', 'script', 'recorded', 'produced', 'uploaded', 'published']

export function stageOf(row) {
  let stage = 'idea'
  const f = row.folder
  if (f && exists(`${f}/script_fa.md`)) stage = 'script'
  if (f) {
    try { if (fs.readdirSync(path.join(ROOT, f, 'recordings')).some(n => !n.startsWith('.'))) stage = 'recorded' } catch {}
  }
  if (row.isProduced) stage = 'produced'
  if (row.isProduced && (row.cloud?.state === 'ok' || row.cloud?.state === 'checking')) stage = 'uploaded'
  if (row.isPublished) stage = 'published'
  // Sol 6.2 polish (Series 2/tools/sol_polish.sh) leaves its report here.
  const sol = !!f && exists(`${f}/_pre_sol/SOL_NOTES.md`)
  return { stage, stageIndex: STAGES.indexOf(stage), sol }
}

// ——— 3. insights baseline ———
// Collab status comes from the `collab` column of posts.csv (yes / no / blank = unknown, filled at snapshot
// time per the runbook), with the calendar's «منتشر شد» notes as a fallback. Unknown posts are never guessed.
const DAY = 864e5
const median = xs => {
  const s = [...xs].sort((a, b) => a - b)
  const m = s.length >> 1
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2
}

/** mediaId → true|false|null from the «منتشر شد» notes of the calendars (best effort; null = unknown). */
export function collabByMedia(...mds) {
  const out = new Map()
  for (const md of mds) {
    for (const line of md.split('\n')) {
      if (!/^\s*-\s*\*\*[^*]*منتشر شد/.test(line)) continue
      const id = line.match(/media(?:_id)?\s*`(\d+)`/)?.[1]
      if (!id) continue
      out.set(id, /بدون کولب|کولب:?\s*(هیچ|ندارد)/.test(line) ? false : /کولب/.test(line) ? true : null)
    }
  }
  return out
}

const WIN = 30 * DAY
const K = Number(process.env.OUTLIER_K) || 1.5
const MAD_FLOOR = Math.log10(1.25)
const lmed = xs => median(xs)

/** mediaId → { baseline, ratio, outlier, under, peers, collab, baselineGroup }. Window ±30 days; robust log10 rule. */
export function baselines(allPosts, collabs = new Map()) {
  const out = new Map()
  const ts = p => Date.parse(p.publishedAt)
  // The `collab` column of posts.csv wins; the calendar notes only fill what the snapshot left blank.
  const collabOf = p => p.collabCsv ?? (collabs.has(p.mediaId) ? collabs.get(p.mediaId) : null)
  for (const p of allPosts) {
    const t = ts(p)
    const near = allPosts.filter(q => q.mediaId !== p.mediaId && q.type === p.type && typeof q.reach === 'number' && q.reach > 0 && Math.abs(ts(q) - t) <= WIN)
    const c = collabOf(p)
    const yes = near.filter(q => collabOf(q) === true), no = near.filter(q => collabOf(q) === false)
    const byCollab = c !== null && yes.length >= 4 && no.length >= 4
    const peers = byCollab ? (c ? yes : no) : near
    const baselineGroup = byCollab ? `${c ? 'با کولب' : 'بدون کولب'} · ${p.type} · ±۳۰ روز` : `نوع رسانه (${p.type}) · ±۳۰ روز`
    const res = { baseline: null, ratio: null, outlier: false, under: false, peers: peers.length, collab: c, baselineGroup }
    if (peers.length >= 4 && typeof p.reach === 'number' && p.reach > 0) {
      const logs = peers.map(q => Math.log10(q.reach))
      const med = lmed(logs)
      const mad = Math.max(1.4826 * median(logs.map(x => Math.abs(x - med))), MAD_FLOOR)
      const lr = Math.log10(p.reach)
      res.baseline = Math.round(median(peers.map(q => q.reach)))
      res.ratio = Math.round((p.reach / res.baseline) * 100) / 100
      res.outlier = lr > med + K * mad && res.ratio >= 2
      res.under = lr < med - K * mad && res.ratio <= 0.5
    }
    out.set(p.mediaId, res)
  }
  return out
}

// ——— cached, non-blocking figures for alerts ———
let fal = null
const pollFal = () => { falBalance().then(v => { if (v && typeof v.balance === 'number') fal = v }).catch(() => {}) }
pollFal()
setInterval(pollFal, 180_000).unref()

let auth = { at: 0, value: null }
const refreshAuth = () => { try { auth = { at: Date.now(), value: authStatus() } } catch { auth.at = Date.now() } }
setImmediate(refreshAuth)

// listRuns re-parses every run log (~0.25 s for 65 runs); read endpoints share one result for a few seconds.
let runsMemo = { at: 0, value: [] }
const recentRuns = () => {
  if (Date.now() - runsMemo.at > 5000) runsMemo = { at: Date.now(), value: listRuns() }
  return runsMemo.value
}

// ——— 1. today ———
const daysSince = date => (date ? (Date.now() - Date.parse(`${date}T00:00:00Z`)) / DAY : null)

export function todayView(data) {
  const { rows, order, kpi } = data
  const rowOf = code => rows.find(r => r.code.toUpperCase() === code.toUpperCase() && r.series === 's3') ?? rows.find(r => r.code.toUpperCase() === code.toUpperCase())
  const done = order.filter(o => o.status === 'published')
  const nextAt = order.findIndex(o => o.status !== 'published')
  const nr = nextAt >= 0 ? rowOf(order[nextAt].code) : null
  const next = nextAt >= 0 ? {
    code: order[nextAt].code, series: nr?.series ?? order[nextAt].series ?? 's3', topic: nr?.topic ?? order[nextAt].topic ?? '',
    hook: nr?.hook ?? '', teaser: nr?.teaser ?? '', status: nr?.status ?? 'unknown', thumb: nr?.thumb ?? null, video: nr?.video ?? null, cloud: nr?.cloud ?? null,
  } : null
  const prev = [...order].reverse().find(o => o.status === 'published')
  const upcoming = nextAt >= 0 ? order.slice(nextAt + 1, nextAt + 4).map(o => ({ code: o.code, topic: o.topic, status: o.status })) : []

  const runs = recentRuns()
  const waitingRuns = runs.filter(r => (r.state === 'waiting' || (r.state === 'paused' && r.capHit)) && !r.closed).map(r => ({
    id: r.id, title: r.title, kind: r.kind, code: r.code, stage: r.progress?.stage ?? null, since: r.lastTurnAt ?? r.endedAt ?? r.startedAt,
  }))

  const pendingRecordings = data.recordings.filter(s => !s.archived).filter(s => {
    const r = rowOf(s.video)
    if (r) return !(r.isProduced || r.isPublished)
    // A sheet can cover several parts (QA3 → QA3A, QA3B): done when every part is produced or published.
    const parts = rows.filter(x => new RegExp(`^${s.video.toUpperCase()}[A-Z]$`).test(x.code.toUpperCase()))
    return !(parts.length && parts.every(x => x.isProduced || x.isPublished))
  }).map(s => ({ video: s.video, person: s.person, role: s.role, path: s.path, locked: !!s.locked }))

  const alerts = []
  const ig = daysSince(kpi.lastIgSnap)
  if (ig === null || ig > 3) alerts.push({ id: 'ig-snapshot', level: 'warn', title: 'اسنپ‌شات اینستاگرام کهنه است', detail: ig === null ? 'هنوز اسنپ‌شاتی ثبت نشده.' : `آخرین اسنپ‌شات ${toFa(Math.floor(ig))} روز پیش بوده (${kpi.lastIgSnap}).`, target: 'insights' })
  const yt = daysSince(kpi.lastYtSnap)
  if (yt === null || yt > 7) alerts.push({ id: 'yt-snapshot', level: 'warn', title: 'اسنپ‌شات یوتیوب کهنه است', detail: yt === null ? 'هنوز اسنپ‌شاتی ثبت نشده.' : `آخرین اسنپ‌شات ${toFa(Math.floor(yt))} روز پیش بوده (${kpi.lastYtSnap}).`, target: 'insights' })
  for (const r of rows.filter(x => x.status === 'ready' && ['missing', 'none'].includes(x.cloud?.state))) {
    alerts.push({ id: `cloud-${r.code}`, level: 'danger', title: `${r.code} روی سرور رسانه نیست`, detail: r.cloud.state === 'none' ? 'ویدیو تولید شده ولی لینک سرور رسانه ثبت نشده.' : 'لینک سرور رسانه جواب نمی‌دهد؛ پیش از انتشار دوباره آپلود کن.', target: 'publish' })
  }
  if (fal && fal.balance < 5) alerts.push({ id: 'fal-low', level: 'danger', title: 'موجودی fal کم است', detail: `موجودی ${fal.balance.toFixed(2)} دلار؛ زیر ۵ دلار.`, target: 'production' })
  for (const r of runs.filter(x => ['limited', 'failed'].includes(x.state) && !x.closed)) {
    alerts.push({
      id: `run-${r.id}`, level: r.state === 'failed' ? 'danger' : 'warn', title: `${r.state === 'failed' ? 'فرایند ناموفق' : 'فرایند به سقف مصرف خورد'}: ${r.title}`,
      detail: r.state === 'limited' ? (r.limitText ?? 'منتظر باز شدن سقف مصرف.') : 'فرایند با خطا تمام شد؛ بازش کن یا ببندش.', target: 'production',
    })
  }
  if (Date.now() - auth.at > 60_000) setImmediate(refreshAuth)
  if (auth.value && auth.value.loggedIn === false) alerts.push({ id: 'claude-auth', level: 'danger', title: 'Claude Code وارد حساب نشده', detail: 'برای اجرای کارها در پس‌زمینه دستور claude auth login را بزن.', target: 'production' })

  return { next, previous: prev ? { code: prev.code, topic: prev.topic } : null, upcoming, orderTotal: order.length, orderDone: done.length, waitingRuns, pendingRecordings, alerts }
}

// ——— 4. run history ———
const sizes = new Map() // id → { key, size, at }
function dirSize(d) {
  let total = 0
  let entries = []
  try { entries = fs.readdirSync(d, { withFileTypes: true }) } catch { return 0 }
  for (const e of entries) {
    const p = path.join(d, e.name)
    try { total += e.isDirectory() ? dirSize(p) : fs.statSync(p).size } catch {}
  }
  return total
}
const LIVE = new Set(['running', 'paused', 'starting'])
function sizeOf(r) {
  const key = `${r.state}|${r.endedAt}|${r.turns}`
  const had = sizes.get(r.id)
  if (had && had.key === key && (!LIVE.has(r.state) || Date.now() - had.at < 30_000)) return had.size
  const size = dirSize(path.join(RUNS, path.basename(r.id)))
  sizes.set(r.id, { key, size, at: Date.now() })
  return size
}

export function runHistory(q = '', limit = 200) {
  const needle = String(q).trim().toLowerCase()
  const all = recentRuns().filter(r => !needle || [r.title, r.code, r.kind].some(x => String(x ?? '').toLowerCase().includes(needle)))
  const runs = all.map(r => {
    const end = r.endedAt ?? (LIVE.has(r.state) ? null : r.lastTurnAt)
    return {
      id: r.id, kind: r.kind, code: r.code, series: r.series, title: r.title, state: r.state, closed: !!r.closed, model: r.model ?? null,
      startedAt: r.startedAt, endedAt: r.endedAt ?? null,
      durationSec: end ? Math.max(0, Math.round((Date.parse(end) - Date.parse(r.startedAt)) / 1000)) : null,
      costUsd: Math.round((r.usage?.cost ?? 0) * 10000) / 10000, sizeBytes: sizeOf(r),
    }
  })
  const byCode = {}
  for (const r of runs) if (r.code) { const b = (byCode[r.code] ??= { count: 0, costUsd: 0 }); b.count++; b.costUsd = Math.round((b.costUsd + r.costUsd) * 10000) / 10000 }
  const totals = { count: runs.length, costUsd: Math.round(runs.reduce((s, r) => s + r.costUsd, 0) * 10000) / 10000, sizeBytes: runs.reduce((s, r) => s + r.sizeBytes, 0) }
  const n = Math.max(1, Math.min(1000, Number(limit) || 200))
  return { runs: runs.slice(0, n), totals, byCode }
}

// ——— 5. cleanup ———
const FINISHED = new Set(['done', 'stopped', 'failed'])
const trash = p => toTrash(p, path.join(RUNS, '..', '.trash'))

export async function cleanupRuns({ olderThanDays, dryRun }) {
  const days = Number(olderThanDays)
  if (!Number.isFinite(days) || days < 3) throw new Error('olderThanDays باید دست‌کم ۳ باشد')
  const cutoff = Date.now() - days * DAY
  const hit = listRuns().filter(r => FINISHED.has(r.state) && Date.parse(r.endedAt ?? r.lastTurnAt ?? r.startedAt) < cutoff)
  const candidates = hit.map(r => ({ id: r.id, title: r.title, sizeBytes: sizeOf(r) }))
  const freedBytes = candidates.reduce((s, c) => s + c.sizeBytes, 0)
  if (dryRun !== false) return { candidates, freedBytes, removed: 0 } // only an explicit dryRun:false removes anything
  let removed = 0
  for (const c of candidates) {
    try { await trash(path.join(RUNS, path.basename(c.id))); sizes.delete(c.id); removed++ } catch {}
  }
  return { candidates, freedBytes, removed }
}
