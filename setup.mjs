// The "Start here" steps on the Connections page: what is ready, installing Codex and FFmpeg into the app
// folder (no administrator needed), and a tiny sample video that proves picture, voice and assembly work.
import fs from 'node:fs'
import path from 'node:path'
import { spawn } from 'node:child_process'
import { assemble, ffmpeg } from './assemble.mjs'
import { getUiLang } from './config.mjs'
import { availableModels, cliStatus, forgetCli, learnPlan, route, saved, secretOf } from './connections.mjs'
import { ROOT } from './lib.mjs'
import { media } from './media.mjs'
import { TOOLS, childEnv, which } from './platform.mjs'

const say = (fa, en) => (getUiLang() === 'en' ? en : fa)

const PACKAGES = { codex: ['@openai/codex'], ffmpeg: ['ffmpeg-static'] }
const installs = {} // tool → { state: 'running' | 'done' | 'failed', log }
let sample = null // { state, step, file, error }

/** npm's own script, run with this Node: a .cmd shim or a short PATH cannot get in the way. */
function npmScript() {
  const near = path.dirname(process.execPath)
  const found = which('npm')
  return [
    path.join(near, 'node_modules', 'npm', 'bin', 'npm-cli.js'),
    path.join(near, '..', 'lib', 'node_modules', 'npm', 'bin', 'npm-cli.js'),
    found && fs.realpathSync(found),
  ].find(p => p && p.endsWith('.js') && fs.existsSync(p))
}

export function install(tool) {
  const packages = Object.hasOwn(PACKAGES, tool) ? PACKAGES[tool] : null
  if (!packages) throw new Error('Unknown tool.')
  if (Object.values(installs).some(i => i.state === 'running')) throw new Error(say('یک نصب در حال انجام است؛ صبر کن تمام شود.', 'Another install is running; wait for it to finish.'))
  const npm = npmScript()
  if (!npm) throw new Error(say('npm پیدا نشد؛ Node.js را از nodejs.org دوباره نصب کن.', 'npm was not found; reinstall Node.js from nodejs.org.'))
  fs.mkdirSync(TOOLS, { recursive: true })
  const job = installs[tool] = { state: 'running', log: '' }
  const child = spawn(process.execPath, [npm, 'install', '--prefix', TOOLS, '--no-audit', '--no-fund', ...packages], { env: childEnv(), windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] })
  for (const stream of [child.stdout, child.stderr]) stream.on('data', d => { job.log = (job.log + d).slice(-1500) })
  child.on('error', err => Object.assign(job, { state: 'failed', log: err.message }))
  child.on('close', code => { if (job.state === 'running') job.state = code === 0 ? 'done' : 'failed'; forgetCli() })
}

const ready = () => {
  const codex = cliStatus('codex')
  return {
    codex: { installed: codex.installed, loggedIn: codex.loggedIn },
    model: availableModels().length > 0,
    elevenlabs: !!secretOf('elevenlabs'),
    flows: saved('elevenlabs')?.flows ?? null,
    voice: route('voice'), image: route('image'), video: route('video'), music: route('music'), transcribe: route('transcribe'),
    tools: !!ffmpeg(),
  }
}

export function setupStatus() {
  learnPlan()
  const s = ready()
  const can = (label, ok, how) => ({ label, ok: !!ok, how: ok ? '' : how })
  const connect = say('از مرحله‌های بالا', 'Use the steps above')
  return {
    codex: s.codex, model: s.model, elevenlabs: s.elevenlabs, tools: s.tools, pictures: !!s.image,
    installs, sample,
    can: [
      can(say('ایده، اسکریپت، گفتگو و اجرای تولید', 'Ideas, scripts, chat and production runs'), s.model, connect),
      can(say('صدای گوینده', 'Narration'), s.voice, connect),
      can(say('تصویر', 'Pictures'), s.image, connect),
      can(say('ویدیو از تصویر متحرک، صدا و زیرنویس', 'Video from moving pictures, voice and captions'), s.image && s.voice && s.tools, connect),
      can(say('موسیقی و افکت صوتی', 'Music and sound effects'), s.music, connect),
      can(say('تبدیل گفتار به متن (زیرنویس فوتیج ضبط‌شده)', 'Transcription (captions for recorded footage)'), s.transcribe, connect),
      can(say('کلیپ ویدیویی ساختهٔ هوش مصنوعی و گویندهٔ متحرک', 'AI video clips and talking heads'), s.video,
        say('اختیاری: پلن Pro در ElevenLabs، یا اتصال fal یا Hedra', 'Optional: an ElevenLabs Pro plan, or connect fal or Hedra')),
    ],
    canSample: !!(s.image && s.voice && s.tools),
  }
}

const SAMPLE = {
  fa: ['این اولین ویدیوی نمونهٔ توست.', 'تصویر، صدا و زیرنویس خودکار کنار هم گذاشته شدند.'],
  en: ['This is your first sample video.', 'Picture, voice and captions were put together for you.'],
}
const PICTURES = [
  'A warm, cinematic photo of a desk by a window at sunrise, a small green plant and an open notebook, no text',
  'A cinematic photo of the same desk in the evening, a lamp glowing, the plant and the notebook, no text',
]

/** Starts the sample in the background; setupStatus() reports how far it is. */
export function makeSample() {
  if (sample?.state === 'running') return
  const folder = path.join(ROOT, 'media', `sample-${new Date().toISOString().replace(/\D/g, '').slice(0, 14)}`)
  const lines = SAMPLE[getUiLang() === 'en' ? 'en' : 'fa']
  const job = sample = { state: 'running', step: '', file: '', error: '' }
  ;(async () => {
    const scenes = []
    for (const [i, caption] of lines.entries()) {
      job.step = say(`تصویر ${i + 1} از ۲ (چند دقیقه طول می‌کشد)`, `Picture ${i + 1} of 2 (takes a few minutes)`)
      const image = (await media('image', { prompt: PICTURES[i], aspect: '9:16', out: path.join(folder, `${i + 1}.png`) })).file
      job.step = say(`صدای جملهٔ ${i + 1}`, `Voice for line ${i + 1}`)
      const audio = (await media('voice', { text: caption, out: path.join(folder, `${i + 1}.mp3`) })).file
      scenes.push({ image, audio, caption })
    }
    job.step = say('سرهم‌کردن ویدیو', 'Putting the video together')
    const made = await assemble({ scenes }, path.join(folder, 'sample.mp4'), { base: folder })
    Object.assign(job, { state: 'done', step: '', file: path.relative(ROOT, made.file).split(path.sep).join('/') })
  })().catch(err => Object.assign(job, { state: 'failed', error: String(err.message ?? err).slice(0, 500) }))
}
