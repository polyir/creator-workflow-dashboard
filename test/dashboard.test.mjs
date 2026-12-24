import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { faDateToIso, parseCalendar, parsePublishOrder } from '../lib.mjs'
import { missing, translator } from '../tools/i18n-missing.mjs'

const APP = path.join(path.dirname(fileURLToPath(import.meta.url)), '..')

const table = head => `${head}\n|---|---|---|---|---|---|---|---|---|---|---|---|\n| 1 | E1 | Topic | P01 | Angle | Hook | A | 10 Dec 2026 | — | ✅ | ⬜ | Next |\n`

test('calendar headers work in English and Persian', () => {
  for (const head of [
    '| # | Code | Topic | Source | Angle | Hook | Family | Production date | Publish date | Produced | Published | Teaser |',
    '| # | کد | موضوع | منبع | زاویه | هوک | خانواده | تاریخ تولید | تاریخ انتشار | تولید شد | منتشر شد | تیزر پایان |',
  ]) {
    const [row] = parseCalendar(table(head), 's3')
    assert.equal(row.code, 'E1')
    assert.equal(row.producedIso, '2026-12-10')
    assert.equal(row.isProduced, true)
    assert.equal(row.isPublished, false)
  }
  assert.equal(faDateToIso('۱۹ اکت ۲۰۲۶'), '2026-10-19')
  assert.equal(faDateToIso('2026-11-02'), '2026-11-02')
  assert.deepEqual(parsePublishOrder('## Publish order\n\nOrder: E1 → E2\n'), ['E1', 'E2'])
  assert.deepEqual(parsePublishOrder('## ترتیب پیشنهادی انتشار\n\nترتیب: K1 → K2\n'), ['K1', 'K2'])
})

test('every interface phrase has an English form', () => {
  assert.deepEqual(missing(), [])
  const T = translator()
  assert.equal(T('امروز'), 'Today')
  assert.equal(T('تولید E3'), 'Produce E3')
  assert.equal(T('این جمله در رابط نیست'), 'این جمله در رابط نیست')
})

test('the dashboard starts on a fresh copy of the sample project and refuses other origins', async t => {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'studio-'))
  const port = 4800 + Math.floor(Math.random() * 500)
  const child = spawn(process.execPath, ['server.mjs'], {
    cwd: APP, env: { ...process.env, STUDIO_WORKSPACE: path.join(temp, 'workspace'), STUDIO_DATA: path.join(temp, 'data'), STUDIO_RUNS: path.join(temp, 'runs'), STUDIO_MODELS: path.join(temp, 'models.json'), PORT: String(port) }, stdio: ['ignore', 'pipe', 'inherit'],
  })
  t.after(() => { child.kill(); fs.rmSync(temp, { recursive: true, force: true }) })
  await new Promise((ok, fail) => { child.stdout.once('data', ok); child.once('exit', code => fail(new Error(`server exited with ${code}`))) })
  const base = `http://localhost:${port}`
  const data = await (await fetch(`${base}/api/data`)).json()
  assert.deepEqual(data.order.map(o => o.code), ['E1', 'E2', 'E3', 'E4'])
  assert.equal((await fetch(`${base}/`)).status, 200)
  assert.equal((await fetch(`${base}/api/data`, { headers: { origin: 'https://example.com' } })).status, 403)
  assert.notEqual((await fetch(`${base}/api/media?path=../server.mjs`)).status, 200)
})
