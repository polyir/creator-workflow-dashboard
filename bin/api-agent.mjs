// The built-in agent: runs a production turn with any language model API that supports tools. It reads
// and writes files and runs commands in the project, like the other engines, and logs in the same
// format, so the dashboard shows progress the same way. No permission prompts: see the README.
// Usage: node bin/api-agent.mjs <run folder>   (the prompt comes on stdin)
import fs from 'node:fs'
import path from 'node:path'
import { spawn } from 'node:child_process'
import { conversation } from '../llm.mjs'
import { llmConnection } from '../connections.mjs'
import { modelInfo } from '../models.mjs'
import { WORKSPACE, APP } from '../config.mjs'
import { isWin, killTree } from '../platform.mjs'

const runDir = process.argv[2]
const run = JSON.parse(fs.readFileSync(path.join(runDir, 'run.json'), 'utf8'))
const info = modelInfo(run.model)
const conn = llmConnection(info.provider)
const started = Date.now()
const usage = { input_tokens: 0, output_tokens: 0 }
const log = event => process.stdout.write(`${JSON.stringify({ timestamp: new Date().toISOString(), ...event })}\n`)
const finish = (text, isError = false) => {
  log({ type: 'result', is_error: isError, result: text, usage, duration_ms: Date.now() - started, total_cost_usd: 0 })
  process.exit(isError ? 1 : 0)
}
if (!conn) finish(`The connection «${info.provider}» is gone. Reconnect it on the Connections page.`, true)

const MAX_OUTPUT = 20_000
const clip = s => (s.length > MAX_OUTPUT ? `${s.slice(0, MAX_OUTPUT / 2)}\n…[${s.length - MAX_OUTPUT} characters cut]…\n${s.slice(-MAX_OUTPUT / 2)}` : s)
const resolve = p => path.resolve(WORKSPACE, String(p ?? ''))

function runCommand({ command, timeout_seconds: seconds }) {
  return new Promise(ok => {
    const child = spawn(String(command), { cwd: WORKSPACE, shell: true, detached: !isWin, windowsHide: true, env: process.env, stdio: ['ignore', 'pipe', 'pipe'] })
    let out = '', late = false
    const timer = setTimeout(() => { late = true; killTree(child.pid, 'SIGKILL') }, Math.min(Math.max(Number(seconds) || 600, 1), 3600) * 1000)
    const add = d => { out += d; if (out.length > 4 * MAX_OUTPUT) out = out.slice(-3 * MAX_OUTPUT) }
    child.stdout.on('data', add)
    child.stderr.on('data', add)
    child.on('error', e => { clearTimeout(timer); ok(`error: ${e.message}`) })
    child.on('close', code => { clearTimeout(timer); ok(`${out}\n[${late ? 'stopped: time limit' : `exit code ${code}`}]`) })
  })
}

const s = (description, extra = {}) => ({ type: 'string', description, ...extra })
const n = description => ({ type: 'integer', description })
const object = (properties, required) => ({ type: 'object', properties, required })
const TOOLS = [
  {
    name: 'run_command', description: `Run a command in the project folder (${isWin ? 'Windows cmd' : 'sh'}). Each call is a fresh shell. Output and exit code are returned.`,
    parameters: object({ command: s('The command line'), timeout_seconds: n('Default 600, at most 3600') }, ['command']), run: runCommand,
  },
  {
    name: 'read_file', description: 'Read a text file. Paths are relative to the project folder, or absolute.',
    parameters: object({ path: s('File path'), from_line: n('First line, from 1'), lines: n('How many lines') }, ['path']),
    run: ({ path: p, from_line: from, lines }) => {
      const all = fs.readFileSync(resolve(p), 'utf8').split('\n')
      const start = Math.max(0, (Number(from) || 1) - 1)
      return all.slice(start, start + (Number(lines) || all.length)).join('\n')
    },
  },
  {
    name: 'write_file', description: 'Create or replace a text file.',
    parameters: object({ path: s('File path'), content: s('The whole file') }, ['path', 'content']),
    run: ({ path: p, content }) => {
      fs.mkdirSync(path.dirname(resolve(p)), { recursive: true })
      fs.writeFileSync(resolve(p), String(content ?? ''))
      return `wrote ${p}`
    },
  },
  {
    name: 'edit_file', description: 'Replace one exact piece of text in a file.',
    parameters: object({ path: s('File path'), old_text: s('Text now in the file; it must occur exactly once'), new_text: s('Replacement') }, ['path', 'old_text', 'new_text']),
    run: ({ path: p, old_text: from, new_text: to }) => {
      const text = fs.readFileSync(resolve(p), 'utf8')
      const count = from ? text.split(from).length - 1 : 0
      if (count !== 1) return `not changed: old_text occurs ${count} times; it must occur exactly once`
      fs.writeFileSync(resolve(p), text.replace(from, () => String(to ?? '')))
      return `edited ${p}`
    },
  },
  {
    name: 'list_dir', description: 'List a folder.',
    parameters: object({ path: s('Folder, default the project folder') }, []),
    run: ({ path: p }) => fs.readdirSync(resolve(p || '.'), { withFileTypes: true }).map(e => (e.isDirectory() ? `${e.name}/` : e.name)).join('\n'),
  },
]

