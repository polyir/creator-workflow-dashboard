// Runs one agent turn or background job: stdin from a file, output to files, exit code to a file.
// Started detached by the dashboard, so it works the same on macOS, Windows and Linux and outlives a
// server restart. Usage: node bin/turn.mjs <spec.json>
import fs from 'node:fs'
import { spawn } from 'node:child_process'

const spec = JSON.parse(fs.readFileSync(process.argv[2], 'utf8'))
const input = spec.stdinFile ? fs.openSync(spec.stdinFile, 'r') : 'ignore'
const out = fs.openSync(spec.outFile, 'a')
const err = spec.errFile ? fs.openSync(spec.errFile, 'a') : out
const options = { cwd: spec.cwd, stdio: [input, out, err], windowsHide: true }
const child = spec.shell ? spawn(spec.shell, { ...options, shell: true }) : spawn(spec.file, spec.args, options)
const end = code => { fs.writeFileSync(spec.exitFile, `${code}\n`); process.exit(0) }
child.on('error', e => { fs.writeSync(err, `${e.message}\n`); end(127) })
child.on('exit', (code, signal) => end(code ?? (signal ? 143 : 1)))
