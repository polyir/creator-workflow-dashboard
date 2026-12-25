// Connections end to end against a stand-in provider on this computer: nothing leaves the machine.
import assert from 'node:assert/strict'
import { execFile, spawn } from 'node:child_process'
import fs from 'node:fs'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'
import { after, before, test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'
import { assemble, captionLines, ffmpeg } from '../assemble.mjs'
import { unwrapShim } from '../platform.mjs'

const APP = path.join(path.dirname(fileURLToPath(import.meta.url)), '..')
const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'studio-conn-'))
const workspace = path.join(temp, 'workspace')
const env = {
  ...process.env, STUDIO_WORKSPACE: workspace, STUDIO_DATA: path.join(temp, 'data'),
  STUDIO_RUNS: path.join(temp, 'runs'), STUDIO_MODELS: path.join(temp, 'models.json'),
  // A stand-in Codex: signed in, and «draws» a file into the folder it is given.
  STUDIO_CODEX: path.join(temp, 'codex.mjs'), STUDIO_POLL_MS: '20',
  ELEVENLABS_API_KEY: '', FAL_KEY: '', OPENAI_API_KEY: '', GEMINI_API_KEY: '', HEDRA_API_KEY: '',
}
fs.writeFileSync(env.STUDIO_CODEX, `import fs from 'node:fs'
import path from 'node:path'
const args = process.argv.slice(2)
if (args.includes('status')) console.log('Logged in using ChatGPT')
else fs.writeFileSync(path.join(args[args.indexOf('-C') + 1], 'image.png'), 'drawn-by-codex')
`)
const requests = []
let provider, providerUrl, server, base

/** Two tool calls (write a file, run a command), then a final answer, in each API's own shape. */
function reply(url, body) {
  if (url.split('?')[0].endsWith('/models')) return { data: [{ id: 'mock-1' }] }
  const messages = body.messages ?? body.input
  const text = JSON.stringify(messages)
  const step = (text.match(/write_file/g) ? 1 : 0) + (text.match(/run_command/g) ? 1 : 0)
  const wants = body.tools?.length
    ? [['write_file', { path: 'made-by-agent.txt', content: 'hello' }], ['run_command', { command: 'node -e "console.log(6*7)"' }]][step]
    : null
  if (url.endsWith('/chat/completions')) {
    return { choices: [{ message: wants ? { role: 'assistant', content: null, tool_calls: [{ id: `c${step}`, type: 'function', function: { name: wants[0], arguments: JSON.stringify(wants[1]) } }] } : { role: 'assistant', content: 'finished' } }], usage: { prompt_tokens: 10, completion_tokens: 5 } }
  }
  if (url.endsWith('/responses')) {
    return { output: wants ? [{ type: 'function_call', call_id: `c${step}`, name: wants[0], arguments: JSON.stringify(wants[1]) }] : [{ type: 'message', role: 'assistant', content: [{ type: 'output_text', text: 'finished' }] }], usage: { input_tokens: 10, output_tokens: 5 } }
  }
  return { content: wants ? [{ type: 'tool_use', id: `c${step}`, name: wants[0], input: wants[1] }] : [{ type: 'text', text: 'finished' }], usage: { input_tokens: 10, output_tokens: 5 } }
}