/** Names and one-line descriptions of the skills this install carries, so the model can open the ones it needs. */
function skillIndex() {
  const out = []
  for (const root of [path.join(WORKSPACE, '.claude', 'skills'), path.join(WORKSPACE, 'skills'), path.join(APP, 'skills')]) {
    let names = []
    try { names = fs.readdirSync(root) } catch { continue }
    for (const name of names) {
      const file = path.join(root, name, 'SKILL.md')
      if (!fs.existsSync(file) || out.some(o => o.name === name)) continue
      const about = fs.readFileSync(file, 'utf8').match(/^description:\s*(.+)$/m)?.[1]?.slice(0, 220) ?? ''
      out.push({ name, line: `- ${name}: ${about}\n  (${file})` })
    }
  }
  return out.map(o => o.line).join('\n')
}

function systemPrompt() {
  const rules = fs.readFileSync(path.join(runDir, 'rules.txt'), 'utf8')
  const guides = ['AGENTS.md', 'CLAUDE.md'].map(f => path.join(WORKSPACE, f)).filter(f => fs.existsSync(f))
    .map(f => `=== ${path.basename(f)} ===\n${fs.readFileSync(f, 'utf8').slice(0, 30_000)}`).join('\n\n')
  const skills = skillIndex()
  return `You are a production agent working in the project folder ${WORKSPACE}. Use the tools to do the work yourself; end your turn with a short message only when the task is done or you need the owner's answer.
${rules}
${guides ? `\n${guides}\n` : ''}${skills ? `\nSkills available (read a skill's SKILL.md before using it):\n${skills}\n` : ''}`
}

const prompt = fs.readFileSync(0, 'utf8')
const historyFile = path.join(runDir, 'history.json')
let history = []
try { history = JSON.parse(fs.readFileSync(historyFile, 'utf8')) } catch {}
const chat = conversation(conn, info.model, { system: systemPrompt(), tools: TOOLS.map(({ run, ...t }) => t), history })
const save = () => fs.writeFileSync(historyFile, JSON.stringify(chat.history))

// A turn stopped half way leaves tool calls without results, which every provider rejects: drop them.
const open = h => {
  const last = h.at(-1)
  if (!last) return false
  if (conn.protocol === 'anthropic') return last.role === 'assistant' && last.content.some(b => b.type === 'tool_use')
  if (conn.protocol === 'responses') return ['function_call', 'reasoning'].includes(last.type)
  return (last.role === 'assistant' && last.tool_calls?.length) || last.role === 'tool'
}
if (open(chat.history)) {
  while (chat.history.length && chat.history.at(-1).role !== 'user') chat.history.pop()
  chat.history.pop()
}

chat.user(prompt)
save()

try {
  let trimmed = false
  for (let step = 0; step < 300; step++) {
    let reply
    try {
      reply = await chat.step()
    } catch (err) {
      if (!trimmed && /context|too long|maximum.*tokens|prompt is too large/i.test(err.message)) { trimmed = true; chat.trim(); continue }
      throw err
    }
    trimmed = false
    usage.input_tokens += reply.usage.input
    usage.output_tokens += reply.usage.output
    log({ type: 'assistant', message: { content: [
      ...(reply.text ? [{ type: 'text', text: reply.text }] : []),
      ...reply.calls.map(c => ({ type: 'tool_use', name: c.name, input: c.args })),
    ] } })
    if (!reply.calls.length) {
      save()
      finish(reply.text || '(the model ended its turn without a message)')
    }
    const results = []
    for (const call of reply.calls) {
      let output
      const tool = TOOLS.find(t => t.name === call.name)
      try {
        output = !tool ? `unknown tool ${call.name}` : call.args._invalid !== undefined ? 'the arguments were not valid JSON; try again' : await tool.run(call.args)
      } catch (err) {
        output = `error: ${err.message}`
      }
      results.push({ id: call.id, output: clip(String(output)) || '(no output)' })
      log({ type: 'user', message: { content: [{ type: 'tool_result', content: results.at(-1).output.slice(0, 4000) }] } })
    }
    chat.results(results)
    save()
  }
  finish('Stopped after 300 steps. Reply to continue.')
} catch (err) {
  save()
  finish(err.message, true)
}
