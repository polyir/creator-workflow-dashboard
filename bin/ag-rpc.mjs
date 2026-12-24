// Client for the Antigravity app's local agent API, shared by ag-turn.mjs and ag-image.mjs. Internal API,
// may change with Antigravity updates. Address and CSRF token come from bin/ag-env.sh, never written to disk.
import path from 'node:path'
import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const SERVICE = 'exa.language_server_pb.LanguageServerService'
/** Retries, 3 s apart, while the app is away: ~5 minutes for a dashboard turn; ag-image.mjs asks for less. */
const RETRIES = Number(process.env.AG_RPC_RETRIES ?? 100)
const sleep = ms => new Promise(r => setTimeout(r, ms))

function endpoint() {
  let out = ''
  try { out = execFileSync('/bin/sh', [path.join(HERE, 'ag-env.sh')], { timeout: 10_000, stdio: ['ignore', 'pipe', 'ignore'] }).toString() } catch {}
  const addr = out.match(/ANTIGRAVITY_LS_ADDRESS='([^']+)'/)?.[1]
  const token = out.match(/ANTIGRAVITY_CSRF_TOKEN='([^']+)'/)?.[1]
  if (!addr || !token) throw new Error('Antigravity باز نیست یا به رابط محلی‌اش دسترسی نیست')
  return { addr, token }
}

let ep = null
export async function rpc(method, body, timeoutMs = 20_000) {
  for (let attempt = 0; ; attempt++) {
    try {
      ep ??= endpoint()
      const res = await fetch(`http://${ep.addr}/${SERVICE}/${method}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-codeium-csrf-token': ep.token },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(timeoutMs),
      })
      const json = JSON.parse((await res.text()) || '{}')
      if (!res.ok) throw Object.assign(new Error(`${method}: ${json?.message ?? res.status}`), { fatal: res.status < 500 })
      return json
    } catch (e) {
      ep = null // the app may have restarted with a new port/token
      if (e.fatal || attempt >= RETRIES) throw e
      await sleep(3000)
    }
  }
}