const api = async (pathname, body, method = body ? 'POST' : 'GET') => {
  const res = await fetch(base + pathname, { method, headers: { 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined })
  return { status: res.status, body: await res.json() }
}
const until = async (check, ms = 30_000) => {
  for (const end = Date.now() + ms; Date.now() < end; await new Promise(r => setTimeout(r, 200))) {
    const value = await check()
    if (value) return value
  }
  throw new Error('timed out')
}

before(async () => {
  provider = http.createServer((req, res) => {
    let raw = ''
    req.on('data', c => { raw += c })
    req.on('end', () => {
      requests.push({ url: req.url, headers: req.headers, body: raw })
      if (req.url.startsWith('/eleven/')) {
        const paid = req.url.startsWith('/eleven/flows/video') && raw.includes('not on this plan')
        res.writeHead(paid ? 402 : 200, { 'content-type': 'application/json' })
        if (req.url === '/eleven/file') return res.end('made-by-elevenlabs')
        if (/flows\/(image|video)\/g1$/.test(req.url)) return res.end(JSON.stringify({ id: 'g1', status: 'completed', content_url: `${providerUrl}/eleven/file` }))
        return res.end(JSON.stringify(req.method === 'POST' ? { id: 'g1', status: 'pending' } : { generations: [] }))
      }
      if (req.url === '/tts') return res.end(Buffer.from('audio-bytes'))
      res.writeHead(200, { 'content-type': 'application/json' })
      res.end(JSON.stringify(reply(req.url, raw ? JSON.parse(raw) : {})))
    })
  })
  await new Promise(ok => provider.listen(0, '127.0.0.1', ok))
  providerUrl = `http://127.0.0.1:${provider.address().port}`
  env.STUDIO_ELEVENLABS_URL = `${providerUrl}/eleven`
  const port = 5300 + Math.floor(Math.random() * 500)
  server = spawn(process.execPath, ['server.mjs'], { cwd: APP, env: { ...env, PORT: String(port) }, stdio: ['ignore', 'pipe', 'inherit'] })
  await new Promise((ok, fail) => { server.stdout.once('data', ok); server.once('exit', code => fail(new Error(`server exited with ${code}`))) })
  base = `http://localhost:${port}`
})
after(() => { server?.kill(); provider?.close(); fs.rmSync(temp, { recursive: true, force: true }) })

const connect = async (protocol, label = protocol) => {
  const out = await api('/api/connections/new', { type: 'llm', fields: { label, protocol, base: `${providerUrl}/v1`, key: 'secret-key-123', models: 'mock-1' } })
  assert.equal(out.status, 200, out.body.error)
  return out.body.id
}

for (const protocol of ['chat', 'responses', 'anthropic']) {
  test(`a ${protocol} service can be connected and runs a production with the built-in agent`, async () => {
    const id = await connect(protocol)
    const tested = await api(`/api/connections/${id}/test`, {})
    assert.equal(tested.body.ok, true, tested.body.message)
    assert.ok(!JSON.stringify(tested.body).includes('secret-key-123'), 'the key never comes back')

    const models = await api('/api/models')
    assert.ok(models.body.models.some(m => m.id === `${id}:mock-1`))

    fs.rmSync(path.join(workspace, 'made-by-agent.txt'), { force: true })
    const started = await api('/api/action', { kind: 'weekly', model: `${id}:mock-1` })
    assert.equal(started.status, 200, started.body.error)
    const run = await until(async () => {
      const r = (await api(`/api/runs/${started.body.run.id}`)).body
      return r.state === 'running' ? null : r
    })
    assert.equal(run.state, 'waiting', run.lastText)
    assert.equal(run.lastText, 'finished')
    assert.equal(fs.readFileSync(path.join(workspace, 'made-by-agent.txt'), 'utf8'), 'hello')
    assert.ok(requests.some(r => r.body.includes('42')), 'the command output went back to the model')
    assert.ok(run.usage.tokens > 0)

    // A reply continues the same conversation.
    assert.equal((await api(`/api/runs/${run.id}/reply`, { text: 'once more' })).status, 200)
    await until(async () => (await api(`/api/runs/${run.id}`)).body.state !== 'running')
    assert.ok(requests.at(-1).body.includes('once more') && requests.at(-1).body.includes('made-by-agent'))
  })
}

test('the advisor chat is answered by the connected model', async () => {
  const id = await connect('chat', 'chat2')
  const sent = await api('/api/chat', { messages: [{ role: 'user', text: 'hi' }], model: `${id}:mock-1` })
  const answer = await until(async () => { const r = await api(`/api/result?id=${sent.body.id}`); return r.status === 200 ? r.body : null })
  assert.deepEqual([answer.ok, answer.text], [true, 'finished'])
})

test('a custom voice API does the voice job', async () => {
  const added = await api('/api/connections/new', { type: 'media', fields: { label: 'My voice', cap: 'voice', url: `${providerUrl}/tts`, key: 'voice-key', headers: '{"x-key":"{key}"}', body: '{"say":"{text}"}' } })
  assert.equal(added.status, 200, added.body.error)
  assert.equal(added.body.capabilities.find(c => c.id === 'voice').active.name, 'My voice')
  const out = path.join(temp, 'voice.mp3')
  await promisify(execFile)(process.execPath, [path.join(APP, 'bin', 'media.mjs'), 'voice', '--text', 'say "hi"', '--out', out], { cwd: workspace, env })
  assert.equal(fs.readFileSync(out, 'utf8'), 'audio-bytes')
  const sent = requests.findLast(r => r.url === '/tts')
  assert.deepEqual([sent.headers['x-key'], JSON.parse(sent.body).say], ['voice-key', 'say "hi"'])
})

test('publishing is only a request until the owner approves it', async () => {
  await api('/api/connections/telegram', { fields: { key: '1:test', chatId: '@example' } })
  fs.writeFileSync(path.join(workspace, 'clip.mp4'), 'x')
  const values = path.join(temp, 'values.json')
  fs.writeFileSync(values, JSON.stringify({ file: 'clip.mp4', caption: 'hello' }))
  await promisify(execFile)(process.execPath, [path.join(APP, 'bin', 'publish.mjs'), 'run-1', 'telegram.video', '--input', values], { env })
  const waiting = (await api('/api/gate')).body.filter(r => r.server === 'connections')
  assert.equal(waiting.length, 1)
  assert.equal((await api(`/api/gate/${waiting[0].hash}/reject`, {})).status, 200)
  assert.equal((await api('/api/gate')).body.filter(r => r.server === 'connections').length, 0)
  assert.ok(!fs.readdirSync(path.join(temp, 'data', 'publish', 'requests')).length)
})

test('keys are not sent over plain http to other hosts, nor reused after the address changes', async () => {
  const bad = await api('/api/connections/new', { type: 'llm', fields: { label: 'x', protocol: 'chat', base: 'http://example.com/v1', key: 'k', models: 'm' } })
  assert.equal(bad.status, 400)
  const id = await connect('chat', 'moving')
  await api(`/api/connections/${id}`, { fields: { label: 'moving', protocol: 'chat', base: 'https://other.example/v1', key: '', models: 'mock-1' } })
  const view = (await api('/api/connections')).body.connections.find(c => c.id === id)
  assert.equal(view.fields.find(f => f.name === 'key').isSaved, false)
})

test('a Windows npm shim is run through its script, not through cmd', () => {
  const file = path.join(temp, 'codex.cmd')
  fs.writeFileSync(file, '@ECHO off\r\nIF EXIST "%dp0%\\node.exe" (\r\n  SET "_prog=%dp0%\\node.exe"\r\n)\r\n"%_prog%"  "%dp0%\\node_modules\\@openai\\codex\\bin\\codex.js" %*\r\n')
  const cmd = unwrapShim(file)
  assert.equal(cmd.file, process.execPath)
  assert.equal(cmd.args[0], path.join(temp, 'node_modules', '@openai', 'codex', 'bin', 'codex.js'))
})

test('warnings on a finished turn are not read as a usage limit, a failed turn is', async () => {
  const turn = async (id, events, stderr) => {
    const dir = path.join(env.STUDIO_RUNS, id)
    fs.mkdirSync(dir, { recursive: true })
    fs.writeFileSync(path.join(dir, 'run.json'), JSON.stringify({ id, state: 'running', engine: 'codex', model: 'codex:default', startedAt: new Date().toISOString(), title: id, kind: 'test', closed: true }))
    fs.writeFileSync(path.join(dir, 'out.jsonl'), events.map(e => JSON.stringify(e)).join('\n'))
    fs.writeFileSync(path.join(dir, 'err.log'), stderr)
    fs.writeFileSync(path.join(dir, 'exit'), events.some(e => e.type === 'turn.failed') ? '1' : '0')
    return (await api(`/api/runs/${id}`)).body.state
  }
  const warning = '2026-12-24T14:21:56.794297Z ERROR worker quit, HTTP 429 from an optional tool'
  assert.equal(await turn('finished', [{ type: 'turn.completed', usage: {} }], warning), 'waiting')
  assert.equal(await turn('refused', [{ type: 'turn.failed', error: { message: 'You hit your usage limit' } }], ''), 'limited')
})

const mediaCli = (...args) => promisify(execFile)(process.execPath, [path.join(APP, 'bin', 'media.mjs'), ...args], { cwd: workspace, env })

test('a signed-in Codex makes the pictures without any API key', async () => {
  const setup = (await api('/api/setup')).body
  assert.equal(setup.codex.loggedIn, true)
  const out = path.join(temp, 'codex.png')
  await mediaCli('image', '--prompt', 'a plant', '--out', out)
  assert.equal(fs.readFileSync(out, 'utf8'), 'drawn-by-codex')
})

test('ElevenLabs makes images and video, and says so when the plan does not allow it', async () => {
  await api('/api/connections/elevenlabs', { fields: { key: 'xi-key' } })
  await api('/api/connections/routes/image', { provider: 'elevenlabs' })
  const image = path.join(temp, 'eleven.png')
  await mediaCli('image', '--prompt', 'a plant', '--out', image)
  assert.equal(fs.readFileSync(image, 'utf8'), 'made-by-elevenlabs')
  await api('/api/connections/routes/video', { provider: 'elevenlabs' })
  await mediaCli('video', '--prompt', 'it grows', '--image', image, '--seconds', '5', '--out', path.join(temp, 'clip.mp4'))
  const sent = JSON.parse(requests.findLast(r => r.url === '/eleven/flows/video').body)
  assert.deepEqual([sent.duration_secs, sent.aspect_ratio, sent.start_frame.mime_type], [6, '9:16', 'image/png'])
  await assert.rejects(mediaCli('video', '--prompt', 'not on this plan'), /Pro plan or above/)
})

test('captions are split in step with the scene', () => {
  const lines = captionLines('one two three four five six seven eight', 1, 4)
  assert.deepEqual([lines.length, lines[0].start, lines.at(-1).end], [2, 1, 5])
})

test('a storyboard becomes a video', { skip: ffmpeg() ? false : 'FFmpeg is not installed' }, async () => {
  const run = (...args) => promisify(execFile)(ffmpeg(), ['-v', 'error', '-y', ...args])
  const file = name => path.join(temp, name)
  await run('-f', 'lavfi', '-i', 'testsrc2=s=320x480', '-frames:v', '1', file('a.png'))
  await run('-f', 'lavfi', '-i', 'sine=duration=1', file('a.wav'))
  const made = await assemble({ size: '360x640', music: 'a.wav', scenes: [{ image: 'a.png', audio: 'a.wav', caption: 'سلام' }, { image: 'a.png', seconds: 1 }] }, file('film.mp4'), { base: temp })
  assert.ok(made.seconds > 2 && made.seconds < 2.6, String(made.seconds))
  assert.ok(fs.statSync(made.file).size > 5000)
})
