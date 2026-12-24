// Bridge for the Creator Studio web dashboard (server.mjs).
// The page queues jobs as JSON files in .queue/pending/; this mod claims each one,
// starts a new Claude Code session for it (or answers a chat turn) and writes the outcome to
// .queue/results/, which the server pushes back to the page.
import type { EngineInterface, Register } from 'claude-code'

// Set these two to your clone and your project folder (bin/install-bridge.sh does it for you).
const APP = '__APP__'
const ROOT = '__WORKSPACE__'
const QUEUE = `${APP}/.queue`
const STRATEGY_FILE = `${ROOT}/Series 1/INSTAGRAM_STRATEGY.md`
const KNOWLEDGE_FILE = `${ROOT}/Series 1/INSTAGRAM_KNOWLEDGE.md`
const CAL_S3 = `${ROOT}/Series 2/CONTENT_CALENDAR.md`
const CHAT_MODEL = 'claude-opus-5-6'
const POLL_MS = 1500
const URL_ = 'http://localhost:4747'

type $ = EngineInterface
type ChatMsg = { role: 'user' | 'assistant'; text: string }
type Job =
  | { id: string; type: 'session'; kind: string; title: string; prompt: string; background: string }
  | { id: string; type: 'chat'; model?: string; messages: ChatMsg[] }
type Outcome = { ok: true; text: string } | { ok: false; error: string }

let isDraining = false

const readText = async ($: $, p: string) => {
  try {
    return String(await $.fs.read(p))
  } catch {
    return ''
  }
}

const writeResult = ($: $, id: string, body: Record<string, unknown>) =>
  $.fs.write(`${QUEUE}/results/${id}.json`, JSON.stringify({ id, at: new Date().toISOString(), ...body }))

async function startSession($: $, job: Extract<Job, { type: 'session' }>): Promise<Outcome> {
  const ran = await $.tool.call({
    tool: 'mcp__ccd_session__start_session',
    // The app starts a session unasked only on words typed in its chat; a dashboard press is
    // not that, so it is proposed: a card in Claude Code that one click starts.
    initiation: 'own_initiative',
    context: 'fresh',
    use_worktree: false,
    title: job.title.slice(0, 59),
    prompt: job.prompt,
    background: job.background,
  })
  if (ran.deny !== undefined) return { ok: false, error: ran.deny }
  if (ran.isError) return { ok: false, error: ran.text ?? 'start_session failed' }
  return { ok: true, text: ran.text ?? '' }
}

async function answerChat($: $, job: Extract<Job, { type: 'chat' }>): Promise<Outcome> {
  const [strategy, knowledge, calendar] = await Promise.all([
    readText($, STRATEGY_FILE),
    readText($, KNOWLEDGE_FILE),
    readText($, CAL_S3),
  ])
  const transcript = job.messages.map(m => `${m.role === 'user' ? 'صاحب پروژه' : 'مشاور'}: ${m.text}`).join('\n\n')
  const r = await $.model.complete({
    model: job.model ?? CHAT_MODEL,
    system: [
      {
        text: `تو مشاور استراتژی محتوای پروژهٔ «Creator Studio» هستی و با صاحب پروژه (صاحب پیج) فارسی، دقیق و کوتاه حرف می‌زنی.
وظیفه: کمک به بهبود استراتژی و دانش اینستاگرام/یوتیوب بر پایهٔ داده. قواعد: تاریخ انتشار را فقط صاحب پروژه تعیین می‌کند؛ پیشنهاد تغییر قاعده فقط وقتی دست‌کم ۳ پست در عمر برابر الگو را نشان دهند؛ پست‌ها فقط با پست‌های هم‌وضعیت کولب مقایسه شوند.
وقتی به جمع‌بندی رسیدی، تغییر پیشنهادی را دقیق و جدا بنویس (کدام فایل، کدام بخش، متن تازه) تا صاحب پروژه با دکمهٔ «اعمال» آن را در یک جلسهٔ تازه اعمال کند. تو خودت فایلی تغییر نمی‌دهی.

=== INSTAGRAM_STRATEGY.md ===
${strategy}

=== INSTAGRAM_KNOWLEDGE.md ===
${knowledge}`,
        cache: true,
      },
      { text: `=== تقویم سری ۲ (Series 2/CONTENT_CALENDAR.md) ===\n${calendar.slice(0, 30000)}` },
    ],
    prompt: `${transcript}\n\nمشاور:`,
    maxTokens: 3000,
    timeoutMs: 300_000,
  })
  if (r.isAnswered) return { ok: true, text: r.text.trim() }
  return { ok: false, error: `${r.reason}${r.reason === 'api-error' ? ` ${r.status ?? ''}` : ''}` }
}

async function drain($: $) {
  if (isDraining) return
  isDraining = true
  try {
    const entries = await $.fs.list(`${QUEUE}/pending`).catch(() => [])
    for (const f of entries.filter(x => x.name.endsWith('.json')).sort((a, b) => a.name.localeCompare(b.name))) {
      // Claim it first: another session running this mod then finds the file gone.
      const mv = await $.process.run(['mv', '-n', `${QUEUE}/pending/${f.name}`, `${QUEUE}/claimed/${f.name}`])
      if (mv.exitCode !== 0 || (await $.fs.exists(`${QUEUE}/pending/${f.name}`))) continue
      let job: Job
      try {
        job = JSON.parse(await readText($, `${QUEUE}/claimed/${f.name}`)) as Job
      } catch {
        continue
      }
      try {
        const out = job.type === 'chat' ? await answerChat($, job) : await startSession($, job)
        await writeResult($, job.id, { type: job.type, ...out })
        if (job.type === 'session' && out.ok) $.ui.toast(`داشبورد: کارت جلسهٔ «${job.title}» آماده است؛ برای شروع رویش بزن`)
      } catch (err) {
        await writeResult($, job.id, { type: job.type, ok: false, error: String(err) })
      }
    }
  } finally {
    isDraining = false
  }
}

export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    const started = await next(e)
    await $.command.register({ name: 'iran', description: 'داشبورد Creator Studio را در مرورگر داخلی باز می‌کند' })
    $.clock.every(POLL_MS, () => void drain($))
    // The server is not started here: run `npm start`, or bin/dashboardctl.sh install.
    return started
  })

  on('command.run', { command: 'iran' }, async $ => {
    try {
      await $.tool.call({ tool: 'mcp__Claude_Browser__preview_start', url: URL_ })
      return { text: `داشبورد Creator Studio در مرورگر داخلی باز شد (${URL_}).` }
    } catch {
      return { text: `مرورگر داخلی باز نشد؛ ${URL_} را در مرورگر داخلی باز کن.` }
    }
  })
}
