#!/usr/bin/env node
// Start a long job for a dashboard run so that it outlives the run's turn, and let the dashboard wait for it.
// Usage (from a run):  node bin/bg.mjs <run-id> "<label, e.g. Sol 6.2 · E14>" "<shell command>"
// The job gets its own process group (the runner stops a finished turn's group; this one is not part of it).
// It is recorded in .runs/<run-id>/jobs/<n>.json; when every job has ended, the runner resumes the run by itself
// with each job's exit code and output path. While jobs run, the dashboard shows «منتظر <label>», not «منتظر تو».
import fs from 'node:fs'
import path from 'node:path'
import { spawn } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const [runId, label, command] = process.argv.slice(2)
if (!runId || !label || !command) {
  console.error('usage: node bin/bg.mjs <run-id> "<label>" "<shell command>"')
  process.exit(2)
}
const HERE = path.dirname(fileURLToPath(import.meta.url))
const ROOT = (await import('../config.mjs')).WORKSPACE
const runDir = path.join(HERE, '..', '.runs', path.basename(runId))
if (!fs.existsSync(path.join(runDir, 'run.json'))) { console.error(`no run ${runId}`); process.exit(1) }
const jobs = path.join(runDir, 'jobs')
fs.mkdirSync(jobs, { recursive: true })
const n = `${Date.now()}-${process.pid}`
const out = path.join(jobs, `${n}.out`)
const exitFile = path.join(jobs, `${n}.exit`)
const q = s => `'${String(s).replace(/'/g, `'\\''`)}'`
const fd = fs.openSync(out, 'a')
const child = spawn('/bin/sh', ['-c', `(${command}) < /dev/null; echo $? > ${q(exitFile)}`], { cwd: ROOT, detached: true, stdio: ['ignore', fd, fd], env: process.env })
child.unref()
fs.writeFileSync(path.join(jobs, `${n}.json`), JSON.stringify({ label, command, pid: child.pid, out, exitFile, startedAt: new Date().toISOString() }, null, 2))
console.log(`started «${label}» pid ${child.pid}; output → ${path.relative(ROOT, out)}`)
console.log('You may end your turn now: the dashboard shows the run as waiting for this job and resumes you when it ends.')
