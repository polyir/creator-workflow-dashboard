#!/usr/bin/env node
// One dashboard turn on Antigravity (engine "antigravity" in models.mjs), started by runner.mjs in its own
// process group:  node ag-turn.mjs <run dir> <prompt file> <first|next>
// Starts (first) or continues the run's Antigravity conversation in the Creator Studio project, then mirrors its
// steps into out.jsonl in the same stream-json shape `claude -p` writes, so the runner, progress bar and
// activity list work unchanged. Ends with a `result` event. SIGTERM = cancel the invocation (pause/stop).
// Uses the app's local agent API (internal, may change with Antigravity updates): address and CSRF token
// come from bin/ag-env.sh (through bin/ag-rpc.mjs) and are never written to disk.
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { rpc } from './ag-rpc.mjs'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const [dir, promptFile, mode] = process.argv.slice(2)
const OUT = path.join(dir, 'out.jsonl')
const STATE = path.join(dir, 'ag.json')
/** Antigravity project that holds the Creator Studio folder (~/.gemini/config/projects); found by path. */
const PROJECT_DIR = path.join(process.env.HOME, '.gemini', 'config', 'projects')
const ROOT = (await import('../config.mjs')).WORKSPACE

const readJson = (p, d = null) => { try { return JSON.parse(fs.readFileSync(p, 'utf8')) } catch { return d } }
const emit = ev => fs.appendFileSync(OUT, `${JSON.stringify(ev)}\n`)
const sleep = ms => new Promise(r => setTimeout(r, ms))
const started = Date.now()

function projectId() {
  const target = ROOT + path.sep
  let best = null
  for (const f of fs.readdirSync(PROJECT_DIR).filter(f => f.endsWith('.json'))) {
    const p = readJson(path.join(PROJECT_DIR, f))
    for (const r of p?.projectResources?.resources ?? []) {
      const uri = r.folderUri ?? r.gitFolder?.folderUri
      if (!uri?.startsWith('file://')) continue
      const folder = path.resolve(decodeURIComponent(new URL(uri).pathname)) + path.sep
      if (target.startsWith(folder) && folder.length > (best?.len ?? 0)) best = { id: p.id, len: folder.length }
    }
  }
  if (!best) throw new Error('پوشهٔ Creator Studio در Antigravity پروژه نیست؛ یک بار آن را در اپ باز کن')
  return best.id
}

async function model(modelId) {
  const d = await rpc('GetCascadeModelConfigData', {})
  const m = (d.clientModelConfigs ?? []).find(c => c.modelId === modelId)
  if (!m) throw new Error(`مدل ${modelId} در Antigravity پیدا نشد`)
  return { enumId: m.modelOrAlias.model, label: m.label, quota: m.quotaInfo?.remainingFraction, resetTime: m.quotaInfo?.resetTime }
}

const QUOTA_RE = /quota|resource.?exhausted|rate.?limit|429/i
const limitText = resetTime => `Antigravity usage limit reached for this model${resetTime ? `; resets at ${resetTime}` : ''}.`

/** Tool call → the `tool_use` shape the runner's activity list reads (description/command/file_path/…). */
function toolUse(tc) {
  let a = {}
  try { a = JSON.parse(tc.argumentsJson || '{}') } catch {}
  if (tc.name === 'call_mcp_tool') {
    let inner = a.Arguments ?? ''
    if (typeof inner !== 'string') inner = JSON.stringify(inner)
    return { type: 'tool_use', name: `${a.ServerName ?? 'mcp'} › ${a.ToolName ?? '?'}`, input: { description: inner.slice(0, 140) } }
  }
  const file = a.AbsolutePath ?? a.TargetFile ?? a.Path ?? a.FilePath ?? a.DirectoryPath ?? a.SearchPath
  return {
    type: 'tool_use',
    name: tc.name,
    input: {
      ...(a.CommandLine ? { command: a.CommandLine } : {}),
      ...(file ? { file_path: String(file).replace(`${ROOT}/`, '') } : {}),
      ...(a.Query ?? a.Pattern ? { pattern: a.Query ?? a.Pattern } : {}),
      ...(a.Url ? { url: a.Url } : {}),
    },
  }
}

const FINAL = new Set(['CORTEX_STEP_STATUS_DONE', 'CORTEX_STEP_STATUS_ERROR', 'CORTEX_STEP_STATUS_CANCELED'])

