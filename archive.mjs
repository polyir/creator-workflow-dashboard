// Weekly archive (bin/media-archive.py), scheduled by the dashboard server because it already has Desktop access.
// - backup: every hour, and within minutes of a newly published row (published folders → Drive, hash-verified).
// - propose: Saturday 09:00 local (or the first time the server is up after it): the list of archived media
//   that may be deleted, shown as a card + macOS notification.
// - delete: only after the owner approves that exact list in the dashboard; each file is re-hashed first.
import { python } from './platform.mjs'
import fs from 'node:fs'
import path from 'node:path'
import { spawn } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { config } from './config.mjs'

const DIR = path.dirname(fileURLToPath(import.meta.url))
const OUT = path.join(DIR, '.archive')
const TOOL = path.join(DIR, 'bin', 'media-archive.py')
const WEEKLY = path.join(OUT, 'weekly.json')
const readJson = (p, d = null) => { try { return JSON.parse(fs.readFileSync(p, 'utf8')) } catch { return d } }
let running = null   // { cmd, since }

function run(cmd, ...args) {
  // Off until you name an rclone remote in studio.config.json: nothing is backed up or deleted without it.
  if (running || !config.archiveRemote) return false
  fs.mkdirSync(OUT, { recursive: true })
  const err = fs.openSync(path.join(OUT, 'jobs.log'), 'a')
  const p = spawn(python(), ['-I', TOOL, cmd, ...args], { cwd: DIR, stdio: ['ignore', err, err] })
  running = { cmd, since: new Date().toISOString() }
  p.on('exit', () => { running = null })
  return true
}

/** Start of the current archive week: the latest Saturday 09:00 local time that has passed. */
function weekKey(now = new Date()) {
  const d = new Date(now); d.setHours(9, 0, 0, 0)
  d.setDate(d.getDate() - ((d.getDay() - 6 + 7) % 7))
  if (d > now) d.setDate(d.getDate() - 7)
  return d.toISOString().slice(0, 10)
}

export function archiveStatus() {
  const prop = readJson(path.join(OUT, 'proposal.json'))
  const last = readJson(path.join(OUT, 'last.json'))
  const short = prop && {
    ...prop, files: (prop.files ?? []).slice().sort((a, b) => b.size - a.size).slice(0, 300).map(f => ({ rel: f.rel, size: f.size })),
  }
  return { proposal: short, last, running, week: readJson(WEEKLY) }
}

export function approveArchive(id) {
  const p = path.join(OUT, 'proposal.json')
  const prop = readJson(p)
  if (!prop || prop.id !== id) throw new Error('این فهرست دیگر معتبر نیست؛ صفحه را تازه کن')
  if (prop.state !== 'pending') throw new Error('این فهرست قبلاً بررسی شده')
  if (running) throw new Error('یک کار آرشیو در حال اجراست؛ چند دقیقهٔ دیگر دوباره بزن')
  fs.writeFileSync(p, JSON.stringify({ ...prop, state: 'approved', approvedAt: new Date().toISOString() }, null, 1))
  run('delete', '--id', id)
  return archiveStatus()
}

export function skipArchive(id) {
  const p = path.join(OUT, 'proposal.json')
  const prop = readJson(p)
  if (!prop || prop.id !== id) throw new Error('این فهرست دیگر معتبر نیست')
  fs.writeFileSync(p, JSON.stringify({ ...prop, state: 'skipped', skippedAt: new Date().toISOString() }, null, 1))
  return archiveStatus()
}

/** Timers: hourly backup, backup soon after a new publish, weekly proposal. `publishedCodes` reads the calendar. */
export function startArchive(publishedCodes) {
  let known = null
  const tick = () => {
    try {
      const wk = weekKey()
      if (readJson(WEEKLY)?.week !== wk && !running) {
        fs.mkdirSync(OUT, { recursive: true })
        fs.writeFileSync(WEEKLY, JSON.stringify({ week: wk, at: new Date().toISOString() }))
        run('propose')
        return
      }
      const codes = new Set(publishedCodes())
      if (known && [...codes].some(c => !known.has(c))) run('backup')
      known = codes
    } catch {}
  }
  setTimeout(tick, 60_000)
  setInterval(tick, 5 * 60_000)
  setInterval(() => run('backup'), 60 * 60_000)
}
