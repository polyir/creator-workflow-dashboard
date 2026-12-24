// Runs dashboard jobs as headless Claude Code processes (`claude -p`), one folder per run in .runs/.
// A run whose model has engine "antigravity" (models.mjs) runs each turn as bin/ag-turn.mjs instead: same
// files, same states; the Antigravity conversation id lives in ag.json. Pause = cancel the invocation.
// Each turn is a detached `sh` (its own process group) so pause/stop reach claude and every child it
// started; a run outlives a server restart because its state is files: run.json, out.jsonl, progress.json.
import { APP, getUiLang } from './config.mjs'
import fs from 'node:fs'
import path from 'node:path'
import { spawn, execFileSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { fileURLToPath } from 'node:url'
import { ROOT } from './lib.mjs'
import { engineOf, modelInfo } from './models.mjs'

const HERE = path.dirname(fileURLToPath(import.meta.url))
export const RUNS = path.join(HERE, '.runs')
fs.mkdirSync(RUNS, { recursive: true })

const APP_CLI = path.join(process.env.HOME, 'Library/Application Support/Claude/claude-code')

/** The newest Claude Code CLI the desktop app installed, or `claude` on PATH. */
export function cliPath() {
  if (process.env.DASHBOARD_CLI) return process.env.DASHBOARD_CLI
  try {
    const versions = fs.readdirSync(APP_CLI).filter(v => /^\d+\.\d+\.\d+$/.test(v))
      .sort((a, b) => a.split('.').map(Number).reduce((r, x, i) => r || x - b.split('.').map(Number)[i], 0)).reverse()
    for (const v of versions) {
      for (const h of fs.readdirSync(path.join(APP_CLI, v))) {
        const p = path.join(APP_CLI, v, h, 'claude.app/Contents/MacOS/claude')
        if (fs.existsSync(p)) return p
      }
    }
  } catch {}
  return 'claude'
}

/** Long-lived token from `claude setup-token`, kept in Keychain item `claude-dashboard-oauth-token`.
 *  Without it the runs fall back to the normal login, which expires about every 30 days. */
const TOKEN_ITEM = 'claude-dashboard-oauth-token'
let tokenCache = { at: 0, value: '' }
function dashboardToken() {
  if (Date.now() - tokenCache.at < 5 * 60_000) return tokenCache.value
  let value = ''
  try {
    value = execFileSync('security', ['find-generic-password', '-a', process.env.USER, '-s', TOKEN_ITEM, '-w'], { timeout: 5000, stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim()
  } catch {}
  tokenCache = { at: Date.now(), value }
  return value
}

/** A clean environment: the desktop session's own auth proxy must not leak into the runs. */
export const cleanEnv = () => {
  const token = dashboardToken()
  return {
    HOME: process.env.HOME,
    USER: process.env.USER,
    LANG: 'en_US.UTF-8',
    PATH: `/opt/homebrew/opt/ffmpeg-full/bin:${process.env.HOME}/.local/bin:/opt/homebrew/bin:/opt/homebrew/sbin:/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin`,
    ...(token ? { CLAUDE_CODE_OAUTH_TOKEN: token } : {}),
  }
}

let authCache = { at: 0, value: null }
export function authStatus() {
  if (process.env.DASHBOARD_CLI) return { loggedIn: true, cli: process.env.DASHBOARD_CLI, stub: true }
  if (Date.now() - authCache.at < 30_000 && authCache.value) return authCache.value
  try {
    const out = execFileSync(cliPath(), ['auth', 'status'], { env: cleanEnv(), timeout: 15_000 }).toString()
    authCache = { at: Date.now(), value: { ...JSON.parse(out), cli: cliPath() } }
  } catch (err) {
    let parsed = null
    try { parsed = JSON.parse(String(err.stdout ?? '')) } catch {}
    authCache = { at: Date.now(), value: { loggedIn: false, ...(parsed ?? { error: String(err.message ?? err) }), cli: cliPath() } }
  }
  return authCache.value
}

const dir = id => path.join(RUNS, path.basename(id))

/** Whether the Antigravity app is open and its local agent API reachable (bin/ag-env.sh). */
export function antigravityReady() {
  try { execFileSync('/bin/sh', [path.join(HERE, 'bin', 'ag-env.sh')], { timeout: 10_000, stdio: 'ignore' }); return true } catch { return false }
}
const readJson = (p, d = null) => { try { return JSON.parse(fs.readFileSync(p, 'utf8')) } catch { return d } }
const writeJson = (p, v) => fs.writeFileSync(p, JSON.stringify(v, null, 2))
const alive = pid => { try { process.kill(pid, 0); return true } catch { return false } }

const capsRule = caps => caps ? `
SPENDING CAPS for this run, set by the person: fal at most $${caps.fal}, Hedra at most $${caps.hedra}. Estimate the cost before each generation (fal_pricing; Hedra Character-3 ≈ $0.025 per second at 540p) and keep a running total in progress.json as "spend": {"fal": <usd>, "hedra": <usd>}. If the next step would cross a cap, stop and ask instead. The dashboard also measures real spend and pauses you if a cap is crossed.
` : ''

const RULES = (id, caps) => `
You are running headless, started from the dashboard (${APP}). The person (the owner) does not see you work; they see only your progress file and, when your turn ends, your last message, and they answer through the dashboard (your next turn is their reply). Write every message to them in ${getUiLang() === 'en' ? 'English (also the progress fields that ask for Persian, and every question)' : 'Persian'}, short and plain.

PROGRESS — keep this file current; the dashboard draws a progress bar from it:
  ${path.join(RUNS, id, 'progress.json')}
Overwrite it (Write tool) right away with your plan, and again after every milestone, as JSON:
  {"percent": 0-100, "step": "<what you are doing now, Persian>", "done": ["<finished steps>"], "left": ["<remaining steps>"], "eta_minutes": <number or null>, "stage": "working" | "review" | "question" | "done", "video": "<project-relative path of the video to review, or null>", "images": ["<project-relative paths of images to show, e.g. a storyboard sheet>"], "summary": "<one Persian line>"}

STOP AND ASK — end your turn (after setting stage "question" or "review") whenever the person must decide: before any outward action (publishing, uploading, sending, scheduling), before spending noticeably, or when unsure. Never take an outward action without their explicit approval in a reply.

PRODUCTION — when the master video (or carousel) is ready: set stage "review" with "video" pointing at the file, end your turn and ask for corrections. Apply corrections the same way. Only after the person approves: upload the final file and cover to Contabo (contabo-storage), record the links in UPLOAD_METADATA.md and in the calendar notes, update the calendar, then set stage "done" (percent 100).

PUBLISHING — first set stage "question" and summarise file, cover, caption, collaborators and AI label; publish only after the person approves; then update the calendar and set stage "done".

LONG JOBS AND OTHER MODELS — never end your turn just to wait for something that is not the person (another model such as GPT Sol 6.2 / Codex, a render, a generation): ending a turn means "waiting for the owner". A job that finishes within ~9 minutes: run it in the foreground (Bash timeout up to 600000 ms) and wait. A longer one, or several in parallel: start EACH with
  node "${APP}/bin/bg.mjs" ${id} "<short label, e.g. Sol 6.2 · E14>" "<shell command>"
(never nohup/&/disown: background children of your turn are killed when the turn ends), set progress stage "working" with a step like «منتظر Sol 6.2», then end your turn. The dashboard shows «منتظر <label>» and resumes you automatically with each job's exit code and output when all of them have ended.
Never wait for a file with a blind loop (until/for … sleep … [ -s file ]): if the command that makes it fails, the file never comes and you sit idle. Wait for the command itself (its exit code), and read its error output before trying again.

Follow the project's memory and rules as in any session.${capsRule(caps)}`

export function listRuns() {
  return fs.readdirSync(RUNS).filter(d => fs.existsSync(path.join(RUNS, d, 'run.json'))).map(getRun).filter(Boolean)
    .sort((a, b) => b.startedAt.localeCompare(a.startedAt))
}

/** Reads the run, reconciling its state with the process and the log. */
export function getRun(id) {
  const d = dir(id)
  const run = readJson(path.join(d, 'run.json'))
  if (!run) return null
  const progress = readJson(path.join(d, 'progress.json'))
  const exit = fs.existsSync(path.join(d, 'exit')) ? fs.readFileSync(path.join(d, 'exit'), 'utf8').trim() : null
  // The CLI sometimes lingers after its turn (a background task or an MCP server keeps it up):
  // its `result` event is the turn's real end, so after a short grace the leftover group is stopped.
  if (run.state === 'running' && exit === null && alive(run.pid) && turnEnded(d, run)) {
    run.resultSeenAt ??= new Date().toISOString()
    if (Date.now() - Date.parse(run.resultSeenAt) > 15_000) {
      try { process.kill(-run.pid, 'SIGTERM') } catch {}
      setTimeout(() => { try { process.kill(-run.pid, 'SIGKILL') } catch {} }, 5000)
      run.lingered = true
    }
    writeJson(path.join(d, 'run.json'), run)
  }
  // A paused Antigravity run has no process of its own (its invocation was cancelled): it stays paused as is.
  if (run.state === 'running' || (run.state === 'paused' && !run.agPaused)) {
    if (exit !== null || !alive(run.pid) || run.lingered) {
      const hadResult = !!run.resultSeenAt || turnEnded(d, run)
      delete run.resultSeenAt
      delete run.lingered
      const limit = run.stopRequested ? null : limitOf(d, run)
      const pendingJobs = jobsOf(d).filter(j => !j.ended)
      run.state = run.stopRequested ? 'stopped' : limit ? 'limited' : run.agPaused ? 'paused' : exit && exit !== '0' && !hadResult ? 'failed'
        : pendingJobs.length ? 'external' : progress?.stage === 'done' ? 'done' : 'waiting'
      if (run.state === 'external') run.externalSince = new Date().toISOString()
      if (limit) Object.assign(run, { limitResetAt: limit.resetAt, limitText: limit.text, autoResume: run.autoResume ?? true, nextTryAt: limit.resetAt ?? new Date(Date.now() + 20 * 60_000).toISOString() })
      run.endedAt = new Date().toISOString()
      writeJson(path.join(d, 'run.json'), run)
    }
  }
  const { activity, lastText, result, usage } = readLog(d)
  const jobs = jobsOf(d)
  return { ...run, progress, activity, lastText, result, usage, exit, jobs: jobs.length ? jobs : undefined }
}

// ——— external jobs (bin/bg.mjs): long work by another model or tool that outlives a turn ———
/** Jobs started by this run, with whether each has ended and its exit code. */
function jobsOf(d) {
  const jd = path.join(d, 'jobs')
  let files = []
  try { files = fs.readdirSync(jd).filter(f => f.endsWith('.json')) } catch { return [] }
  return files.sort().map(f => {
    const j = readJson(path.join(jd, f))
    if (!j) return null
    const code = fs.existsSync(j.exitFile) ? fs.readFileSync(j.exitFile, 'utf8').trim() : null
    const ended = code !== null || !alive(j.pid)
    return { label: j.label, pid: j.pid, out: path.relative(ROOT, j.out), startedAt: j.startedAt, ended, exitCode: code, consumed: !!j.consumed, file: path.join(jd, f) }
  }).filter(j => j && !j.consumed)
}

const EXTERNAL_TIMEOUT_MS = 3 * 60 * 60_000

/** Resumes runs whose external jobs have all ended; after 3 h, hands the run back to the person. */
export function resumeExternal() {
  for (const r of listRuns()) {
    if (r.state !== 'external' || r.closed) continue
    const d = dir(r.id), jobs = jobsOf(d)
    const timedOut = Date.now() - Date.parse(r.externalSince ?? r.endedAt ?? 0) > EXTERNAL_TIMEOUT_MS
    if (jobs.some(j => !j.ended) && !timedOut) continue
    const lines = jobs.map(j => `- «${j.label}»: ${j.ended ? `تمام شد، کد خروج ${j.exitCode ?? 'نامعلوم (پردازه بسته شد)'}` : 'هنوز تمام نشده (بیش از ۳ ساعت)'}؛ خروجی: ${j.out}`)
    for (const j of jobs) { const v = readJson(j.file); if (v) writeJson(j.file, { ...v, consumed: true }) }
    if (timedOut && jobs.some(j => !j.ended)) {
      updateRun(r.id, { state: 'waiting', externalTimeout: true })
      continue
    }
    try { replyRun(r.id, `[پیام خودکار داشبورد، نه از صاحب پروژه] کارهای بیرونی‌ای که منتظرشان بودی تمام شدند:\n${lines.join('\n')}\nخروجی‌ها را بخوان و کار را از همان‌جا ادامه بده.`) } catch {}
  }
}

/** Whether this turn's output already holds its `result` event. */
function turnEnded(d, run) {
  return tail(path.join(d, 'out.jsonl'), run.logOffset).includes('"type":"result"')
}

// ——— usage limit (the 5-hour window) ———
const LIMIT_RE = /usage limit|hit your (?:\w+ )?limit|limit (?:reached|will reset)|resets? at|5-hour limit|rate_limit_error|429/i

const tail = (f, from) => {
  try {
    const fd = fs.openSync(f, 'r'); const size = fs.fstatSync(fd).size; const start = Math.min(from ?? 0, size)
    const buf = Buffer.alloc(size - start); fs.readSync(fd, buf, 0, buf.length, start); fs.closeSync(fd)
    return buf.toString('utf8')
  } catch { return '' }
}

/** When this turn's output says the plan's usage limit was hit: the message and, when given, the reset time. */
function limitOf(d, run) {
  const out = tail(path.join(d, 'out.jsonl'), run.logOffset)
  const err = tail(path.join(d, 'err.log'), run.errOffset)
  let text = ''
  for (const l of out.split('\n')) {
    try {
      const ev = JSON.parse(l)
      if (ev.type === 'result' && (ev.is_error || LIMIT_RE.test(String(ev.result)))) text = String(ev.result ?? '')
      if (ev.type === 'assistant') for (const b of ev.message?.content ?? []) if (b.type === 'text' && LIMIT_RE.test(b.text) && b.text.length < 400) text = b.text
    } catch {}
  }
  if (!LIMIT_RE.test(text) && LIMIT_RE.test(err)) text = err.trim().split('\n').filter(l => LIMIT_RE.test(l)).pop() ?? ''
  if (!LIMIT_RE.test(text)) return null
  return { text: text.slice(0, 300), resetAt: resetTime(text) }
}

function resetTime(text) {
  const epoch = text.match(/\|(\d{10})\b/)
  if (epoch) return new Date(Number(epoch[1]) * 1000).toISOString()
  const iso = text.match(/\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2})?(\.\d+)?Z?/)
  if (iso) return new Date(iso[0]).toISOString()
  const hm = text.match(/resets?\s+(?:at\s+)?(\d{1,2})(?::(\d{2}))?\s*(am|pm)?/i)
  if (hm) {
    let h = Number(hm[1]) % 12 + (hm[3]?.toLowerCase() === 'pm' ? 12 : 0)
    if (!hm[3]) h = Number(hm[1])
    const t = new Date(); t.setHours(h, Number(hm[2] ?? 0), 0, 0)
    if (t.getTime() < Date.now()) t.setDate(t.getDate() + 1)
    return t.toISOString()
  }
  return null
}

const CONTINUE = 'سقف مصرف دوباره باز شد. کار را دقیقاً از همان جایی که ماند ادامه بده: اول progress.json و فایل‌های ساخته‌شده را بخوان تا ببینی کجا بودی، کار انجام‌شده را دوباره نساز.'

/** Resumes limited runs whose window has reset; with no known reset time, tries every 20 minutes. */
export function resumeLimited() {
  for (const r of listRuns()) {
    if (r.state !== 'limited' || !r.autoResume || r.closed) continue
    if (Date.now() < Date.parse(r.nextTryAt ?? 0) + 60_000) continue
    try { replyRun(r.id, CONTINUE) } catch {}
  }
}

// Parsed logs, keyed by run folder. A log only changes when its run writes to it, so re-parsing the
// whole file is needed only when its size or mtime moved: listRuns() runs every 1.5 s over ~100 MB of logs.
const logCache = new Map() // d → { size, mtimeMs, value }

function readLog(d) {
  const f = path.join(d, 'out.jsonl')
  let st = null
  try { st = fs.statSync(f) } catch {}
  const hit = logCache.get(d)
  if (st && hit && hit.size === st.size && hit.mtimeMs === st.mtimeMs) return hit.value
  const value = parseLog(f)
  if (st) logCache.set(d, { size: st.size, mtimeMs: st.mtimeMs, value }); else logCache.delete(d)
  return value
}

function parseLog(f) {
  let lines = []
  try { lines = fs.readFileSync(f, 'utf8').split('\n').filter(Boolean) } catch {}
  const activity = []
  let lastText = ''
  let result = null
  const usage = { cost: 0, tokens: 0 }
  for (const l of lines) {
    let ev
    try { ev = JSON.parse(l) } catch { continue }
    if (ev.type === 'assistant') {
      for (const b of ev.message?.content ?? []) {
        if (b.type === 'text' && b.text.trim()) { lastText = b.text; activity.push({ kind: 'text', text: b.text.slice(0, 300) }) }
        if (b.type === 'tool_use') activity.push({ kind: 'tool', text: toolLine(b) })
      }
    }
    if (ev.type === 'user' && ev.origin === 'dashboard') activity.push({ kind: 'user', text: ev.text })
    if (ev.type === 'result') {
      result = { isError: ev.is_error, cost: ev.total_cost_usd, ms: ev.duration_ms, text: ev.result }
      usage.cost += Number(ev.total_cost_usd ?? 0)
      const u = ev.usage ?? {}
      usage.tokens += ['input_tokens', 'output_tokens', 'cache_creation_input_tokens', 'cache_read_input_tokens'].reduce((t, k) => t + Number(u[k] ?? 0), 0)
    }
  }
  if (result?.text) lastText = result.text
  return { activity: activity.slice(-40), lastText, result, usage }
}

function toolLine(b) {
  const i = b.input ?? {}
  const name = String(b.name).replace(/^mcp__/, '').replace(/__/g, ' › ')
  const arg = i.description ?? i.command ?? i.file_path ?? i.path ?? i.pattern ?? i.url ?? i.prompt ?? ''
  return `${name}${arg ? ` — ${String(arg).replace(/\s+/g, ' ').slice(0, 140)}` : ''}`
}

function turn(id, text, { isFirst }) {
  const d = dir(id)
  const run = readJson(path.join(d, 'run.json'))
  try { fs.unlinkSync(path.join(d, 'exit')) } catch {}
  const size = f => { try { return fs.statSync(path.join(d, f)).size } catch { return 0 } }
  run.logOffset = size('out.jsonl')
  run.errOffset = size('err.log')
  fs.writeFileSync(path.join(d, `prompt-${Date.now()}.txt`), text)
  if (!isFirst) fs.appendFileSync(path.join(d, 'out.jsonl'), `${JSON.stringify({ type: 'user', origin: 'dashboard', text })}\n`)
  const q = s => `'${String(s).replace(/'/g, `'\\''`)}'`
  if (engineOf(run.model) === 'antigravity') {
    // No system prompt flag here: the rules lead the first message; later turns get a one-line reminder.
    const body = isFirst ? `${RULES(id, run.caps)}\n\n---\n\n${text}`
      : `${text}\n\n(یادآوری: قواعد اجرای داشبورد در پیام اول همین گفتگو؛ progress.json را به‌روز نگه دار.)`
    const pf = path.join(d, `ag-prompt-${Date.now()}.txt`)
    fs.writeFileSync(pf, body)
    const script = `${q(process.execPath)} ${q(path.join(HERE, 'bin', 'ag-turn.mjs'))} ${q(d)} ${q(pf)} ${isFirst ? 'first' : 'next'} 2>> ${q(path.join(d, 'err.log'))} < /dev/null; echo $? > ${q(path.join(d, 'exit'))}`
    const child = spawn('/bin/sh', ['-c', script], { cwd: ROOT, env: cleanEnv(), detached: true, stdio: 'ignore' })
    child.unref()
    Object.assign(run, { pid: child.pid, state: 'running', stopRequested: false, agPaused: false, capHit: null, turns: (run.turns ?? 0) + 1, lastTurnAt: new Date().toISOString() })
    writeJson(path.join(d, 'run.json'), run)
    return getRun(id)
  }
  const args = [
    '-p', text,
    '--output-format', 'stream-json', '--verbose',
    '--permission-mode', 'bypassPermissions',
    '--append-system-prompt', RULES(id, run.caps),
    ...(run.model ? ['--model', run.model] : []),
    ...(isFirst ? ['--session-id', run.sessionId] : ['--resume', run.sessionId]),
  ]
  const script = `${q(cliPath())} ${args.map(q).join(' ')} >> ${q(path.join(d, 'out.jsonl'))} 2>> ${q(path.join(d, 'err.log'))} < /dev/null; echo $? > ${q(path.join(d, 'exit'))}`
  const child = spawn('/bin/sh', ['-c', script], { cwd: ROOT, env: cleanEnv(), detached: true, stdio: 'ignore' })
  child.unref()
  Object.assign(run, { pid: child.pid, state: 'running', stopRequested: false, agPaused: false, capHit: null, turns: (run.turns ?? 0) + 1, lastTurnAt: new Date().toISOString() })
  writeJson(path.join(d, 'run.json'), run)
  return getRun(id)
}

export function startRun({ kind, code = null, series = null, title, prompt, caps = null, model = null }) {
  const engine = engineOf(model)
  if (engine === 'antigravity') {
    if (!antigravityReady()) throw new Error('Antigravity باز نیست؛ اپ را باز کن و دوباره بزن')
  } else if (!authStatus().loggedIn) throw new Error('Claude Code برای اجرای پس‌زمینه وارد حساب نشده است (claude auth login)')
  const live = code && listRuns().find(r => r.code === code && ['running', 'paused', 'waiting', 'limited', 'external'].includes(r.state))
  if (live) throw new Error(`برای ${code} یک فرایند باز هست؛ همان را ادامه بده یا متوقفش کن`)
  const id = `${new Date().toISOString().replace(/[-:T]/g, '').slice(0, 14)}-${randomUUID().slice(0, 6)}`
  fs.mkdirSync(dir(id), { recursive: true })
  writeJson(path.join(dir(id), 'run.json'), {
    id, kind, code, series, title, caps, model, engine, ...(engine === 'antigravity' ? { agModel: modelInfo(model).agModel } : {}),
    sessionId: randomUUID(), state: 'starting', startedAt: new Date().toISOString(), turns: 0,
  })
  writeJson(path.join(dir(id), 'progress.json'), { percent: 0, step: 'در حال شروع…', done: [], left: [], eta_minutes: null, stage: 'working', video: null, summary: '' })
  return turn(id, prompt, { isFirst: true })
}

export function replyRun(id, text, model = null) {
  const run = getRun(id)
  if (!run) throw new Error('فرایند پیدا نشد')
  if (run.state === 'running' || (run.state === 'paused' && !run.agPaused)) throw new Error('فرایند هنوز در حال کار است؛ صبر کن تا نوبتش تمام شود، یا متوقفش کن')
  const p = readJson(path.join(dir(id), 'progress.json'), {})
  writeJson(path.join(dir(id), 'progress.json'), { ...p, stage: 'working', step: 'در حال انجام پاسخ تو…' })
  if (model && engineOf(model) !== engineOf(run.model)) throw new Error('موتور این فرایند (Claude یا Antigravity) وسط کار عوض نمی‌شود؛ یک فرایند تازه شروع کن')
  if (engineOf(run.model) === 'antigravity' && !antigravityReady()) throw new Error('Antigravity باز نیست؛ اپ را باز کن و دوباره بفرست')
  if (model) updateRun(id, { model, ...(engineOf(model) === 'antigravity' ? { agModel: modelInfo(model).agModel } : {}) })
  return turn(id, text, { isFirst: false })
}

export function signalRun(id, action) {
  const d = dir(id)
  const run = readJson(path.join(d, 'run.json'))
  if (!run) throw new Error('فرایند پیدا نشد')
  const group = sig => { try { process.kill(-run.pid, sig) } catch { try { process.kill(run.pid, sig) } catch {} } }
  const ag = engineOf(run.model) === 'antigravity'
  // Antigravity works in its own app, so freezing our poller would not stop it: pause cancels the
  // invocation instead; «ادامه» (or a reply) continues the same conversation with the caps in force now.
  if (action === 'pause' && run.state === 'running' && ag) { group('SIGTERM'); run.agPaused = true }
  else if (action === 'pause' && run.state === 'running') { group('SIGSTOP'); run.state = 'paused' }
  else if (action === 'resume' && run.agPaused && ['paused', 'waiting'].includes(run.state)) {
    return replyRun(id, `[پیام خودکار داشبورد] مکث برداشته شد؛ این توقف به خاطر خطای کار تو نبود.${run.caps ? ` سقف هزینهٔ فعلی: fal ${run.caps.fal} دلار، Hedra ${run.caps.hedra} دلار (جای سقف پیام اول).` : ''} کار را دقیقاً از همان جایی که ماند ادامه بده: اول progress.json و فایل‌های ساخته‌شده را بخوان، کار انجام‌شده و درخواست‌های فرستاده‌شدهٔ پولی را دوباره نساز.`)
  }
  else if (action === 'resume' && run.state === 'paused') { group('SIGCONT'); run.state = 'running' }
  else if (action === 'stop') {
    run.stopRequested = true
    for (const j of jobsOf(d)) if (!j.ended) { try { process.kill(-j.pid, 'SIGTERM') } catch {} }
    if (run.state === 'paused' && !run.agPaused) group('SIGCONT')
    if (!run.agPaused || run.state === 'running') { group('SIGTERM'); setTimeout(() => group('SIGKILL'), 4000) }
    run.state = 'stopped'
    run.endedAt = new Date().toISOString()
  } else if (action === 'auto-on' || action === 'auto-off') { run.autoResume = action === 'auto-on'
  } else if (action === 'close') { run.state = ['waiting', 'external'].includes(run.state) ? 'done' : run.state; run.closed = true }
  writeJson(path.join(d, 'run.json'), run)
  return getRun(id)
}

export function updateRun(id, patch) {
  const f = path.join(dir(id), 'run.json')
  const run = readJson(f)
  if (!run) return null
  writeJson(f, { ...run, ...(typeof patch === 'function' ? patch(run) : patch) })
  return getRun(id)
}
