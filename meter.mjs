// Real spend of each capped run. Several runs share one fal and one Hedra account, so a wallet balance cannot
// say who spent what (P11 was paused for P9's clips, 2026-12-23). fal and Hedra both list every paid job with
// its id and cost, and a run's log holds the ids of the jobs it submitted: each job is charged to the run whose
// log names it first. Jobs no log names (a script that never printed the id) are split between the runs that
// were working then, Antigravity ones first: only their logs can miss an id.
import fs from 'node:fs'
import path from 'node:path'
import { falJobsSince, hedraJobsSince } from './usage.mjs'

const ID_RE = /(?:request_id|job_id|fal_requests)[^0-9a-f]{1,16}([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})/gi
const scans = new Map() // log path → { offset, ids: Map(id → ms first named) }

/** Ids named in a run's log, read incrementally (logs reach many MB). */
export function idsInLog(file) {
  let size = 0
  try { size = fs.statSync(file).size } catch { return new Map() }
  let s = scans.get(file)
  if (!s || size < s.offset) scans.set(file, s = { offset: 0, ids: new Map() })
  if (size > s.offset) {
    const fd = fs.openSync(file, 'r')
    const buf = Buffer.alloc(size - s.offset)
    fs.readSync(fd, buf, 0, buf.length, s.offset); fs.closeSync(fd)
    const end = buf.lastIndexOf(10) + 1 // only whole lines; the rest is read next time
    for (const line of buf.subarray(0, end).toString('utf8').split('\n')) {
      if (!/request_id|job_id|fal_requests/.test(line)) continue
      const at = Date.parse(line.match(/"timestamp":"([^"]+)"/)?.[1] ?? '') || Date.now()
      for (const m of line.matchAll(ID_RE)) if (!s.ids.has(m[1].toLowerCase())) s.ids.set(m[1].toLowerCase(), at)
    }
    s.offset += end
  }
  return s.ids
}

/** Splits jobs [{id, at, cost}] between runs → Map(run id → usd). `ids` maps run id → idsInLog(). */
export function attribute(jobs, runs, ids) {
  const out = new Map(runs.map(r => [r.id, 0]))
  const add = (r, usd) => out.set(r.id, out.get(r.id) + usd)
  for (const j of jobs) {
    const id = String(j.id).toLowerCase(), at = Date.parse(j.at)
    const owner = runs.filter(r => ids.get(r.id)?.has(id)).sort((a, b) => ids.get(a.id).get(id) - ids.get(b.id).get(id))[0]
    if (owner) { add(owner, j.cost); continue }
    // A bill can come a few minutes after the job, so a run that has just stopped still counts.
    const then = runs.filter(r => Date.parse(r.startedAt) <= at && (r.state === 'running' || Date.parse(r.endedAt ?? 0) + 10 * 60_000 >= at))
    const ag = then.filter(r => r.engine === 'antigravity')
    const share = ag.length ? ag : then
    for (const r of share) add(r, j.cost / share.length)
  }
  return out
}

/** { fal, hedra } per run; a service that did not answer gives null (keep the last figure, never guess). */
export async function spendOf(targets, allRuns, runsDir) {
  const since = targets.map(r => r.startedAt).sort()[0]
  // Every run that overlaps the targets takes part, so its jobs are not mistaken for theirs.
  const runs = allRuns.filter(r => ['running', 'paused', 'external', 'waiting', 'limited'].includes(r.state) || (r.endedAt ?? r.startedAt) >= since)
  const ids = new Map(runs.map(r => [r.id, idsInLog(path.join(runsDir, r.id, 'out.jsonl'))]))
  const [fal, hedra] = await Promise.all([falJobsSince, hedraJobsSince].map(f => f(since).then(jobs => attribute(jobs, runs, ids)).catch(() => null)))
  return new Map(targets.map(r => [r.id, { fal: fal?.get(r.id) ?? null, hedra: hedra?.get(r.id) ?? null }]))
}
