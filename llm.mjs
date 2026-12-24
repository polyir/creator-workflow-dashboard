// Talks to language model APIs in the three shapes in use (OpenAI chat completions, OpenAI responses,
// Anthropic messages), with tools, and runs one-shot questions on whichever engine a model belongs to.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawn } from 'node:child_process'
import { setTimeout as pause } from 'node:timers/promises'
import { availableModels, claudeCommand, claudeEnv, cliCommand, llmConnection } from './connections.mjs'
import { childEnv } from './platform.mjs'

async function post(url, headers, body, { timeout = 600_000, tries = 5 } = {}) {
  for (let attempt = 1; ; attempt++) {
    let res, text
    try {
      res = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body), redirect: 'error', signal: AbortSignal.timeout(timeout) })
      text = await res.text()
    } catch (err) {
      if (attempt >= tries) throw new Error(`could not reach ${new URL(url).host}: ${err.cause?.message ?? err.message}`)
      await pause(2000 * attempt)
      continue
    }
    if (res.ok) return JSON.parse(text)
    if ((res.status === 429 || res.status >= 500) && attempt < tries) {
      await pause(Math.min(60_000, Number(res.headers.get('retry-after')) * 1000 || 3000 * 2 ** (attempt - 1)))
      continue
    }
    throw Object.assign(new Error(`HTTP ${res.status}${res.status === 429 ? ' (rate limit or quota)' : ''}: ${text.slice(0, 500)}`), { status: res.status })
  }
}

const parseArgs = s => { try { return typeof s === 'string' ? JSON.parse(s || '{}') : s ?? {} } catch { return { _invalid: String(s).slice(0, 500) } } }

/**
 * A conversation in the provider's own shape. `history` is plain JSON, so it can be saved and resumed.
 * step() → { text, calls: [{ id, name, args }], usage: { input, output } }
 */
export function conversation(conn, model, { system = '', tools = [], history = [], maxTokens } = {}) {
  const auth = conn.key ? { authorization: `Bearer ${conn.key}` } : {}
  if (conn.protocol === 'anthropic') {
    return {
      history,
      user: text => history.push({ role: 'user', content: [{ type: 'text', text }] }),
      async step() {
        const res = await post(`${conn.base}/messages`, {
          'anthropic-version': '2023-06-01', ...(conn.key ? { 'x-api-key': conn.key } : {}), ...(conn.base.includes('api.anthropic.com') ? {} : auth),
        }, {
          model, max_tokens: maxTokens ?? 16_000, messages: history, ...(system ? { system } : {}),
          ...(tools.length ? { tools: tools.map(t => ({ name: t.name, description: t.description, input_schema: t.parameters })) } : {}),
        })
        history.push({ role: 'assistant', content: res.content })
        return {
          text: res.content.filter(b => b.type === 'text').map(b => b.text).join(''),
          calls: res.content.filter(b => b.type === 'tool_use').map(b => ({ id: b.id, name: b.name, args: b.input ?? {} })),
          usage: { input: res.usage?.input_tokens ?? 0, output: res.usage?.output_tokens ?? 0 },
        }
      },
      results: list => history.push({ role: 'user', content: list.map(r => ({ type: 'tool_result', tool_use_id: r.id, content: r.output })) }),
      trim: () => history.forEach(m => Array.isArray(m.content) && m.content.forEach(b => { if (b.type === 'tool_result' && b.content.length > 500) b.content = '[older output removed]' })),
    }
  }
  if (conn.protocol === 'responses') {
    return {
      history,
      user: text => history.push({ role: 'user', content: text }),
      async step() {
        const res = await post(`${conn.base}/responses`, auth, {
          model, input: history, store: false, include: ['reasoning.encrypted_content'],
          ...(system ? { instructions: system } : {}), ...(maxTokens ? { max_output_tokens: maxTokens } : {}),
          ...(tools.length ? { tools: tools.map(t => ({ type: 'function', strict: false, ...t })) } : {}),
        })
        history.push(...res.output)
        return {
          text: res.output.filter(i => i.type === 'message').flatMap(i => i.content ?? []).map(c => c.text ?? '').join(''),
          calls: res.output.filter(i => i.type === 'function_call').map(i => ({ id: i.call_id, name: i.name, args: parseArgs(i.arguments) })),
          usage: { input: res.usage?.input_tokens ?? 0, output: res.usage?.output_tokens ?? 0 },
        }
      },
      results: list => history.push(...list.map(r => ({ type: 'function_call_output', call_id: r.id, output: r.output }))),
      trim: () => history.forEach(i => { if (i.type === 'function_call_output' && i.output.length > 500) i.output = '[older output removed]' }),
    }
  }
  return {
    history,
    user: text => history.push({ role: 'user', content: text }),
    async step() {
      const res = await post(`${conn.base}/chat/completions`, auth, {
        model, messages: [...(system ? [{ role: 'system', content: system }] : []), ...history],
        ...(maxTokens ? { max_tokens: maxTokens } : {}),
        ...(tools.length ? { tools: tools.map(t => ({ type: 'function', function: t })) } : {}),
      })
      const message = res.choices?.[0]?.message
      if (!message) throw new Error(`no answer from the model: ${JSON.stringify(res).slice(0, 300)}`)
      // Some services send ids only now and then; a tool result needs one.
      const calls = (message.tool_calls ?? []).map((c, i) => Object.assign(c, { id: c.id || `call_${history.length}_${i}`, type: 'function' }))
      history.push(Object.fromEntries(Object.entries(message).filter(([, v]) => v !== null)))
      return {
        text: typeof message.content === 'string' ? message.content : (message.content ?? []).map(c => c.text ?? '').join(''),
        calls: calls.map(c => ({ id: c.id, name: c.function.name, args: parseArgs(c.function.arguments) })),
        usage: { input: res.usage?.prompt_tokens ?? 0, output: res.usage?.completion_tokens ?? 0 },
      }
    },
    results: list => history.push(...list.map(r => ({ role: 'tool', tool_call_id: r.id, content: r.output }))),
    trim: () => history.forEach(m => { if (m.role === 'tool' && m.content.length > 500) m.content = '[older output removed]' }),
  }
}

