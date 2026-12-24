// Dashboard side of the Antigravity publish gate (bin/ag-gate.py, installed in ~/.gemini/config/hooks).
// The hook saves each blocked outward call (publish, post, send, upload, delete) as requests/<hash>.json.
// Here the owner sees them and decides: approve writes approvals/<hash>.json, signed with the Keychain key
// `studio-publish-gate-key` and valid for 2 hours, so that exact call can run once; reject only records it.
// Either way the run that asked (matched by its Antigravity conversation id in .runs/<id>/ag.json) is told,
// right away if it is waiting for a reply, otherwise as soon as it is.
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { execFileSync } from 'node:child_process'
import os from 'node:os'
import { RUNS, getRun, replyRun, updateRun } from './runner.mjs'
import { DECIDED, REQUESTS, execute } from './publishing.mjs'

const HOOKS = path.join(os.homedir(), '.gemini', 'config', 'hooks')
const REQ = path.join(HOOKS, 'requests')
const APP = path.join(HOOKS, 'approvals')
const DONE = path.join(HOOKS, 'decided')
const VALID_MS = 2 * 60 * 60_000
const readJson = (p, d = null) => { try { return JSON.parse(fs.readFileSync(p, 'utf8')) } catch { return d } }

function key() {
  return execFileSync('/usr/bin/security', ['find-generic-password', '-a', process.env.USER, '-s', 'studio-publish-gate-key', '-w'],
    { timeout: 5000, stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim()
}

/** Run id for an Antigravity conversation id, from the runs' ag.json files. */
function runFor(conv) {
  if (!conv) return null
  for (const d of fs.readdirSync(RUNS)) if (readJson(path.join(RUNS, d, 'ag.json'))?.cascadeId === conv) return d
  return null
}

/** Pending requests, newest first. */
export function listRequests() {
  let files = []
  try { files = fs.readdirSync(REQ).filter(f => f.endsWith('.json')) } catch { return [] }
  let ours = []
  try { ours = fs.readdirSync(REQUESTS).filter(f => f.endsWith('.json')).map(f => readJson(path.join(REQUESTS, f))).filter(Boolean) } catch {}
  return files.map(f => readJson(path.join(REQ, f))).filter(Boolean)
    .map(r => ({ ...r, runId: runFor(r.conversationId) }))
    .concat(ours)
    .sort((a, b) => String(b.at).localeCompare(String(a.at)))
}

const NAMES = {
  publish_reel: 'انتشار ریل اینستاگرام', publish_reel_file: 'انتشار ریل اینستاگرام', publish_video: 'انتشار ویدیو اینستاگرام',
  publish_image: 'انتشار عکس اینستاگرام', publish_carousel: 'انتشار کاروسل اینستاگرام', publish_story_file: 'انتشار استوری',
  publish_prepared_container: 'انتشار اینستاگرام', post_comment: 'کامنت اینستاگرام', reply_to_comment: 'پاسخ به کامنت',
  send_dm: 'پیام مستقیم اینستاگرام', delete_comment: 'حذف کامنت', hide_comment: 'پنهان کردن کامنت', toggle_media_comments: 'بستن/باز کردن کامنت‌ها',
  upload_video: 'آپلود یوتیوب', update_video: 'ویرایش ویدیو یوتیوب', telegram_post: 'پست تلگرام',
  instagram_schedule_reel: 'زمان‌بندی ریل اینستاگرام', welcome_message: 'پیام خوش‌آمد ربات', create_invite_link: 'لینک دعوت تلگرام',
  cancel_job: 'لغو کار سرور', hostinger_upload_public: 'آپلود عمومی (codex-media)', hostinger_delete_public: 'حذف فایل عمومی',
}
const CONNECTION_NAMES = { 'instagram.reel': 'انتشار ریل اینستاگرام', 'youtube.upload': 'آپلود یوتیوب', 'telegram.video': 'ارسال ویدیو به تلگرام', 'drive.video': 'پشتیبان ویدیو در Drive' }
export const labelOf = r => r.server === 'connections' ? CONNECTION_NAMES[r.tool] ?? r.tool : r.tool === 'publish_reel' ? 'انتشار ریل اینستاگرام + پست تلگرام'
  : r.tool === 'hostinger_upload_public' ? 'آپلود عمومی (codex-media) — همهٔ فایل‌های همین کار'
  : NAMES[r.tool] ?? `${r.server} · ${r.tool}`

// Approval bundle (docs/approval-bundle/SPEC.md): one click covers the follow-on outward calls of the same task.
// Approving publish_reel also allows ONE telegram_post with the same video_url + caption (no force/publish_at).
// Approving an upload also allows the other public uploads of the same run (same conversation) for 2 hours.
const SIBLING_TOOLS = ['hostinger_upload_public']
function writeGrant(r, exp, k) {
  const grants = []
  if (r.tool === 'publish_reel' && r.args?.video_url) {
    const id = crypto.createHash('sha256').update(`tg-bundle|${r.args.video_url}|${r.args.caption ?? ''}`).digest('hex').slice(0, 32)
    grants.push({ id, kind: 'tg-bundle' })
  }
  if (SIBLING_TOOLS.includes(r.tool) && r.conversationId) {
    const id = crypto.createHash('sha256').update(`conv-bundle|${r.conversationId}|${r.server}|${r.tool}`).digest('hex').slice(0, 32)
    grants.push({ id, kind: 'conv-bundle' })
  }
  for (const g of grants) {
    const sig = crypto.createHmac('sha256', k).update(`${g.id}|${exp}`).digest('hex')
    fs.writeFileSync(path.join(APP, `bundle-${g.id}.json`), JSON.stringify({ hash: g.id, kind: g.kind, from: r.hash, exp, sig }))
  }
}

/** Approve or reject one pending request; the asking run is told. */
export function decide(hash, approve, note = '') {
  const h = path.basename(String(hash))
  const own = readJson(path.join(REQUESTS, `${h}.json`))
  if (own) return decideConnection(own, approve, note)
  const f = path.join(REQ, `${h}.json`)
  const r = readJson(f)
  if (!r) throw new Error('این درخواست دیگر در صف نیست')
  // Pending siblings of the same run and tool are decided with this click (one card per task).
  const sibs = SIBLING_TOOLS.includes(r.tool) && r.conversationId
    ? listRequests().filter(x => x.hash !== h && x.tool === r.tool && x.server === r.server && x.conversationId === r.conversationId) : []
  if (approve) {
    const exp = Math.floor((Date.now() + VALID_MS) / 1000)
    const k = key()
    fs.mkdirSync(APP, { recursive: true })
    for (const x of [r, ...sibs]) {
      const sig = crypto.createHmac('sha256', k).update(`${x.hash}|${exp}`).digest('hex')
      fs.writeFileSync(path.join(APP, `${x.hash}.json`), JSON.stringify({ hash: x.hash, exp, sig }))
    }
    writeGrant(r, exp, k)
  }
  for (const x of sibs) {
    fs.mkdirSync(DONE, { recursive: true })
    fs.writeFileSync(path.join(DONE, `${x.hash}.json`), JSON.stringify({ ...x, decision: approve ? 'approved' : 'rejected', note, bundledWith: h, decidedAt: new Date().toISOString() }, null, 2))
    fs.rmSync(path.join(REQ, `${x.hash}.json`), { force: true })
  }
  fs.mkdirSync(DONE, { recursive: true })
  fs.writeFileSync(path.join(DONE, `${h}.json`), JSON.stringify({ ...r, decision: approve ? 'approved' : 'rejected', note, decidedAt: new Date().toISOString() }, null, 2))
  fs.rmSync(f, { force: true })
  const runId = runFor(r.conversationId)
  if (runId) {
    const msg = approve
      ? `[پیام خودکار داشبورد] صاحب پروژه «${labelOf(r)}» را تأیید کرد (درخواست ${h.slice(0, 8)}). همان فراخوان ${r.server}.${r.tool} را دقیقاً با همان آرگومان‌ها دوباره بزن${sibs.length ? ` (و ${sibs.length} آپلود هم‌خانوادهٔ منتظر را هم؛ آپلودهای بعدی همین کار تا ۲ ساعت کارت نمی‌خواهند)` : ''}${r.tool === 'publish_reel' ? '؛ پست تلگرام با همان video_url و caption هم بدون کارت دوم مجاز است' : ''}; تأیید یک‌بار مصرف است و تا ۲ ساعت اعتبار دارد. بعد کار را ادامه بده.${note ? `\nیادداشت صاحب پروژه: ${note}` : ''}`
      : `[پیام خودکار داشبورد] صاحب پروژه «${labelOf(r)}» را رد کرد (درخواست ${h.slice(0, 8)}). این کار را انجام نده و از راه دیگری هم امتحان نکن.${note ? `\nدلیل: ${note}` : ' اگر دلیلش روشن نیست، بپرس.'}`
    notify(runId, msg)
  }
  return { ...r, decision: approve ? 'approved' : 'rejected', runId }
}

/** A request from bin/publish.mjs: on approval the dashboard performs it itself and tells the run the result. */
function decideConnection(r, approve, note) {
  // Removed first, so one card can never run twice.
  fs.rmSync(path.join(REQUESTS, `${r.hash}.json`))
  const record = extra => {
    fs.mkdirSync(DECIDED, { recursive: true })
    fs.writeFileSync(path.join(DECIDED, `${r.hash}.json`), JSON.stringify({ ...r, decision: approve ? 'approved' : 'rejected', note, decidedAt: new Date().toISOString(), ...extra }, null, 2))
  }
  record({})
  const about = `«${labelOf(r)}» (${r.hash.slice(0, 8)})`
  if (!approve) notify(r.runId, `[پیام خودکار داشبورد] صاحب پروژه ${about} را رد کرد.${note ? ` یادداشت: ${note}` : ''} این کار را انجام نده و از راه دیگری هم نفرست.`)
  else {
    execute(r.tool, r.args).then(
      result => { record({ result }); notify(r.runId, `[پیام خودکار داشبورد] صاحب پروژه ${about} را تأیید کرد و داشبورد آن را انجام داد. دوباره نفرست. نتیجه: ${JSON.stringify(result).slice(0, 1500)}`) },
      err => { record({ error: String(err.message ?? err) }); notify(r.runId, `[پیام خودکار داشبورد] ${about} تأیید شد ولی انجام نشد: ${String(err.message ?? err).slice(0, 500)}. پیش از هر تلاش دوباره، در سرویس مقصد ببین چیزی فرستاده شده یا نه.`) },
    )
  }
  return { ...r, decision: approve ? 'approved' : 'rejected' }
}

/** Replies now if the run waits for the owner; otherwise queues the note in run.json for flushGateNotes(). */
// Decisions made within a few seconds of each other (several cards clicked in a row) reach the run as one message.
const pending = new Map()
function notify(runId, msg) {
  const q = pending.get(runId) ?? { msgs: [] }
  q.msgs.push(msg)
  clearTimeout(q.t)
  q.t = setTimeout(() => { pending.delete(runId); deliver(runId, q.msgs.join('\n\n')) }, 4000)
  pending.set(runId, q)
}

function deliver(runId, msg) {
  const run = getRun(runId)
  if (!run) return
  if (['waiting', 'stopped', 'failed'].includes(run.state) && !run.closed) {
    try { replyRun(runId, msg); return } catch {}
  }
  updateRun(runId, r => ({ gateNotes: [...(r.gateNotes ?? []), msg] }))
}

/** Delivers queued gate notes to runs that have since started waiting. */
export function flushGateNotes() {
  for (const d of fs.readdirSync(RUNS)) {
    const run = readJson(path.join(RUNS, d, 'run.json'))
    if (!run?.gateNotes?.length) continue
    const live = getRun(d)
    if (live?.state !== 'waiting' || live.closed) continue
    try {
      replyRun(d, run.gateNotes.join('\n\n'))
      updateRun(d, { gateNotes: [] })
    } catch {}
  }
}
