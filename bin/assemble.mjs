#!/usr/bin/env node
// Storyboard → finished video. `node bin/assemble.mjs help`
import fs from 'node:fs'
import path from 'node:path'
import { STORYBOARD_HELP, assemble } from '../assemble.mjs'

const args = process.argv.slice(2)
const at = args.indexOf('--out')
const out = at >= 0 ? args.splice(at, 2)[1] : ''
const [file] = args

try {
  if (!file || file === 'help') console.log(`node bin/assemble.mjs storyboard.json --out video.mp4\n${STORYBOARD_HELP}`)
  else {
    const board = JSON.parse(fs.readFileSync(file, 'utf8'))
    console.log(JSON.stringify(await assemble(board, out || file.replace(/\.json$/i, '') + '.mp4', { base: path.dirname(path.resolve(file)), note: t => console.log(t) })))
  }
} catch (err) {
  console.error(`error: ${err.message}`)
  process.exit(1)
}
