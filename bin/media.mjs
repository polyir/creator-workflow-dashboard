#!/usr/bin/env node
// Media generation through the dashboard's connections, for agents and people. `node bin/media.mjs help`
import fs from 'node:fs'
import { CAPABILITIES } from '../catalog.mjs'
import { route, secretOf } from '../connections.mjs'
import { dataUri, fal, hedra, media, voices } from '../media.mjs'

const HELP = `node bin/media.mjs <job> [options]
  status                      which service does each job
  voices                      voices of the voice service
  voice      --text "…" | --text-file f   [--voice id] [--model id] [--out file.mp3]
  image      --prompt "…" [--image ref.png] [--aspect 9:16] [--model id] [--out file.png]
  video      --prompt "…" [--image first.png] [--aspect 9:16] [--seconds n] [--model id] [--out file.mp4]
             --image face.png --audio voice.mp3   a talking head (ElevenLabs)
  music|sfx  --prompt "…" [--seconds n] [--out file.mp3]
  transcribe --file media [--out file.json]
  call <fal|hedra> <model> --input input.json [--out file]
--input file.json adds fields to the request (for call it is the whole input; "@path" values become data URIs).
Paid jobs print their request id, which the dashboard uses to measure spend.`

const [job, ...rest] = process.argv.slice(2)
const args = {}, plain = []
for (let i = 0; i < rest.length; i++) {
  if (rest[i].startsWith('--')) args[rest[i].slice(2)] = rest[++i]
  else plain.push(rest[i])
}
const readInput = () => {
  if (!args.input) return undefined
  const walk = v => (typeof v === 'string' && v.startsWith('@') && fs.existsSync(v.slice(1)) ? dataUri(v.slice(1))
    : Array.isArray(v) ? v.map(walk) : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, walk(x)])) : v)
  return walk(JSON.parse(fs.readFileSync(args.input, 'utf8')))
}
const note = text => console.log(text)

try {
  if (!job || job === 'help') console.log(HELP)
  else if (job === 'status') console.log(JSON.stringify(Object.fromEntries(CAPABILITIES.map(c => [c.id, route(c.id)])), null, 1))
  else if (job === 'voices') console.log(JSON.stringify(await voices(), null, 1))
  else if (job === 'call') {
    const [provider, model] = plain
    if (!['fal', 'hedra'].includes(provider) || !model) throw new Error('usage: call <fal|hedra> <model> --input input.json')
    if (!secretOf(provider)) throw new Error(`${provider} is not connected`)
    console.log(JSON.stringify(await (provider === 'fal' ? fal : hedra)(model, readInput() ?? {}, args.out, note)))
  } else if (CAPABILITIES.some(c => c.id === job)) {
    if (args['text-file']) args.text = fs.readFileSync(args['text-file'], 'utf8')
    console.log(JSON.stringify(await media(job, { ...args, input: readInput() }, note)))
  } else throw new Error(`unknown job ${job}\n${HELP}`)
} catch (err) {
  console.error(`error: ${err.message}`)
  process.exit(1)
}
