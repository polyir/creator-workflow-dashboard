#!/usr/bin/env node
// One image from Antigravity's own built-in `generate_image` (Nano Banana), for runs that are not on
// Antigravity themselves:  node dashboard/bin/ag-image.mjs <out.jpg> "<prompt, incl. aspect ratio>"
// Starts a short conversation through bin/ag-turn.mjs, then copies the image it saved under
// ~/.gemini/antigravity/brain/ to <out.jpg>. No fal or any other image API is involved.
// Exit 0 = the file is there. Exit 1 = it will not come; stderr gives the real reason. A server that is
// briefly out of capacity (503) is retried here. Always ends within ~9 minutes (a Bash call allows 10);
// several may run in parallel.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

process.env.AG_RPC_RETRIES = '8' // say so within half a minute when the app is unreachable
const { rpc } = await import('./ag-rpc.mjs')

const [out, prompt] = process.argv.slice(2)
if (!out || !prompt) { console.error('usage: ag-image.mjs <out.jpg> "<prompt>"'); process.exit(2) }

const HERE = path.dirname(fileURLToPath(import.meta.url))
const BRAIN = path.join(os.homedir(), '.gemini', 'antigravity', 'brain')
const started = Date.now()
const DEADLINE = started + 540_000
const BACKOFF = [15_000, 45_000, 90_000] // waits before attempts 2, 3 and 4
const TRANSIENT_RE = /no capacity|unavailable|\b50[0234]\b|overloaded|deadline|timed? ?out/i
const QUOTA_RE = /quota|usage limit|resource.?exhausted/i
const sleep = ms => new Promise(r => setTimeout(r, ms))

/** The image lands in the conversation's folder or its subagent's, so match on the unique name. */
function findImage(tag) {
  let best = null
  for (const d of fs.readdirSync(BRAIN)) {
    let files = []
    try { files = fs.readdirSync(path.join(BRAIN, d)) } catch { continue }
    for (const f of files) {
      if (!f.toLowerCase().startsWith(tag) || !/\.(jpe?g|png|webp)$/i.test(f)) continue
      const p = path.join(BRAIN, d, f), t = fs.statSync(p).mtimeMs
      if (t > (best?.t ?? 0)) best = { p, t }
    }
  }
  return best?.p ?? null
}

/** The orchestrator ends its turn while its image-generator subagent is still working; the subagent's report
 *  wakes it again. Returns its last words once it is idle with every subagent heard from, null before that. */
async function verdict(cascadeId) {
  const t = await rpc('GetCascadeTrajectory', { cascadeId })
  if (!/IDLE/.test(String(t.status ?? ''))) return null
  const steps = t.trajectory?.steps ?? []
  const last = steps.at(-1)
  if (last?.type !== 'CORTEX_STEP_TYPE_PLANNER_RESPONSE' || last.status !== 'CORTEX_STEP_STATUS_DONE') return null
  const asked = steps.findLastIndex(s => s.type === 'CORTEX_STEP_TYPE_INVOKE_SUBAGENT')
  if (asked >= 0 && !steps.slice(asked + 1).some(s => s.type === 'CORTEX_STEP_TYPE_SYSTEM_MESSAGE')) return null
  return last.plannerResponse?.response || 'conversation ended without an image'
}

/** One conversation → { image } or { error }. */
async function attempt() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-image-'))
  const tag = `img_${path.basename(dir).slice(9).toLowerCase().replace(/[^a-z0-9]/g, '')}`
  try {
    fs.writeFileSync(path.join(dir, 'run.json'), JSON.stringify({ agModel: 'gemini-pro-orchestrator-neon' }))
    fs.writeFileSync(path.join(dir, 'prompt.txt'), `Generate exactly one image with your built-in generate_image tool (Nano Banana), via the image-generator subagent if that is how you reach it. Do not use fal, crossagent, Codex, any MCP server, any API or any script. If the built-in tool fails, quote its exact error and stop. Name the image "${tag}". Do nothing else and change no project files.

Image prompt:
${prompt}`)
    const r = spawnSync(process.execPath, [path.join(HERE, 'ag-turn.mjs'), dir, path.join(dir, 'prompt.txt'), 'first'],
      { stdio: 'ignore', timeout: Math.max(1000, Math.min(240_000, DEADLINE - Date.now())) })
    let events = []
    try { events = fs.readFileSync(path.join(dir, 'out.jsonl'), 'utf8').trim().split('\n').map(l => JSON.parse(l)) } catch {}
    const result = events.findLast(e => e.type === 'result')
    if (result?.is_error) return { error: result.result }
    let cascadeId = null
    try { cascadeId = JSON.parse(fs.readFileSync(path.join(dir, 'ag.json'), 'utf8')).cascadeId } catch {}
    if (!cascadeId) return { error: `the turn never started (ag-turn ${r.signal ?? `exit ${r.status}`})` }
    for (const until = Math.min(Date.now() + 180_000, DEADLINE); Date.now() < until;) {
      const said = await verdict(cascadeId) // before the file check, so a file saved just before the end is seen
      const image = findImage(tag)
      if (image) return { image }
      if (said) return { error: said }
      await sleep(3000)
    }
    return { error: `timed out waiting for the image (conversation ${cascadeId})` }
  } catch (e) {
    return { error: String(e.message ?? e) }
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
}

for (let n = 1; ; n++) {
  const { image, error } = await attempt()
  if (image) {
    fs.mkdirSync(path.dirname(path.resolve(out)), { recursive: true })
    fs.copyFileSync(image, out)
    console.log(`${path.resolve(out)}  (${Math.round((Date.now() - started) / 1000)}s, attempt ${n}, from ${image})`)
    process.exit(0)
  }
  const wait = BACKOFF[n - 1]
  const retry = wait && TRANSIENT_RE.test(error) && !QUOTA_RE.test(error) && Date.now() + wait + 60_000 < DEADLINE
  console.error(`attempt ${n} failed: ${error}`)
  if (!retry) {
    console.error(`FAILED: ${path.resolve(out)} was not made and will not appear; do not wait for it.`)
    process.exit(1)
  }
  console.error(`temporary server problem; trying again in ${wait / 1000}s`)
  await sleep(wait)
}