/** Runs a command line program with the prompt on stdin, in an empty folder. */
function ask(cmd, args, input, env, timeout = 600_000) {
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'studio-ask-'))
  return new Promise((ok, fail) => {
    const child = spawn(cmd.file, [...cmd.args, ...args], { cwd, env, stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true })
    let out = '', err = ''
    const timer = setTimeout(() => child.kill('SIGKILL'), timeout)
    child.stdout.on('data', d => { out += d })
    child.stderr.on('data', d => { err += d })
    child.on('error', fail)
    child.on('close', code => {
      clearTimeout(timer)
      fs.rmSync(cwd, { recursive: true, force: true })
      code === 0 ? ok(out) : fail(new Error((err || out).trim().slice(-400) || `exit ${code}`))
    })
    child.stdin.on('error', () => {})
    child.stdin.end(input)
  })
}

/** One question, no tools: used for chat, sorting sources and reading a new source. */
export async function complete(modelId, { system = '', prompt, maxTokens } = {}) {
  const info = availableModels().find(m => m.id === modelId)
  // A connection being tested may not be in the list yet.
  const [provider, ...rest] = String(modelId ?? '').split(':')
  if (!info && llmConnection(provider) && rest.length) return viaApi(provider, rest.join(':'), { system, prompt, maxTokens })
  if (!info) throw new Error('No connected model. Open Connections and connect one.')
  const both = system ? `${system}\n\n---\n\n${prompt}` : prompt
  if (info.engine === 'claude') {
    const out = await ask(claudeCommand(), ['-p', '--model', info.model, '--output-format', 'json', '--tools', '', '--strict-mcp-config', '--setting-sources', '', '--no-session-persistence'], both, claudeEnv())
    const r = JSON.parse(out)
    if (r.is_error) throw new Error(String(r.result ?? 'no answer'))
    return String(r.result ?? '')
  }
  if (info.engine === 'codex') {
    const last = path.join(os.tmpdir(), `studio-codex-${process.pid}-${Date.now()}.txt`)
    try {
      await ask(cliCommand('codex'), ['exec', '--sandbox', 'read-only', '--skip-git-repo-check', '--ephemeral', '-o', last, ...(info.model ? ['-m', info.model] : []), '-'], both, childEnv())
      return fs.readFileSync(last, 'utf8')
    } finally { fs.rmSync(last, { force: true }) }
  }
  if (info.engine !== 'api') throw new Error('This model cannot answer directly; choose another one for this job.')
  return viaApi(info.provider, info.model, { system, prompt, maxTokens })
}

async function viaApi(provider, model, { system, prompt, maxTokens }) {
  const chat = conversation(llmConnection(provider), model, { system, maxTokens })
  chat.user(prompt)
  return (await chat.step()).text
}

/** The first JSON object in an answer. */
export function jsonFrom(text) {
  const start = text.indexOf('{'), end = text.lastIndexOf('}')
  if (start < 0 || end <= start) throw new Error('The model did not answer with JSON.')
  return JSON.parse(text.slice(start, end + 1))
}
