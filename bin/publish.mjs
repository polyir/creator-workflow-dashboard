#!/usr/bin/env node
// Usage (from a run): node bin/publish.mjs <run-id> <action> --input values.json
// Reading actions answer at once; publishing only files a request the owner must approve on the dashboard.
import fs from 'node:fs'
import { PUBLISH_ACTIONS, execute, requestApproval } from '../publishing.mjs'

const [runId, name, flag, value] = process.argv.slice(2)
try {
  if (!runId || !name || name === 'help') {
    console.log('node bin/publish.mjs <run-id> <action> --input values.json\n')
    for (const [id, a] of Object.entries(PUBLISH_ACTIONS)) console.log(`${id}${a.approval ? '  (owner approves)' : ''}: ${a.inputs.map(i => `${i.name} — ${i.label}`).join('; ') || 'no fields'}`)
  } else {
    const values = flag === '--input' ? JSON.parse(fs.readFileSync(value, 'utf8')) : flag ? JSON.parse(flag) : {}
    if (PUBLISH_ACTIONS[name]?.approval) {
      const hash = requestApproval(runId, name, values)
      console.log(`request ${hash.slice(0, 8)} filed. Nothing has been sent. The owner approves or rejects it on the dashboard; you will be told. End your turn now.`)
    } else console.log(JSON.stringify(await execute(name, values), null, 1))
  }
} catch (err) {
  console.error(`error: ${err.message}`)
  process.exit(1)
}
