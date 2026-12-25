// The few things that differ between macOS, Windows and Linux: finding command line tools, stopping a
// process tree, opening and trashing files, the file chooser and the environment child processes get.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { execFile, execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

export const isWin = process.platform === 'win32'
export const isMac = process.platform === 'darwin'
export const HOME = os.homedir()
/** Tools installed by the dashboard's own setup (Codex, FFmpeg): inside the app folder, no administrator needed. */
export const TOOLS = path.resolve(process.env.STUDIO_TOOLS ?? path.join(path.dirname(fileURLToPath(import.meta.url)), '.tools'))

const extraDirs = () => isWin
  ? [path.join(HOME, '.local', 'bin'), path.join(process.env.APPDATA ?? path.join(HOME, 'AppData', 'Roaming'), 'npm')]
  : [path.join(HOME, '.local', 'bin'), '/opt/homebrew/opt/ffmpeg-full/bin', '/opt/homebrew/bin', '/opt/homebrew/sbin', '/usr/local/bin']

/** PATH with the usual install folders added: a background service often starts with a very short one. */
export const searchPath = () => [...new Set([...extraDirs(), ...(process.env.PATH ?? process.env.Path ?? '').split(path.delimiter), path.join(TOOLS, 'node_modules', '.bin'), path.dirname(process.execPath)])].filter(Boolean).join(path.delimiter)

export function which(name, { dirs = searchPath().split(path.delimiter), win = isWin } = {}) {
  for (const dir of dirs) {
    for (const ext of win ? ['.exe', '.cmd', '.bat'] : ['']) {
      const p = path.join(dir, name + ext)
      if (fs.existsSync(p)) return p
    }
  }
  return null
}

/**
 * npm installs a Windows command as a .cmd file, which cannot take multi-line arguments. Its target
 * (a script or an .exe next to it) is run directly instead.
 */
export function unwrapShim(file) {
  if (!/\.(cmd|bat)$/i.test(file)) return { file, args: [] }
  const hits = [...fs.readFileSync(file, 'utf8').matchAll(/"%~?dp0%?\\?([^"%]+\.(?:exe|c?js|mjs))"/gi)].map(m => m[1])
  const rel = hits.filter(h => !/(^|\\)node\.exe$/i.test(h)).pop()
  if (!rel) return { file, args: [] }
  const target = path.join(path.dirname(file), ...rel.split('\\'))
  return /\.exe$/i.test(target) ? { file: target, args: [] } : { file: process.execPath, args: [target] }
}

/** { file, args } that runs `name`, or null when it is not installed. */
export function command(name) {
  const found = which(name)
  return found ? unwrapShim(found) : null
}

const exe = name => (isWin ? `${name}.exe` : name)
const bundled = name => path.join(TOOLS, 'node_modules', `${name}-static`, exe(name))

/** Every copy of `ffmpeg` on this computer, the person's own first. */
export const mediaTools = name => {
  const chosen = process.env[`STUDIO_${name.toUpperCase()}`] // one exact copy, when the person names it
  return [...new Set(chosen ? [chosen] : [...searchPath().split(path.delimiter).map(dir => path.join(dir, exe(name))), bundled(name)])].filter(p => fs.existsSync(p))
}

/** A child environment: everything the person has, minus the variables of a surrounding Claude session. */
export function childEnv(extra = {}) {
  const nested = !!process.env.CLAUDECODE
  const env = Object.fromEntries(Object.entries(process.env).filter(([k]) =>
    !/^(CLAUDECODE|CLAUDE_CODE_|CLAUDE_AGENT_)/.test(k) && !(nested && /^ANTHROPIC_/.test(k)) && k !== 'Path'))
  return { ...env, PATH: searchPath(), LANG: env.LANG ?? 'en_US.UTF-8', ...extra }
}

/** Stops a detached process and everything it started. */
export function killTree(pid, signal = 'SIGTERM') {
  if (isWin) return void execFile('taskkill', ['/pid', String(pid), '/T', '/F'], () => {})
  try { process.kill(-pid, signal) } catch { try { process.kill(pid, signal) } catch {} }
}

export function openPath(target) {
  const [file, args] = isWin ? ['explorer.exe', [target]] : isMac ? ['open', [target]] : ['xdg-open', [target]]
  execFile(file, args, () => {})
}

/** Moves a file or folder to the system trash, or into `fallbackDir` where there is none. */
export async function trash(target, fallbackDir) {
  const tool = isMac && fs.existsSync('/usr/bin/trash') ? '/usr/bin/trash' : null
  if (tool) return new Promise((ok, fail) => execFile(tool, [target], err => (err ? fail(err) : ok())))
  fs.mkdirSync(fallbackDir, { recursive: true })
  fs.renameSync(target, path.join(fallbackDir, `${Date.now()}-${path.basename(target)}`))
}

const output = (file, args) => new Promise((ok, fail) =>
  execFile(file, args, { timeout: 600_000, maxBuffer: 1 << 20, windowsHide: true }, (err, out) => (err ? fail(err) : ok(out))))

/** The system file chooser; answers the chosen paths (empty when cancelled). */
export async function pickFiles(prompt = 'Choose files') {
  const title = prompt.replace(/["'`$\\]/g, '')
  let out
  if (isMac) {
    out = await output('osascript', [
      'tell application "System Events" to activate',
      `tell application "System Events" to set fs to choose file with prompt "${title}" with multiple selections allowed`,
      'set out to ""', 'repeat with f in fs', 'set out to out & POSIX path of f & linefeed', 'end repeat', 'return out',
    ].flatMap(l => ['-e', l]))
  } else if (isWin) {
    out = await output('powershell', ['-NoProfile', '-STA', '-Command',
      `[Console]::OutputEncoding=[Text.Encoding]::UTF8; Add-Type -AssemblyName System.Windows.Forms; $d=New-Object System.Windows.Forms.OpenFileDialog; $d.Multiselect=$true; $d.Title='${title}'; if($d.ShowDialog() -eq 'OK'){$d.FileNames}`])
  } else {
    if (!which('zenity')) throw new Error('Drag the files onto the page, or install zenity for a file chooser.')
    out = await output('zenity', ['--file-selection', '--multiple', '--separator=\n', `--title=${title}`]).catch(err => { if (err.code === 1) return ''; throw err })
  }
  return out.split(/\r?\n/).map(s => s.trim()).filter(Boolean)
}

export function python() {
  const found = which('python3') ?? which('python')
  if (!found) throw new Error('Python 3 is not installed.')
  return found
}

export function macKeychain(service) {
  if (!isMac) return ''
  try {
    return execFileSync('/usr/bin/security', ['find-generic-password', '-s', service, '-w'], { timeout: 5000, stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim()
  } catch { return '' }
}
