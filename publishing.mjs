// Publishing and reading through the publish connections (Instagram, YouTube, Telegram, Drive).
// An agent may only ask: anything that leaves this computer waits for the owner's click on the dashboard,
// and the dashboard itself performs it. Reading needs no click.
import fs from 'node:fs'
import path from 'node:path'
import { createHash } from 'node:crypto'
import { WORKSPACE } from './config.mjs'
import { actions } from './lite/src/actions.mjs'
import { perform } from './lite/src/integrations.mjs'
import { DATA, db, saved, secretOf } from './connections.mjs'

export const REQUESTS = path.join(DATA, 'publish', 'requests')
export const DECIDED = path.join(DATA, 'publish', 'decided')
const NAMES = ['instagram.reel', 'instagram.recent', 'instagram.insights', 'youtube.channel', 'youtube.upload', 'telegram.video', 'drive.video']

/** name → { provider, approval, inputs }; a video input is a file inside the project. */
export const PUBLISH_ACTIONS = Object.fromEntries(NAMES.map(name => [name, {
  provider: actions[name].provider,
  approval: !!actions[name].approval,
  inputs: actions[name].inputs.map(i => (i.type === 'asset' ? { name: 'file', label: 'Video file (path in the project)' } : { name: i.name, label: i.label, options: i.options })),
}]))

const videoFile = value => {
  const full = path.resolve(WORKSPACE, String(value))
  if (!full.startsWith(WORKSPACE + path.sep) || !fs.existsSync(full)) throw new Error(`no such video in the project: ${value}`)
  const type = { '.mp4': 'video/mp4', '.mov': 'video/quicktime', '.webm': 'video/webm' }[path.extname(full).toLowerCase()]
  if (!type) throw new Error('the file must be mp4, mov or webm')
  return { id: 'file', name: path.basename(full), type, size: fs.statSync(full).size, full }
}

export function checkValues(name, values) {
  const action = PUBLISH_ACTIONS[name]
  if (!action) throw new Error(`unknown action ${name}`)
  if (!saved(action.provider)) throw new Error(`${action.provider} is not connected; connect it on the Connections page`)
  const out = {}
  for (const input of action.inputs) {
    const value = String(values?.[input.name] ?? '').trim()
    if (!value && !input.label.endsWith('(optional)')) throw new Error(`missing «${input.name}»: ${input.label}`)
    if (value && input.options && !input.options.includes(value)) throw new Error(`«${input.name}» must be one of ${input.options.join(', ')}`)
    out[input.name] = value
  }
  if (out.url && !out.url.startsWith('https://')) throw new Error('url must be a public https address')
  if (out.file) videoFile(out.file)
  return out
}

export async function execute(name, values, progress = () => {}) {
  const action = PUBLISH_ACTIONS[name]
  const clean = checkValues(name, values)
  const file = clean.file ? videoFile(clean.file) : null
  return perform(name, file ? { ...clean, asset: 'file' } : clean, {
    config: { ...saved(action.provider), key: secretOf(action.provider) }, secrets: db(), directory: DATA,
    assets: file ? [file] : [], assetPath: () => file.full, progress,
  })
}

/** Files a request the owner sees as a card. */
export function requestApproval(runId, name, values) {
  const args = checkValues(name, values)
  const hash = createHash('sha256').update(`${runId}|${name}|${JSON.stringify(args)}`).digest('hex').slice(0, 32)
  fs.mkdirSync(REQUESTS, { recursive: true })
  fs.writeFileSync(path.join(REQUESTS, `${hash}.json`), JSON.stringify({ hash, at: new Date().toISOString(), server: 'connections', tool: name, args, runId }, null, 2))
  return hash
}