async function main() {
  const run = readJson(path.join(dir, 'run.json'))
  const state = readJson(STATE, {})
  const m = await model(run.agModel)
  if (m.quota === 0) {
    emit({ type: 'result', is_error: true, result: limitText(m.resetTime), total_cost_usd: 0, duration_ms: 0, usage: {} })
    return 0
  }
  let cascadeId = mode === 'first' ? null : state.cascadeId
  if (!cascadeId) {
    const s = await rpc('StartCascade', {
      source: 'CORTEX_TRAJECTORY_SOURCE_AGENT_API',
      projectEnvConfig: { projectId: projectId(), defaultProjectEnvironment: {} },
    })
    cascadeId = s?.cascadeId
    if (!cascadeId) throw new Error('Antigravity شناسهٔ گفتگو نداد')
    fs.writeFileSync(STATE, JSON.stringify({ cascadeId, model: m.label, project: 'Creator Studio' }, null, 2))
  }
  emit({ type: 'system', subtype: 'init', engine: 'antigravity', model: m.label, cascadeId })

  const before = (await rpc('GetCascadeTrajectory', { cascadeId })).trajectory?.steps?.length ?? 0
  let cursor = before
  let cancelled = false
  const cancel = async () => {
    if (cancelled) return
    cancelled = true
    await rpc('CancelCascadeInvocation', { cascadeId }, 3000).catch(() => {})
    emit({ type: 'result', is_error: false, result: 'کار Antigravity متوقف شد. با یک پاسخ از همین‌جا ادامه می‌دهد.', total_cost_usd: 0, duration_ms: Date.now() - started, usage: {} })
    process.exit(143)
  }
  process.on('SIGTERM', cancel)
  process.on('SIGINT', cancel)

  await rpc('SendUserCascadeMessage', {
    cascadeId,
    items: [{ text: fs.readFileSync(promptFile, 'utf8') }],
    cascadeConfig: { plannerConfig: { requestedModel: { model: m.enumId } } },
  })

  // Paid fal/Hedra jobs are charged to the run whose log names their id (meter.mjs), so ids found in tool
  // results, subagents' included, are written to the log.
  const ids = new Set()
  const noteIds = step => {
    const text = JSON.stringify({ ...step, metadata: undefined, plannerResponse: undefined })
    const fresh = [...text.matchAll(/(?:request_id|job_id)[^0-9a-f]{1,16}([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})/gi)].map(m => m[1]).filter(id => !ids.has(id))
    for (const id of fresh) { ids.add(id); emit({ type: 'system', subtype: 'paid_job', timestamp: step.metadata?.completedAt ?? new Date().toISOString(), request_id: id }) }
  }
  // Subagents work in conversations of their own, and the orchestrator goes idle while they do.
  const subs = new Map() // conversation id → { cursor, busy }
  async function pollSubs() {
    for (const [id, s] of subs) {
      if (!s.busy) continue
      const t = await rpc('GetCascadeTrajectory', { cascadeId: id }).catch(() => null)
      if (!t) { s.busy = false; continue }
      const st = t.trajectory?.steps ?? []
      while (s.cursor < st.length && FINAL.has(st[s.cursor].status)) noteIds(st[s.cursor++])
      s.busy = !/IDLE|ERROR/i.test(String(t.status ?? ''))
    }
  }

  let quietSince = 0
  let lastText = ''
  let sawPlanner = false
  for (;;) {
    await sleep(3000)
    const t = await rpc('GetCascadeTrajectory', { cascadeId })
    const status = String(t.status ?? '')
    const steps = t.trajectory?.steps ?? []
    while (cursor < steps.length && FINAL.has(steps[cursor].status)) {
      const s = steps[cursor++]
      noteIds(s)
      for (const r of s.invokeSubagent?.results ?? []) if (r.conversationId) subs.set(r.conversationId, { cursor: 0, busy: true })
      if (s.type === 'CORTEX_STEP_TYPE_PLANNER_RESPONSE') {
        sawPlanner = true
        const p = s.plannerResponse ?? {}
        const content = []
        if (p.response?.trim()) { lastText = p.response; content.push({ type: 'text', text: p.response }) }
        for (const tc of p.toolCalls ?? []) content.push(toolUse(tc))
        if (content.length) emit({ type: 'assistant', message: { content } })
      }
      if (s.status === 'CORTEX_STEP_STATUS_ERROR') {
        const msg = JSON.stringify(s.error ?? s.errorMessage ?? s).slice(0, 600)
        if (QUOTA_RE.test(msg)) {
          const q = await model(run.agModel).catch(() => ({}))
          emit({ type: 'result', is_error: true, result: limitText(q.resetTime), total_cost_usd: 0, duration_ms: Date.now() - started, usage: {} })
          return 0
        }
        emit({ type: 'assistant', message: { content: [{ type: 'text', text: `خطای Antigravity در یک مرحله: ${msg.slice(0, 280)}` }] } })
      }
    }
    if (/WAIT/i.test(status)) {
      emit({ type: 'result', is_error: false, result: `Antigravity منتظر تأیید در خود اپ است (گفتگوی ${cascadeId}). در اپ تأیید یا رد کن، بعد این‌جا «ادامه» بفرست.`, total_cost_usd: 0, duration_ms: Date.now() - started, usage: {} })
      return 0
    }
    const last = steps[steps.length - 1]
    if (/IDLE/.test(status) && sawPlanner && cursor >= steps.length && last?.type === 'CORTEX_STEP_TYPE_PLANNER_RESPONSE' && last?.status === 'CORTEX_STEP_STATUS_DONE') {
      // Not the end while a subagent is still working, nor in the moments before its report wakes the orchestrator.
      await pollSubs()
      if ([...subs.values()].some(s => s.busy)) { quietSince = 0; continue }
      const asked = steps.findLastIndex(s => s.type === 'CORTEX_STEP_TYPE_INVOKE_SUBAGENT')
      quietSince ||= Date.now()
      if (asked >= before && !steps.slice(asked + 1).some(s => s.type === 'CORTEX_STEP_TYPE_SYSTEM_MESSAGE') && Date.now() - quietSince < 15_000) continue
      emit({ type: 'result', is_error: false, result: lastText || '(بدون پیام پایانی)', total_cost_usd: 0, duration_ms: Date.now() - started, usage: {} })
      return 0
    }
    quietSince = 0
    if (/ERROR/i.test(status)) {
      emit({ type: 'result', is_error: true, result: `اجرای Antigravity با خطا تمام شد (${status})؛ گفتگو ${cascadeId} را در اپ ببین.`, total_cost_usd: 0, duration_ms: Date.now() - started, usage: {} })
      return 1
    }
  }
}

main().then(code => process.exit(code), err => {
  emit({ type: 'result', is_error: true, result: `Antigravity: ${err.message}`, total_cost_usd: 0, duration_ms: Date.now() - started, usage: {} })
  process.exit(1)
})
