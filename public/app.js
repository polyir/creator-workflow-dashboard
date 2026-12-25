'use strict'

// ——— helpers ———
const $ = (s, el = document) => el.querySelector(s)
const $$ = (s, el = document) => [...el.querySelectorAll(s)]
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c])
const fa = n => (n === null || n === undefined || Number.isNaN(n) ? '—' : Number(n).toLocaleString(LOC))
const compact = n => (n === null || n === undefined ? '—' : new Intl.NumberFormat(LOC, { notation: 'compact', maximumFractionDigits: 1 }).format(n))
const pct = (n, d = 1) => (n === null || n === undefined ? '—' : `${(n * 100).toLocaleString(LOC, { maximumFractionDigits: d, minimumFractionDigits: d })}٪`)
const code = c => `<bdi class="code" dir="ltr">${esc(c)}</bdi>`
const media = p => `/api/media?path=${encodeURIComponent(p)}`
const norm = s => String(s ?? '').replace(/ي/g, 'ی').replace(/ك/g, 'ک').replace(/[۰-۹]/g, d => '۰۱۲۳۴۵۶۷۸۹'.indexOf(d)).replace(/‌/g, ' ').replace(/\s+/g, ' ').toLowerCase()
const store = {
  get: (k, d) => { try { const v = localStorage.getItem(`studio:${k}`); return v === null ? d : JSON.parse(v) } catch { return d } },
  set: (k, v) => { try { localStorage.setItem(`studio:${k}`, JSON.stringify(v)) } catch {} },
}
const G = LOC_G
const dayKey = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
const faDate = iso => (iso ? new Date(`${iso}T12:00:00`).toLocaleDateString(G, { day: 'numeric', month: 'short' }) : '—')
const tsDate = ts => new Date(String(ts).replace('+0000', 'Z'))
const hhmm = d => new Date(d).toLocaleTimeString(LOC, { hour: '2-digit', minute: '2-digit', hour12: false })
/** one icon source for the whole app: icons.js */
const I = (name, size = 16, cls = '') => window.icon(name, size, cls)
const fillIcons = (root = document) => $$('i[data-ic]', root).forEach(el => { el.outerHTML = I(el.dataset.ic, Number(el.dataset.s) || 16) })
const split = (btn, key) => `<span class="split">${btn}${mchip(key)}</span>`

const CP = { snapshot: 'اسنپ‌شات', '24h': '۲۴ ساعته', '48h': '۴۸ ساعته', '7d': '۷ روزه', '12h': '۱۲ ساعته', publish: 'لحظهٔ انتشار' }
const cp = c => CP[c] ?? c
const STATUS = {
  idea: { label: 'منتظر تولید', cls: 'idea' },
  ready: { label: 'آمادهٔ انتشار', cls: 'ready' },
  published: { label: 'منتشر شد', cls: 'published' },
  unknown: { label: 'نامعلوم', cls: 'idea' },
}
const RUN_KIND = window.RUN_KINDS ?? {}
const kindLabel = k => RUN_KIND[k] ?? k ?? ''

// ——— pipeline steps: 7 visible steps from the backend's 6 stages ———
const STEPS = ['ایده', 'اسکریپت', 'ضبط', 'تولید', 'بازبینی', 'آپلود', 'انتشار']
/** index of the current step (7 = all done). Recording counts as done when the video needs no filmed footage. */
function stepOf(r) {
  const st = r?.stage ?? (r?.status === 'published' ? 'published' : r?.status === 'ready' ? 'produced' : 'idea')
  if (st === 'idea') return 1
  if (st === 'script') return isRecorded(r) ? 2 : 3
  if (st === 'recorded') return 3
  if (st === 'produced') return liveRun(r.code)?.progress?.stage === 'review' ? 4 : 5
  if (st === 'uploaded') return 6
  return 7
}
const msteps = r => {
  const s = stepOf(r)
  return `<div class="msteps" title="مرحله: ${esc(STEPS[Math.min(s, 6)])}"><div class="bar">${STEPS.map((_, i) => `<i class="${i < s ? 'd' : i === s ? 'c' : ''}"></i>`).join('')}</div><span class="lbl">${s >= 7 ? '<b>منتشر شد</b>' : `<b>${STEPS[s]}</b> · ${fa(s + 1)} از ۷`}</span></div>`
}
const stepper = r => {
  const s = stepOf(r)
  return `<ol class="stepper" aria-label="مراحل">${STEPS.map((l, i) => `<li class="${i < s ? 'done' : i === s ? 'cur' : ''}"${i === s ? ' aria-current="step"' : ''}><span class="node">${i < s ? I('check', 11) : ''}</span><span>${l}</span></li>`).join('')}</ol>`
}

// ——— state ———
const S = {
  data: null,
  today: null,
  tab: 'today',
  q: '',
  showAll: { idea: false, ready: false },
  month: (() => { const d = new Date(); return new Date(d.getFullYear(), d.getMonth(), 1) })(),
  sort: store.get('sort', { key: 'status', dir: 1 }),
  series: store.get('series', 'all'),
  postSort: store.get('postSort', { key: 'date', dir: -1 }),
  postFilter: store.get('postFilter', 'all'),
  folRange: store.get('folRange', 'all'),
  drawer: null,
  chat: store.get('chat', []),
  chatPending: null,
  pending: new Map(),
  report: null,
  prevOrder: '',
  collabs: [],
  runs: [],
  usage: null,
  caps: store.get('caps', { fal: 3, hedra: 1 }),
  models: null,
  modelOnce: {},
  runner: null,
  picked: new Set(),
  landAll: false,
}

// ——— data & live ———
async function load() {
  const get = (url, fallback) => fetch(url, { cache: 'no-store' }).then(r => r.json()).catch(() => fallback)
  const [data, today, collabs, runs, runner, logos] = await Promise.all([
    fetch('/api/data', { cache: 'no-store' }).then(r => { if (!r.ok) throw new Error(`HTTP ${r.status}`); return r.json() }),
    get('/api/today', S.today), get('/api/collaborators', S.collabs), get('/api/runs', S.runs), get('/api/runner', S.runner),
    S.logos ? S.logos : get('/api/logos', null),
  ])
  Object.assign(S, { data, today, collabs, runs, runner, logos })
  renderAll()
}

let todayT
const refreshToday = () => {
  clearTimeout(todayT)
  todayT = setTimeout(async () => {
    try { S.today = await fetch('/api/today', { cache: 'no-store' }).then(r => r.json()); if (S.data) { renderToday(); renderChrome(S.data) } } catch {}
  }, 1500)
}

function connect() {
  const live = $('#live'), brand = $('#brand')
  const set = (cls, label) => { live.className = `live ${cls}`; live.setAttribute('aria-label', label); brand.title = label }
  const es = new EventSource('/api/events')
  es.addEventListener('hello', e => {
    // The server restarted with new code: reload so menus and buttons match it (an open tab kept the old app.js).
    const b = (() => { try { return JSON.parse(e.data).build } catch { return null } })()
    if (b && S.build && b !== S.build && !document.querySelector('textarea:focus, input:focus')) return location.reload()
    if (b) S.build = b
    set('on', 'متصل · به‌روزرسانی زنده')
  })
  es.addEventListener('changed', () => load().catch(() => {}))
  es.addEventListener('result', e => onResult(JSON.parse(e.data)))
  es.addEventListener('runs', e => { S.runs = JSON.parse(e.data); onRuns(); refreshToday() })
  es.addEventListener('gate', e => { onGate(JSON.parse(e.data)) })
  es.addEventListener('archive', e => { onArchive(JSON.parse(e.data)) })
  es.addEventListener('intake', e => onIntake(JSON.parse(e.data)))
  es.onerror = () => set('off', 'اتصال قطع شد؛ تلاش دوباره…')
}

// ——— actions → background runs ———
async function act(kind, payload = {}, btn) {
  const restore = btn ? btn.innerHTML : null
  if (btn) { btn.disabled = true; btn.innerHTML = '<span class="spin"></span> در حال شروع…' }
  try {
    const res = await fetch('/api/action', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ kind, ...payload, model: S.modelOnce[kind] }) })
    const body = await res.json()
    if (!res.ok) throw new Error(body.error)
    delete S.modelOnce[kind]
    if (kind === 'produce' && payload.code) store.set(`wish:${payload.code}`, '')
    refreshChips()
    upsertRun(body.run)
    toast('فرایند شروع شد', `${body.run.title} · ${modelLabel(body.run.model)}`, 'ok')
    showRun(body.run.id)
  } catch (err) {
    toast('فرایند شروع نشد', String(err.message ?? err), 'err')
  } finally {
    if (btn && btn.isConnected) { btn.disabled = false; btn.innerHTML = restore }
  }
}

function onResult(r) {
  if (r.type === 'chat') return onChatResult(r)
  const p = S.pending.get(r.id)
  if (!p) return
  S.pending.delete(r.id)
  S.pending.delete(p.key)
  if (p.btn) { p.btn.disabled = false; p.btn.innerHTML = p.restore }
  if (!r.ok) toast('کار انجام نشد', r.error ?? 'خطای ناشناخته', 'err')
}

function toast(title, detail = '', kind = '') {
  const el = document.createElement('div')
  el.className = `toast ${kind}`
  el.setAttribute('role', kind === 'err' ? 'alert' : 'status')
  el.innerHTML = `<div><div class="t">${esc(title)}</div>${detail ? `<div class="d">${esc(detail)}</div>` : ''}</div>`
  $('#toasts').append(el)
  setTimeout(() => el.remove(), kind === 'err' ? 9000 : 5500)
}

const openFile = path => fetch('/api/open', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ path }) })

// ——— tabs (hash + remembered) ———
const TABS = ['today', 'production', 'publish', 'insights', 'sources', 'connections']
const TAB_ALIAS = { prod: 'production', pub: 'publish', an: 'insights', src: 'sources' }
function showTab(name, opts = {}) {
  name = TAB_ALIAS[name] ?? name
  if (!TABS.includes(name)) name = 'today'
  const changed = S.tab !== name
  S.tab = name
  store.set('tab', name)
  $$('.tab').forEach(t => { const on = t.dataset.tab === name; t.setAttribute('aria-selected', String(on)); t.tabIndex = on ? 0 : -1 })
  $$('.panel').forEach(p => p.classList.toggle('on', p.dataset.panel === name))
  if (location.hash.slice(1) !== name) history.replaceState(null, '', `#${name}`)
  if (changed && !opts.keepScroll) window.scrollTo({ top: 0 })
  if (opts.focusTab) $(`.tab[data-tab="${name}"]`)?.focus()
}
const scrollToEl = el => { if (!el) return; el.scrollIntoView({ block: 'start', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' }) }

// ——— popovers ———
function closePops(except) {
  $$('.pop.open').forEach(p => { if (p !== except) { p.classList.remove('open'); $(`[data-pop="${p.id}"]`)?.setAttribute('aria-expanded', 'false') } })
}

function renderAll() {
  const d = S.data
  renderChrome(d)
  renderToday()
  renderQueue(d)
  renderRecordings(d)
  renderHistoryLink()
  renderCalendar(d)
  renderTable(d)
  renderLandscape(d)
  renderCollabs()
  renderInsights(d)
  renderSources(d)
  renderRuns()
  $('#foot').textContent = `آخرین خواندن داده‌ها: ${new Date(d.loadedAt).toLocaleString(G, { dateStyle: 'medium', timeStyle: 'short' })}`
  if (S.drawer?.type === 'detail' && S.drawer.code) refreshDetail()
}

// ——— production: queue ———
function renderQueue(d) {
  const orderIdx = new Map(d.order.map((o, i) => [o.code, i]))
  const q = norm(S.q)
  const match = r => !q || norm([r.code, r.topic, r.hook, r.source, r.family, r.angle].join(' ')).includes(q)
  const waiting = d.rows.filter(r => !r.isPublished)
  const lane = status => waiting.filter(r => r.status === status).filter(match).sort((a, b) => (orderIdx.get(a.code) ?? 999) - (orderIdx.get(b.code) ?? 999) || a.series.localeCompare(b.series) || a.n - b.n)
  const ready = lane('ready')
  const idea = lane('idea')
  const next = d.order.find(o => o.status !== 'published')?.code
  const card = r => {
    const kind = r.status === 'ready' ? 'ready' : 'idea'
    const pos = orderIdx.has(r.code) ? `<span class="pos" title="جایگاه در ترتیب انتشار">#${fa(orderIdx.get(r.code) + 1)}</span>` : '<span class="pos fa">خارج از ترتیب</span>'
    const thumb = `<div class="qthumb">${r.thumb ? `<img class="qcover" loading="lazy" src="${media(r.thumb)}" alt="" />` : `<div class="qcover ph">${esc(r.code)}</div>`}${r.status !== 'idea' ? cloudDot(r) : ''}</div>`
    const run = liveRun(r.code)
    const review = run?.progress?.stage === 'review'
    const main = run ? runMini(run) : kind === 'ready'
      ? split(`<button type="button" class="btn sm" data-act="publish" data-code="${esc(r.code)}" data-series="${r.series}">${I('send', 15)}انتشار</button>`, 'publish')
      : split(`<button type="button" class="btn sm" data-act="produce" data-code="${esc(r.code)}" data-series="${r.series}">${I('play', 15)}تولید</button>`, 'produce')
    return `<article class="qcard ${kind}${r.code === next ? ' is-next' : ''}" data-detail="${esc(r.code)}" data-series="${r.series}" tabindex="0" aria-label="${esc(r.code)} ${esc(r.topic)}">
      ${thumb}
      <div class="qbody">
        <div class="qhead">${code(r.code)}${pos}${r.code === next ? '<span class="pill accent xs">بعدی</span>' : ''}${review ? '<span class="pill warn xs">منتظر بازبینی</span>' : ''}${r.series === 's2' ? '<span class="pill idea xs">سری ۱</span>' : ''}${r.sol && !r.isProduced ? '<span class="pill xs" title="متن با GPT Sol 6.2 بهتر شده">Sol ✓</span>' : ''}</div>
        <h3 class="qtitle">${esc(r.topic)}</h3>
        ${r.hook || r.angle || r.source ? `<p class="qhook" title="${esc(r.hook || r.angle || r.source)}">${esc(r.hook || r.angle || r.source)}</p>` : ''}
        <div class="row" style="flex-wrap:wrap;gap:4px 12px">${msteps(r)}${r.family ? `<span class="t3" style="font-size:11.5px">${esc(r.family)}</span>` : ''}${r.producedIso ? `<span class="t3" style="font-size:11.5px">${LANG === 'en' ? 'Produced' : 'تولید'} ${faDate(r.producedIso)}</span>` : ''}</div>
      </div>
      <div class="qact">${main}<button type="button" class="btn sm ghost" data-detail="${esc(r.code)}" data-series="${r.series}">جزئیات</button></div>
    </article>`
  }
  const laneHtml = (status, list, title, tag) => {
    const limit = S.showAll[status] || q ? list.length : 6
    return `<section class="lane"><div class="lane-h"><h2>${title}</h2><span class="count num">${fa(list.length)}</span><span class="sub">${tag}</span></div>
      <div class="qlist">${list.length ? list.slice(0, limit).map(card).join('') : `<div class="empty">${q ? 'چیزی با این جست‌وجو پیدا نشد' : 'خالی است'}</div>`}</div>
      ${list.length > limit ? `<button type="button" class="btn ghost more" data-showall="${status}">نمایش ${fa(list.length - limit)} مورد دیگر</button>` : ''}</section>`
  }
  $('#queue').innerHTML = laneHtml('ready', ready, 'آمادهٔ انتشار', 'ساخته شده، منتشر نشده · به ترتیب انتشار') + laneHtml('idea', idea, 'منتظر تولید', 'ایده‌های تأییدشده')
  $('#q-count').textContent = q ? `${fa(ready.length + idea.length)} نتیجه` : ''
}

function renderHistoryLink() {
  const el = $('#history-link')
  if (!el) return
  const runs = S.runs ?? []
  const waiting = runs.filter(r => r.state === 'waiting' && !r.closed).length
  const last = [...runs].sort((a, b) => String(b.startedAt).localeCompare(String(a.startedAt)))[0]
  const kinds = {}
  for (const r of runs) kinds[r.kind] = (kinds[r.kind] ?? 0) + 1
  const top = Object.entries(kinds).sort((a, b) => b[1] - a[1]).slice(0, 4)
  el.setAttribute('role', 'button')
  el.tabIndex = 0
  el.dataset.history = '1'
  el.innerHTML = `<span class="ico">${I('history', 18)}</span>
    <div class="grow" style="min-width:180px"><div class="ttl">تاریخچهٔ فرایندها</div><div class="meta">${fa(runs.length)} فرایند${waiting ? ` · ${fa(waiting)} منتظر پاسخ` : ''}${last ? ` · آخرین: ${esc(kindLabel(last.kind))}، ${new Date(last.startedAt).toLocaleDateString(G, { day: 'numeric', month: 'short' })} ${hhmm(last.startedAt)}` : ''}</div></div>
    <div class="runs-mini">${top.map(([k, n]) => `<span class="pill">${esc(kindLabel(k))} ${fa(n)}</span>`).join('')}</div>
    <button type="button" class="btn sm" data-history="1">باز کن</button>`
}

// ——— publish: calendar ———
function renderCalendar(d) {
  const m = S.month
  const first = new Date(m.getFullYear(), m.getMonth(), 1)
  const startOffset = (first.getDay() + 1) % 7 // Saturday first
  const start = new Date(first); start.setDate(1 - startOffset)
  const daysInMonth = new Date(m.getFullYear(), m.getMonth() + 1, 0).getDate()
  const weeks = Math.ceil((startOffset + daysInMonth) / 7)
  const byDay = new Map()
  for (const e of d.events) {
    const k = dayKey(tsDate(e.ts))
    if (!byDay.has(k)) byDay.set(k, [])
    byDay.get(k).push(e)
  }
  for (const list of byDay.values()) list.sort((a, b) => a.ts.localeCompare(b.ts))
  const today = dayKey(new Date())
  S.evIndex = []
  const evHtml = (e, cls = '') => {
    S.evIndex.push(e)
    const i = S.evIndex.length - 1
    const label = e.code ? esc(e.code) : esc(e.title.slice(0, 40))
    const data = e.code ? `data-detail="${esc(e.code)}" data-series="${e.series ?? ''}"` : `data-ev="${i}"`
    const metric = e.metric !== null && e.metric !== undefined ? `<span class="m">${compact(e.metric)}</span>` : ''
    return `<button type="button" class="ev ${e.platform}${e.kind === 'scheduled' ? ' scheduled' : ''} ${cls}" ${data} title="${esc(e.title)}${e.kind === 'scheduled' ? ' (زمان‌بندی‌شده)' : ''}${e.metric != null ? ` · ${esc(e.metricLabel)} ${fa(e.metric)}` : ''}"><span class="lbl${e.code ? '' : ' fa'}">${label}</span>${metric}</button>`
  }
  const cells = []
  for (let i = 0; i < weeks * 7; i++) {
    const day = new Date(start); day.setDate(start.getDate() + i)
    const k = dayKey(day)
    const list = byDay.get(k) ?? []
    const shown = list.slice(0, 3).map(e => evHtml(e)).join('')
    const jal = day.toLocaleDateString(LOC_P, { day: 'numeric' })
    cells.push(`<div class="d${day.getMonth() !== m.getMonth() ? ' out' : ''}${k === today ? ' today' : ''}">
      <span class="dn"><b>${fa(day.getDate())}</b><span class="j" title="روز خورشیدی">${jal}</span></span>
      ${shown}${list.length > 3 ? `<button type="button" class="ev-more btn ghost sm" style="height:20px;padding:0 4px" data-day="${k}">+${fa(list.length - 3)} مورد</button>` : ''}</div>`)
  }
  const monthEvents = d.events.filter(e => { const t = tsDate(e.ts); return t.getFullYear() === m.getFullYear() && t.getMonth() === m.getMonth() }).sort((a, b) => a.ts.localeCompare(b.ts))
  const gMonth = m.toLocaleDateString(G, { month: 'long', year: 'numeric' })
  const jOf = (dt, o) => dt.toLocaleDateString(LOC_P, o)
  const jFirst = new Date(m.getFullYear(), m.getMonth(), 1), jLast = new Date(m.getFullYear(), m.getMonth() + 1, 0)
  const jMonth = `${jOf(jFirst, { month: 'long' })} تا ${jOf(jLast, { month: 'long' })} ${jOf(jLast, { year: 'numeric' })}`
  const nextUp = d.order.filter(o => o.status !== 'published').slice(0, 3).map(o => o.code)
  $('#calendar').innerHTML = `
    <div class="sec-h">${I('calendar', 18)}<h2>${gMonth}</h2><span class="sub">${jMonth}</span><span class="grow"></span>
      <span class="cal-nav">
        <button type="button" class="btn icon sm ghost" data-month="-1" aria-label="ماه قبل" title="ماه قبل">${I('chevron-right', 15)}</button>
        <button type="button" class="btn sm ghost" data-month="0">امروز</button>
        <button type="button" class="btn icon sm ghost" data-month="1" aria-label="ماه بعد" title="ماه بعد">${I('chevron-left', 15)}</button>
      </span>
    </div>
    <div class="cal">${['شنبه', 'یکشنبه', 'دوشنبه', 'سه‌شنبه', 'چهارشنبه', 'پنجشنبه', 'جمعه'].map(x => `<div class="dh">${x}</div>`).join('')}${cells.join('')}</div>
    <div class="agenda">${monthEvents.length ? monthEvents.map(e => `<div class="a-row"><span class="num">${tsDate(e.ts).toLocaleDateString(G, { day: 'numeric', month: 'short' })}</span>${evHtml(e, 'lg')}</div>`).join('') : '<div class="empty">در این ماه چیزی منتشر نشده</div>'}</div>
    <div class="legend"><span><i style="background:var(--ig)"></i>اینستاگرام</span><span><i style="background:var(--yt)"></i>یوتیوب</span><span><i style="box-shadow:inset 0 0 0 1px var(--yt)"></i>زمان‌بندی‌شده</span>
      <span class="t3">${fa(monthEvents.filter(e => e.platform === 'ig').length)} اینستاگرام · ${fa(monthEvents.filter(e => e.platform === 'yt').length)} یوتیوب در این ماه</span>
      <span class="grow"></span>${nextUp.length ? `<span>تاریخ انتشار بعدی را خودت تعیین می‌کنی؛ ترتیب: ${nextUp.map(code).join(' ← ')}</span>` : ''}</div>`
}

// ——— publish: full calendar table ———
const SORTS = {
  status: { label: 'وضعیت', val: r => ({ ready: 0, idea: 1, published: 2 })[r.status] ?? 3 },
  code: { label: 'کد', val: r => r.code },
  producedIso: { label: 'تاریخ تولید', val: r => r.producedIso },
  publishedIso: { label: 'تاریخ انتشار', val: r => r.publishedIso },
  reach: { label: 'ریچ', val: r => r.reach },
}
const sortIcon = (on, dir) => `<span class="sa">${I(on ? (dir > 0 ? 'sort-up' : 'sort-down') : 'updown', 12)}</span>`

function renderTable(d) {
  const rows = d.rows.filter(r => S.series === 'all' || r.series === S.series)
  const { key, dir } = SORTS[S.sort.key] ? S.sort : { key: 'status', dir: 1 }
  const get = SORTS[key].val
  const sorted = [...rows].sort((a, b) => {
    const va = get(a), vb = get(b)
    if (va === null || va === undefined) return vb === null || vb === undefined ? a.n - b.n : 1
    if (vb === null || vb === undefined) return -1
    const c = typeof va === 'number' ? va - vb : String(va).localeCompare(String(vb))
    return c * dir || a.series.localeCompare(b.series) || a.n - b.n
  })
  const th = (k, label, cls = '') => SORTS[k]
    ? `<th class="sortable ${cls}" data-sort="${k}" tabindex="0" aria-sort="${key === k ? (dir > 0 ? 'ascending' : 'descending') : 'none'}">${label}${sortIcon(key === k, dir)}</th>`
    : `<th class="${cls}">${label}</th>`
  $('#table').innerHTML = `
    <div class="toolbar" style="margin-bottom:var(--sp-4)">
      <div class="chips" role="group" aria-label="سری">${[['all', 'همه'], ['s3', 'سری ۲'], ['s2', 'سری ۱']].map(([v, l]) => `<button type="button" data-series-filter="${v}" aria-pressed="${S.series === v}">${l}</button>`).join('')}</div>
      <span class="grow"></span><span class="t3" style="font-size:12px">${fa(sorted.length)} ردیف · برای مرتب‌سازی روی سرستون بزن</span>
    </div>
    <div class="tbl-wrap"><table class="tbl">
      <thead><tr>${th('status', 'وضعیت')}${th('code', 'کد')}<th>سری</th><th>موضوع</th>${th('producedIso', 'تاریخ تولید')}${th('publishedIso', 'تاریخ انتشار')}${th('reach', 'ریچ', 'n')}<th>خانواده</th><th>منبع</th><th>هوک</th></tr></thead>
      <tbody>${sorted.map(r => `<tr data-detail="${esc(r.code)}" data-series="${r.series}">
        <td><span class="badge ${STATUS[r.status].cls}">${STATUS[r.status].label}</span></td>
        <td>${r.status !== 'idea' ? cloudDot(r) : ''} ${code(r.code)}</td><td class="t3">${r.series === 's3' ? '۳' : '۲'}</td>
        <td class="wrap"><div class="clamp2" title="${esc(r.topic)}">${esc(r.topic)}</div></td>
        <td class="num">${r.producedIso ? faDate(r.producedIso) : '<span class="t3">—</span>'}</td>
        <td class="num">${r.publishedIso ? faDate(r.publishedIso) : '<span class="t3">—</span>'}</td>
        <td class="n">${r.reach === null || r.reach === undefined ? '<span class="t3">—</span>' : compact(r.reach)}</td>
        <td class="clip" title="${esc(r.family)}">${esc(r.family) || '<span class="t3">—</span>'}</td>
        <td class="clip t3" title="${esc(r.source)}">${esc(r.source)}</td>
        <td class="hook" title="${esc(r.hook)}">${esc(r.hook)}</td></tr>`).join('')}</tbody>
    </table></div>`
  $('#table-count').textContent = fa(d.rows.length)
  $('#table-meta').textContent = `${fa(d.rows.filter(r => r.series === 's3').length)} سری ۲ · ${fa(d.rows.filter(r => r.series === 's2').length)} سری ۱`
}

// ——— insights ———
/** Line chart. Time always runs left → right (newest on the right), even in RTL. */
function lineChart(points) {
  const W = 600, H = 210, L = 8, R = 46, T = 12, B = 24
  if (points.length < 2) return '<div class="empty">دادهٔ کافی نیست</div>'
  const vs = points.map(p => p.v), lo = Math.min(...vs), hi = Math.max(...vs), span = hi - lo || 1
  const x = i => L + (i * (W - L - R)) / (points.length - 1)
  const y = v => H - B - ((v - lo) * (H - T - B)) / span
  const path = points.map((p, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(p.v).toFixed(1)}`).join(' ')
  const grid = [0, 0.5, 1].map(f => { const v = lo + f * span; return `<line x1="${L}" x2="${W - R}" y1="${y(v)}" y2="${y(v)}" stroke="rgba(255,255,255,.06)"/><text x="${W - R + 6}" y="${y(v) + 4}" fill="#6d7581" font-size="11">${compact(Math.round(v))}</text>` }).join('')
  const last = points.at(-1)
  const mid = Math.floor((points.length - 1) / 2)
  return `<svg viewBox="0 0 ${W} ${H}" direction="ltr" font-family="Vazirmatn, sans-serif" role="img" aria-label="نمودار رشد فالوور؛ زمان از چپ به راست"><defs><linearGradient id="lg" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stop-color="#ff6b1a" stop-opacity=".22"/><stop offset="1" stop-color="#ff6b1a" stop-opacity="0"/></linearGradient></defs>
    ${grid}<path d="${path} L${x(points.length - 1)},${H - B} L${L},${H - B} Z" fill="url(#lg)"/><path d="${path}" fill="none" stroke="#ff8533" stroke-width="2" stroke-linejoin="round" vector-effect="non-scaling-stroke"/>
    <circle cx="${x(points.length - 1)}" cy="${y(last.v)}" r="4" fill="#ff8533" stroke="#101216" stroke-width="2"/>
    <text x="${L}" y="${H - 5}" fill="#6d7581" font-size="11">${esc(points[0].l)}</text>
    ${points.length > 4 ? `<text x="${x(mid)}" y="${H - 5}" text-anchor="middle" fill="#6d7581" font-size="11">${esc(points[mid].l)}</text>` : ''}
    <text x="${x(points.length - 1)}" y="${H - 5}" text-anchor="end" fill="#6d7581" font-size="11">${esc(last.l)}</text>
    ${points.map((p, i) => `<circle cx="${x(i)}" cy="${y(p.v)}" r="7" fill="transparent"><title>${esc(p.l)}: ${fa(p.v)}</title></circle>`).join('')}</svg>`
}

function barChart(bars) {
  const W = 600, H = 200, B = 30, T = 18
  if (!bars.length) return '<div class="empty">دادهٔ کافی نیست</div>'
  const hi = Math.max(...bars.map(b => b.v), 1)
  const bw = (W - 20) / bars.length
  const top = bars.reduce((m, b) => (b.v > m.v ? b : m), bars[0])
  return `<svg viewBox="0 0 ${W} ${H}" direction="ltr" font-family="Vazirmatn, sans-serif" role="img" aria-label="ریچ آخرین پست‌ها؛ تازه‌ترین در راست">${bars.map((b, i) => {
    const h = Math.max(2, ((H - B - T) * b.v) / hi), x = 10 + i * bw + bw * 0.18, w = bw * 0.64, y = H - B - h
    const fill = b === top ? '#ff6b1a' : b.outlier ? '#a4542a' : b.under ? '#4a2a30' : '#3a3f49'
    return `<g><rect x="${x}" y="${y}" width="${w}" height="${h}" rx="4" fill="${fill}"><title>${esc(b.l)}: ${fa(b.v)}</title></rect>
      <text x="${x + w / 2}" y="${y - 5}" text-anchor="middle" fill="#a4abb6" font-size="9.5">${compact(b.v)}</text>
      <text x="${x + w / 2}" y="${H - 12}" text-anchor="middle" fill="#6d7581" font-size="10" font-family="JetBrains Mono, monospace">${esc(b.l)}</text></g>`
  }).join('')}</svg>`
}

const rowOfCode = c => c ? S.data.rows.find(r => r.code.toUpperCase() === String(c).toUpperCase() && r.series === 's3') ?? S.data.rows.find(r => r.code.toUpperCase() === String(c).toUpperCase()) : null
const ratioTxt = r => (r === null || r === undefined ? '—' : `${r.toLocaleString(LOC, { minimumFractionDigits: 1, maximumFractionDigits: 1 })}×`)
const ratioCls = p => (p.ratio === null || p.ratio === undefined ? 'lo' : p.outlier || p.ratio >= 2 ? 'hi' : p.under || p.ratio < 0.7 ? 'lo' : '')
const postFlag = p => p.outlier ? `<span class="outlier" title="بالاتر از میانهٔ گروه به‌شکل معنادار (قاعدهٔ لگاریتمی، ≥ ۲×)">${I('star', 11)}اوتلایر</span>` : p.under ? `<span class="outlier under" title="پایین‌تر از میانهٔ گروه به‌شکل معنادار (≤ ۰٫۵×)">${I('trend-down', 11)}زیر میانه</span>` : ''
const prefixOf = c => (String(c ?? '').toUpperCase().match(/^[A-Z]+/) ?? [''])[0]

function postFilters(posts) {
  const counts = {}
  for (const p of posts) { const r = rowOfCode(p.code); if (r?.series === 's2') continue; const k = prefixOf(p.code); if (k) counts[k] = (counts[k] ?? 0) + 1 }
  const out = [['all', 'همه', posts.length]]
  Object.entries(counts).filter(([, n]) => n >= 2).sort((a, b) => b[1] - a[1]).forEach(([k, n]) => out.push([`p:${k}`, k, n]))
  const collab = posts.filter(p => p.collab === true).length
  if (collab) out.push(['collab', 'کولب', collab])
  const s2 = posts.filter(p => rowOfCode(p.code)?.series === 's2').length
  if (s2) out.push(['s2', 'سری ۱', s2])
  return out
}
const postMatch = f => p => f === 'all' ? true : f === 'collab' ? p.collab === true : f === 's2' ? rowOfCode(p.code)?.series === 's2' : f.startsWith('p:') ? prefixOf(p.code) === f.slice(2) && rowOfCode(p.code)?.series !== 's2' : true
const POST_SORT = {
  post: p => p.code ?? '', date: p => p.publishedAt, reach: p => p.reach, ratio: p => p.ratio, views: p => p.views,
  shares: p => p.shares, saves: p => p.saves, watch: p => p.avgWatch, skip: p => p.skipRate,
}

function insightItems(posts) {
  const now = Date.now()
  const recent = posts.filter(p => now - tsDate(p.publishedAt) <= 30 * 864e5)
  const pool = recent.length ? recent : posts
  const out = pool.filter(p => p.outlier).sort((a, b) => b.ratio - a.ratio)
  const under = pool.filter(p => p.under).sort((a, b) => a.ratio - b.ratio)
  const items = []
  for (const p of out.slice(0, 3)) {
    const r = rowOfCode(p.code)
    const hook = r?.hook ? ` هوک: «${esc(r.hook.replace(/^«|»?\s*\(.*\)\s*$|»$/g, ''))}»` : ''
    items.push(`<b class="code">${esc(p.code ?? '—')}</b>${r ? ` ${esc(r.topic)}` : ''}: <b class="num">${ratioTxt(p.ratio)}</b> میانهٔ گروهش، ریچ <span class="num">${fa(p.reach)}</span>${p.shares ? `، <span class="num">${fa(p.shares)}</span> اشتراک` : ''}.${hook}${r?.family ? ` <span class="t3">(${esc(r.family)})</span>` : ''}`)
  }
  if (under.length) items.push(`زیر میانه به‌شکل معنادار: ${under.slice(0, 5).map(p => `<b class="code">${esc(p.code ?? '—')}</b> <span class="num">${ratioTxt(p.ratio)}</span>`).join('، ')}.`)
  return { items, span: recent.length ? '۳۰ روز اخیر' : 'همهٔ پست‌های جدول', nOut: out.length, nUnder: under.length }
}

function renderInsights(d) {
  const acc = S.folRange === '30' ? d.account.filter(p => Date.now() - Date.parse(`${p.date}T12:00:00`) <= 30 * 864e5) : d.account
  const followers = acc.map(p => ({ l: new Date(`${p.date}T12:00:00`).toLocaleDateString(G, { day: 'numeric', month: 'short' }), v: p.followers }))
  const fFirst = acc[0], fLast = acc.at(-1)
  const recent = d.posts.filter(p => p.reach !== null).slice(0, 12).reverse().map(p => ({ l: p.code ?? p.publishedAt.slice(5, 10), v: p.reach, outlier: p.outlier, under: p.under }))
  const filters = postFilters(d.posts)
  if (!filters.some(f => f[0] === S.postFilter)) S.postFilter = 'all'
  const list = d.posts.filter(postMatch(S.postFilter))
  const { key, dir } = POST_SORT[S.postSort.key] ? S.postSort : { key: 'date', dir: -1 }
  const get = POST_SORT[key]
  const sorted = [...list].sort((a, b) => {
    const va = get(a), vb = get(b)
    if (va === null || va === undefined) return vb === null || vb === undefined ? 0 : 1
    if (vb === null || vb === undefined) return -1
    return (typeof va === 'number' ? va - vb : String(va).localeCompare(String(vb))) * dir
  })
  const pth = (k, label, cls = '') => `<th class="sortable ${cls}" data-psort="${k}" tabindex="0" aria-sort="${key === k ? (dir > 0 ? 'ascending' : 'descending') : 'none'}">${label}${sortIcon(key === k, dir)}</th>`
  const groups = [...new Set(d.posts.map(p => p.baselineGroup).filter(Boolean))]
  const collabMatched = groups.some(g => /کولب/.test(g))
  const postRows = sorted.map(p => {
    const r = rowOfCode(p.code)
    const title = r?.topic ?? (p.hookText && p.hookText !== '-' ? p.hookText : '')
    return `<tr ${r ? `data-detail="${esc(r.code)}" data-series="${r.series}"` : ''}>
    <td><div class="post">${r?.thumb ? `<img src="${media(r.thumb)}" alt="" loading="lazy" />` : '<span class="ph"></span>'}<div style="min-width:0"><div class="tt">${esc(title || (p.type === 'CAROUSEL_ALBUM' ? 'کاروسل' : 'پست'))}</div><div class="row" style="gap:6px;flex-wrap:wrap">${p.code ? code(p.code) : ''}${p.type === 'CAROUSEL_ALBUM' ? '<span class="pill xs">کاروسل</span>' : ''}${postFlag(p)}${p.collab === true ? '<span class="pill xs" title="طبق یادداشت انتشار در تقویم">کولب</span>' : ''}</div></div></div></td>
    <td class="t2">${tsDate(p.publishedAt).toLocaleDateString(G, { day: 'numeric', month: 'short' })}<span class="sub-n">${esc(cp(p.checkpoint))} · ${fa(Math.round(p.ageDays * 10) / 10)} روز</span></td>
    <td class="n num" style="font-weight:600">${fa(p.reach)}</td>
    <td class="n" title="${p.baseline ? `میانهٔ ${fa(p.peers)} پست هم‌گروه: ${fa(p.baseline)} · ${esc(p.baselineGroup ?? '')}` : `هم‌گروه کافی نیست (${fa(p.peers)} پست)`}"><span class="ratio ${ratioCls(p)}">${ratioTxt(p.ratio)}</span></td>
    <td class="n num t2 opt">${compact(p.views)}</td>
    <td class="n num t2">${fa(p.shares)}<span class="sub-n">${pct(p.sharePerReach, 2)}</span></td>
    <td class="n num t2 opt">${fa(p.saves)}<span class="sub-n">${pct(p.savePerReach, 2)}</span></td>
    <td class="n num t2 opt">${p.avgWatch === null || p.avgWatch === undefined ? '—' : `${fa(p.avgWatch)} ث`}</td>
    <td class="n num t2 opt">${p.skipRate === null || p.skipRate === undefined ? '—' : `${fa(p.skipRate)}٪`}</td>
    <td>${p.permalink ? `<a class="btn icon sm ghost" href="${esc(p.permalink)}" target="_blank" rel="noopener" aria-label="باز کردن پست در اینستاگرام">${I('external', 14)}</a>` : ''}</td></tr>`
  }).join('')
  const ytRows = d.yt.slice(0, 12).map(v => `<tr><td class="wrap">${esc(v.title.replace(/#\S+/g, ''))}</td><td>${v.format === 'short' ? 'شورت' : 'بلند'}</td>
    <td class="num">${new Date(v.publishedAt).toLocaleDateString(G, { day: 'numeric', month: 'short' })}</td><td class="n">${fa(v.views)}</td><td class="n">${fa(v.likes)}</td><td class="n">${v.viewsPerDay === null ? '—' : fa(v.viewsPerDay)}</td>
    <td><a class="btn icon sm ghost" href="https://youtu.be/${esc(v.videoId)}" target="_blank" rel="noopener" aria-label="باز کردن در یوتیوب">${I('external', 14)}</a></td></tr>`).join('')
  const reps = d.reports
  const ins = insightItems(d.posts)
  const fDelta = fFirst && fLast ? fLast.followers - fFirst.followers : null
  $('#insights').innerHTML = `
    <div id="signals-root"></div>
    <div class="ins-actions">
      ${split(`<button type="button" class="btn" data-act="snapshot-ig">${I('instagram', 15)}اسنپ‌شات تازهٔ اینستاگرام</button>`, 'snapshot-ig')}
      ${split(`<button type="button" class="btn" data-act="snapshot-yt">${I('youtube', 15)}اسنپ‌شات یوتیوب</button>`, 'snapshot-yt')}
      ${split(`<button type="button" class="btn" data-act="weekly">${I('compass', 15)}مرور هفتگی</button>`, 'weekly')}
      <span class="grow"></span><span class="t3" style="font-size:12px">آخرین اسنپ‌شات اینستاگرام ${faDate(d.kpi.lastIgSnap)} · یوتیوب ${faDate(d.kpi.lastYtSnap)}</span>
    </div>
    <div class="an-top">
      <section class="card insight" aria-labelledby="ins-h">
        <div class="sec-h">${I('bulb', 18, 'acc')}<h2 id="ins-h">چه چیزی جواب داد</h2><span class="grow"></span><span class="t3" style="font-size:11.5px">${ins.span} · ${fa(ins.nOut)} اوتلایر · ${fa(ins.nUnder)} زیر میانه</span></div>
        ${ins.items.length ? `<ol>${ins.items.map(x => `<li><span>${x}</span></li>`).join('')}</ol>` : '<div class="empty">در این بازه پستی به‌شکل معنادار بالا یا پایین میانه نبود.</div>'}
        <hr class="divider" />
        <div class="row" style="flex-wrap:wrap"><button type="button" class="btn sm" data-chat="1">${I('chat', 15)}بپرس از مشاور</button><button type="button" class="btn sm ghost" data-open="Series 1/INSTAGRAM_KNOWLEDGE.md">${I('file', 15)}INSTAGRAM_KNOWLEDGE.md</button></div>
      </section>
      <section class="card chart-card" aria-labelledby="fol-h">
        <div class="sec-h"><span style="color:var(--ig);display:inline-flex">${I('instagram', 18)}</span><h2 id="fol-h">رشد فالوور</h2><span class="grow"></span>
          <div class="chips" role="group" aria-label="بازه">${[['30', '۳۰ روز'], ['all', 'همه']].map(([v, l]) => `<button type="button" data-folrange="${v}" aria-pressed="${S.folRange === v}">${l}</button>`).join('')}</div>
        </div>
        <div class="chart-legend"><span class="big num">${fa(fLast?.followers)}</span>${fDelta !== null ? `<span class="delta ${fDelta >= 0 ? 'up' : 'down'}">${fDelta >= 0 ? '+' : '−'}${fa(Math.abs(fDelta))}</span><span class="t3" style="font-size:12px">از ${faDate(fFirst.date)}</span>` : ''}</div>
        ${lineChart(followers)}
      </section>
    </div>
    <section class="card" aria-labelledby="posts-h">
      <div class="sec-h">${I('chart', 18)}<h2 id="posts-h">پست‌های اینستاگرام</h2><span class="count num">${fa(list.length)}</span><span class="grow"></span>
        <div class="chips" role="group" aria-label="فیلتر سری">${filters.map(([v, l, n]) => `<button type="button" data-pfilter="${esc(v)}" aria-pressed="${S.postFilter === v}">${esc(l)}<span class="n">${fa(n)}</span></button>`).join('')}</div>
      </div>
      <div class="baseline">${I('info', 14)}<span>«× میانه» = ریچ پست تقسیم بر میانهٔ ریچ پست‌های هم‌گروه. گروه‌ها: ${groups.map(g => `<bdi class="pill xs">${esc(g)}</bdi>`).join(' ') || '—'}${collabMatched ? '' : '؛ مقایسه هم‌وضعیتِ کولب نیست، چون وضعیت کولب بیشتر پست‌ها ثبت نشده'}. اوتلایر یعنی بالاتر از میانه با قاعدهٔ لگاریتمی (میانه + ۱٫۵ برابر پراکندگی) و دست‌کم ۲×؛ «زیر میانه» برعکسش با حداکثر ۰٫۵×. آخرین اسنپ‌شات هر پست.</span></div>
      <div class="tbl-wrap"><table class="tbl">
        <thead><tr>${pth('post', 'پست')}${pth('date', 'تاریخ')}${pth('reach', 'ریچ', 'n')}${pth('ratio', '× میانه', 'n')}${pth('views', 'ویو', 'n opt')}${pth('shares', 'اشتراک', 'n')}${pth('saves', 'ذخیره', 'n opt')}${pth('watch', 'تماشا', 'n opt')}${pth('skip', 'اسکیپ', 'n opt')}<th><span class="sr">لینک</span></th></tr></thead>
        <tbody>${postRows || '<tr><td colspan="10"><div class="empty">پستی با این فیلتر نیست</div></td></tr>'}</tbody>
      </table></div>
    </section>
    <div class="an-grid">
      <section class="card chart-card"><div class="sec-h">${I('chart', 18)}<h2 class="h-sm">ریچ آخرین پست‌ها</h2><span class="sub">آخرین اسنپ‌شات هر پست · بیشترین نارنجی · تازه‌ترین در راست</span></div>${barChart(recent)}</section>
      <section class="card"><div class="sec-h"><span style="color:var(--yt);display:inline-flex">${I('youtube', 18)}</span><h2 class="h-sm">یوتیوب، آخرین ویدیوهای عمومی</h2><span class="sub">مشترک ${fa(d.kpi.ytSubs)} · ${compact(d.kpi.ytViews)} ویوی کل</span></div>
        <div class="tbl-wrap"><table class="tbl"><thead><tr><th>ویدیو</th><th>قالب</th><th>انتشار</th><th class="n">ویو</th><th class="n">لایک</th><th class="n">ویو/روز</th><th><span class="sr">لینک</span></th></tr></thead><tbody>${ytRows}</tbody></table></div></section>
    </div>
    <section class="card" style="margin-top:var(--sp-5)">
      <div class="sec-h">${I('file', 18)}<h2 class="h-sm">گزارش‌ها</h2><span class="grow"></span>
        <select class="input" id="report-pick" aria-label="انتخاب گزارش"><option value="">انتخاب گزارش…</option>
          <optgroup label="اینستاگرام">${reps.filter(r => r.kind === 'ig').map(r => `<option value="ig:${esc(r.name)}" ${S.report?.key === `ig:${r.name}` ? 'selected' : ''}>${esc(r.name)}</option>`).join('')}</optgroup>
          <optgroup label="یوتیوب">${reps.filter(r => r.kind === 'yt').map(r => `<option value="yt:${esc(r.name)}" ${S.report?.key === `yt:${r.name}` ? 'selected' : ''}>${esc(r.name)}</option>`).join('')}</optgroup>
        </select>
        ${S.report ? '<button type="button" class="btn ghost sm" id="report-close">بستن</button>' : ''}
      </div>
      ${S.report ? `<div class="report md">${md(S.report.text)}</div>` : `<div class="t3" style="font-size:12.5px">${fa(reps.length)} گزارش اسنپ‌شات و مرور هفتگی.</div>`}
    </section>`
  window.Signals?.mount()
}

// ——— sources ———
const SRC_ICON = k => (/ویدیو/.test(k) ? 'video' : /صدا/.test(k) ? 'headphones' : /لینک|وب/.test(k) ? 'link' : /متن/.test(k) ? 'list' : 'file')
const srcPick = () => (S.srcPick ??= new Set())
/** Categories in table order, the uncategorised group last. */
function srcGroups(list) {
  const m = new Map()
  for (const s of list) { const c = s.category || ''; m.has(c) ? m.get(c).push(s) : m.set(c, [s]) }
  return [...m].map(([name, items]) => ({ name, items })).sort((a, b) => !a.name - !b.name)
}
const srcCard = (d, s3) => s => {
      const i = d.sources.indexOf(s)
      const prefix = s.code.replace(/\d+$/, '').toUpperCase()
      const used = prefix ? s3.filter(r => r.code.toUpperCase().startsWith(prefix) && !/^KC/.test(r.code) === !/^KC/.test(prefix)).length : 0
      const isUrl = /^https?:\/\//.test(s.path)
      const cats = srcGroups(d.sources).map(g => g.name).filter(Boolean)
      return `<article class="src${srcPick().has(s.code) ? ' on' : ''}" id="src-${esc(s.code)}"><header><input type="checkbox" class="src-tick" data-srcpick="${esc(s.code)}" ${srcPick().has(s.code) ? 'checked' : ''} aria-label="انتخاب منبع ${esc(s.code)}" /><span class="kind">${I(SRC_ICON(s.kind), 16)}</span>${code(s.code)}<span class="pill">${esc(s.kind)}</span><span class="grow"></span>
          ${isUrl ? `<a class="btn icon sm ghost" href="${esc(s.path)}" target="_blank" rel="noopener" aria-label="باز کردن لینک" title="باز کردن">${I('external', 15)}</a>` : `<button type="button" class="btn icon sm ghost" data-open="${esc(s.path)}" aria-label="باز کردن در Finder" title="باز کردن">${I('folder', 15)}</button>`}</header>
        <h3>${esc(s.title)}</h3>
        ${s.note && s.note !== '—' ? `<p title="${esc(s.note)}">${esc(s.note)}</p>` : ''}
        <div class="path" title="${esc(s.path)}">${esc(s.path)}</div>
        ${used ? `<div class="t3" style="font-size:11.5px">${fa(used)} ردیف با پیشوند ${code(prefix)} در سری ۲</div>` : ''}
        <label class="src-cat">${I('tag', 13)}<select class="input" data-srccat="${esc(s.code)}" aria-label="دستهٔ منبع ${esc(s.code)}">
          <option value="" ${s.category ? '' : 'selected'}>بدون دسته</option>${cats.map(c => `<option value="${esc(c)}" ${c === s.category ? 'selected' : ''}>${esc(c)}</option>`).join('')}<option value="+new">+ دستهٔ تازه…</option></select></label>
        <div class="src-actions">${split(`<button type="button" class="btn sm" data-act="expand" data-source="${i}">${I('sparkles', 14)}ردیف تازه از این منبع</button>`, 'expand')}
        <button type="button" class="btn ghost sm danger src-del" data-srcdel="${esc(s.code)}" aria-label="حذف منبع ${esc(s.code)}">${I('trash', 14)}حذف</button></div>
        ${S.srcDel?.code === s.code ? srcDelPanel(S.srcDel, prefix, used) : ''}</article>`
}

function renderSources(d) {
  const pick = srcPick()
  for (const c of [...pick]) if (!d.sources.some(s => s.code === c)) pick.delete(c)
  const groups = srcGroups(d.sources)
  if (S.srcCat != null && !groups.some(g => g.name === S.srcCat)) S.srcCat = null
  const card = srcCard(d, d.rows.filter(r => r.series === 's3'))
  const loose = d.sources.filter(s => !s.category).length
  $('#src-count').textContent = fa(d.sources.length)
  $('#src-auto').innerHTML = S.srcAuto
    ? '<span class="spin"></span> هایکو در حال دسته‌بندی…'
    : `${I('sparkles', 15)}دسته‌بندی با Haiku 5.5${loose ? ` <span class="n">${fa(loose)}</span>` : ''}`
  $('#src-auto').disabled = !!S.srcAuto || !loose
  $('#src-auto').title = loose ? `${fa(loose)} منبع بدون دسته را هایکو دسته‌بندی می‌کند؛ دسته‌های موجود عوض نمی‌شوند` : 'همهٔ منابع دسته دارند'
  $('#src-cats').innerHTML = groups.length > 1 || groups[0]?.name
    ? [{ key: null, label: 'همه', n: d.sources.length }, ...groups.map(g => ({ key: g.name, label: g.name || 'بدون دسته', n: g.items.length }))]
      .map(c => `<button type="button" data-srcfilter="${c.key === null ? '*' : esc(c.key)}" aria-pressed="${(S.srcCat ?? null) === c.key}">${esc(c.label)} <span class="n">${fa(c.n)}</span></button>`).join('')
    : ''
  $('#sources').innerHTML = d.sources.length
    ? groups.filter(g => S.srcCat == null || g.name === S.srcCat).map(g => {
      const n = g.items.filter(s => pick.has(s.code)).length
      return `<section class="src-group"><label class="src-ghead"><input type="checkbox" class="src-tick" data-srcgroup="${esc(g.name)}" ${n === g.items.length ? 'checked' : ''} ${n && n < g.items.length ? 'data-some' : ''} /><b>${esc(g.name || 'بدون دسته')}</b><span class="count num">${fa(g.items.length)}</span>${n ? `<span class="t3">${fa(n)} انتخاب</span>` : ''}</label>
        <div class="src-grid">${g.items.map(card).join('')}</div></section>`
    }).join('')
    : '<div class="empty">هنوز منبعی ثبت نشده</div>'
  $$('#sources [data-some]').forEach(x => { x.indeterminate = true })
  $('#src-bulk').hidden = !pick.size
  $('#src-bulk-n').textContent = `${fa(pick.size)} منبع انتخاب شده`
  $('#src-catlist').innerHTML = groups.filter(g => g.name).map(g => `<option value="${esc(g.name)}"></option>`).join('')
}

async function postSrc(path, body) {
  const res = await fetch(path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
  const out = await res.json()
  if (!res.ok) throw new Error(out.error)
  return out
}
async function setSrcCategory(codes, category) {
  try {
    const r = await postSrc('/api/sources/category', { codes, category })
    for (const s of S.data.sources) if (r.codes.includes(s.code)) s.category = r.category
    toast(r.category ? `به «${r.category}» رفت` : 'از دسته بیرون آمد', r.codes.join('، '), 'ok')
    renderSources(S.data)
    return true
  } catch (err) {
    toast('دسته عوض نشد', String(err.message ?? err), 'err')
    renderSources(S.data)
    return false
  }
}
async function autoCategory() {
  if (S.srcAuto) return
  S.srcAuto = true
  renderSources(S.data)
  try {
    const r = await postSrc('/api/sources/auto-category', {})
    for (const a of r.assigned) { const s = S.data.sources.find(x => x.code === a.code); if (s) s.category = a.category }
    toast(`${fa(r.assigned.length)} منبع دسته‌بندی شد`, [r.created.length ? `دستهٔ تازه: ${r.created.join('، ')}` : '', r.skipped.length ? `بی‌جواب ماند: ${r.skipped.join('، ')}` : ''].filter(Boolean).join(' · '), 'ok')
  } catch (err) { toast('دسته‌بندی نشد', String(err.message ?? err), 'err') }
  S.srcAuto = false
  renderSources(S.data)
}
/** Ticks and category menus of the sources tab; true when the change was ours. */
function onSourceChange(el) {
  const pick = srcPick()
  if (el.dataset.srcpick) {
    el.checked ? pick.add(el.dataset.srcpick) : pick.delete(el.dataset.srcpick)
  } else if (el.dataset.srcgroup !== undefined) {
    for (const s of S.data.sources) if ((s.category || '') === el.dataset.srcgroup) el.checked ? pick.add(s.code) : pick.delete(s.code)
  } else if (el.dataset.srccat) {
    if (el.value !== '+new') { setSrcCategory([el.dataset.srccat], el.value); return true }
    pick.clear(); pick.add(el.dataset.srccat)
    renderSources(S.data)
    $('#src-newcat').focus()
    return true
  } else return false
  renderSources(S.data)
  return true
}

function srcDelPanel(p, prefix, used) {
  if (!p.impact) return '<div class="src-del-panel t3"><span class="spin"></span> در حال بررسی…</div>'
  const { impact: m } = p
  const mb = m.size >= 1048576 ? `${fa(Math.round(m.size / 1048576))} مگابایت` : `${fa(Math.max(1, Math.round(m.size / 1024)))} کیلوبایت`
  return `<div class="src-del-panel" role="group" aria-label="تأیید حذف منبع ${esc(p.code)}">
    <b>${esc(p.code)} از فهرست منابع حذف شود؟</b>
    ${used ? `<div class="src-del-warn">${fa(used)} ردیف با پیشوند ${code(prefix)} در سری ۲ هست؛ آن ردیف‌ها دست نمی‌خورند.</div>` : ''}
    ${m.canTrash
      ? `<label class="src-del-trash"><input type="checkbox" id="src-del-trash" ${p.trash ? 'checked' : ''} /> فایل‌ها هم به سطل زبالهٔ مک بروند (${mb})</label>`
      : `<div class="t3">${esc(m.reason)}</div>`}
    <div class="src-actions">
      <button type="button" class="btn sm danger" data-srcdelgo="${esc(p.code)}" ${p.busy ? 'disabled' : ''}>${p.busy ? '<span class="spin"></span> در حال حذف…' : p.trash ? 'حذف و انتقال فایل‌ها' : 'حذف از فهرست'}</button>
      <button type="button" class="btn ghost sm" data-srcdelno="1">انصراف</button>
    </div></div>`
}

async function deleteSourceFlow(t) {
  if (t.dataset.srcdelno) { S.srcDel = null; return renderSources(S.data) }
  if (t.dataset.srcdel) {
    const c = t.dataset.srcdel
    if (S.srcDel?.code === c) { S.srcDel = null; return renderSources(S.data) }
    S.srcDel = { code: c, trash: false, impact: null }
    renderSources(S.data)
    try {
      const res = await fetch(`/api/sources/impact?code=${encodeURIComponent(c)}`)
      const body = await res.json()
      if (!res.ok) throw new Error(body.error)
      if (S.srcDel?.code === c) S.srcDel.impact = body
    } catch (err) {
      if (S.srcDel?.code === c) S.srcDel = null
      toast('بررسی منبع نشد', String(err.message ?? err), 'err')
    }
    return renderSources(S.data)
  }
  const p = S.srcDel
  if (!p || p.busy || p.code !== t.dataset.srcdelgo) return
  p.busy = true
  renderSources(S.data)
  try {
    const res = await fetch('/api/sources/delete', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ code: p.code, trash: p.trash }) })
    const body = await res.json()
    if (!res.ok) throw new Error(body.error)
    S.srcDel = null
    S.data.sources = S.data.sources.filter(x => x.code !== p.code)
    toast('منبع حذف شد', body.trashed ? `${p.code}: فایل‌ها در سطل زبالهٔ مک‌اند` : `${p.code}: فقط از فهرست برداشته شد`, 'ok')
  } catch (err) {
    p.busy = false
    toast('منبع حذف نشد', String(err.message ?? err), 'err')
  }
  renderSources(S.data)
}

// ——— recording sheets: one script per person, ready to copy and send ———
const sheetCard = s => {
  const open = S.sheetOpen?.has(s.id)
  return `<div class="sheet">
    <div class="sheet-top"><b>${esc(s.person)}</b>${s.locked ? `<span class="t3" title="این نفر ضبط کرده و با جایگزینی عوض نمی‌شود">${I('lock', 13)}</span>` : ''}${s.role ? `<span class="t3">${esc(s.role)}</span>` : ''}${s.status ? `<span class="badge series">${esc(s.status)}</span>` : ''}<span class="t3 sheet-len">حدود ${fa(s.seconds)} ثانیه</span></div>
    <div class="sheet-actions">
      <button type="button" class="btn sm copy" data-copysheet="${esc(s.id)}">${I('copy', 14)}<span>کپی اسکریپت</span></button>
      <button type="button" class="btn ghost sm" data-viewsheet="${esc(s.id)}" aria-expanded="${open ? 'true' : 'false'}">${I('eye', 14)}${open ? 'بستن متن' : 'دیدن متن'}</button>
      <button type="button" class="btn ghost sm" data-open="${esc(s.path)}">${I('folder', 14)}فایل</button>
    </div>
    ${open ? `<div class="sheet-text">${esc(s.text)}</div>` : ''}
  </div>`
}

const castBox = casts => casts.length ? `<div class="casts">${casts.map(c => `<div class="cast"><span class="cast-series">${I('users', 14)}گوینده‌های ${code(c.series)}</span>${c.roles.map(r => {
  const key = `${c.path}#${r.id}`
  return S.castEdit === key
    ? `<form class="cast-form" data-castform data-path="${esc(c.path)}" data-role="${esc(r.id)}"><input class="input" name="name" value="${esc(r.name)}" aria-label="نام جایگزین ${esc(r.label)}" required maxlength="60"><button class="btn primary sm" type="submit">ثبت</button><button class="btn ghost sm" type="button" data-castedit="">انصراف</button></form>`
    : `<span class="cast-role">${r.label ? `<span class="t3">${esc(r.label)}:</span> ` : ''}<b>${esc(r.name)}</b><button type="button" class="btn ghost sm" data-castedit="${esc(key)}">${I('swap', 13)}جایگزینی</button></span>`
}).join('')}</div>`).join('')}</div>` : ''

function renderRecordings(d) {
  const all = d.recordings ?? []
  const live = all.filter(s => !s.archived), old = all.filter(s => s.archived)
  if (!old.length) S.sheetArchive = false
  const showArc = S.sheetArchive
  const sheets = showArc ? old : live
  const videos = [...new Set(sheets.map(s => s.video))]
  if (showArc) videos.sort((a, b) => (sheets.find(s => s.video === b).archived).localeCompare(sheets.find(s => s.video === a).archived))
  const casts = showArc ? '' : castBox(d.casts ?? [])
  const bar = old.length
    ? `<div class="sheet-bar">${showArc
      ? `<button type="button" class="btn ghost sm" data-sheetarc="0">${I('chevron-right', 14)}برگشت به اسکریپت‌های فعال</button><span class="t3">آرشیو: ${fa(videos.length)} ویدیو</span>`
      : `<button type="button" class="btn ghost sm" data-sheetarc="1">${I('archive', 14)}آرشیو (${fa(new Set(old.map(s => s.video)).size)} ویدیو)</button>`}</div>`
    : ''
  $('#recordings').innerHTML = bar + casts + (sheets.length
    ? `${showArc ? '' : '<p class="t3 sheet-hint">هر کارت فقط متن همان نفر است، برای فرستادن به او. طرح توالی و تدوین پیش مدل می‌ماند. ویدیویی که ضبطش تمام شد را بایگانی کن.</p>'}${videos.map(v => {
      const row = rowOfCode(v)
      const when = showArc ? sheets.find(s => s.video === v).archived : ''
      return `<div class="sheet-group"><div class="sheet-video">${code(v)}${row ? ` <span>${esc(row.topic)}</span>` : ''}${when ? `<span class="t3">بایگانی ${esc(faDate(when))}</span>` : ''}<button type="button" class="btn ghost sm sheet-arc" data-archivevideo="${esc(v)}" data-on="${showArc ? '0' : '1'}">${showArc ? `${I('refresh', 14)}بازگرداندن` : `${I('archive', 14)}بایگانی`}</button></div><div class="sheets">${sheets.filter(s => s.video === v).map(sheetCard).join('')}</div></div>`
    }).join('')}`
    : `<div class="empty">${old.length ? 'همهٔ اسکریپت‌ها بایگانی شده‌اند' : 'هنوز اسکریپتی برای ضبط نداریم'}</div>`)
  const liveVideos = new Set(live.map(s => s.video)).size
  $('#rec-count').textContent = fa(live.length)
  $('#rec-meta').textContent = liveVideos ? `${fa(liveVideos)} ویدیو` : ''
}

async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text)
    return true
  } catch {
    const ta = document.createElement('textarea')
    ta.value = text
    ta.style.cssText = 'position:fixed;opacity:0'
    document.body.append(ta)
    ta.select()
    const ok = document.execCommand('copy')
    ta.remove()
    return ok
  }
}

// ——— markdown (small, safe) ———
function md(text) {
  const inline = s => esc(s)
    .replace(/`([^`]+)`/g, '<code>$1</code>')
    .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
    .replace(/\[([^\]]+)\]\((https?:[^)\s]+)\)/g, '<a href="$2" target="_blank" rel="noopener">$1</a>')
    .replace(/(^|[\s(])(https?:\/\/[^\s<)]+)/g, '$1<a href="$2" target="_blank" rel="noopener">$2</a>')
  const lines = String(text ?? '').split('\n')
  const out = []
  let i = 0
  while (i < lines.length) {
    const l = lines[i]
    if (/^\s*\|/.test(l) && /^\s*\|[\s:|-]+\|\s*$/.test(lines[i + 1] ?? '')) {
      const cells = r => r.trim().replace(/^\||\|$/g, '').split('|').map(c => inline(c.trim()))
      const head = cells(l)
      i += 2
      const body = []
      while (i < lines.length && /^\s*\|/.test(lines[i])) body.push(cells(lines[i++]))
      out.push(`<div class="tbl-wrap"><table><thead><tr>${head.map(h => `<th>${h}</th>`).join('')}</tr></thead><tbody>${body.map(r => `<tr>${r.map(c => `<td>${c}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`)
      continue
    }
    if (/^#{1,4}\s/.test(l)) { const n = l.match(/^#+/)[0].length; out.push(`<h${Math.min(n, 3)}>${inline(l.replace(/^#+\s*/, ''))}</h${Math.min(n, 3)}>`); i++; continue }
    if (/^\s*([-*]|\d+\.)\s/.test(l)) {
      const items = []
      while (i < lines.length && /^\s*([-*]|\d+\.)\s/.test(lines[i])) items.push(`<li>${inline(lines[i++].replace(/^\s*([-*]|\d+\.)\s/, ''))}</li>`)
      out.push(`<ul>${items.join('')}</ul>`)
      continue
    }
    if (/^```/.test(l)) { const buf = []; i++; while (i < lines.length && !/^```/.test(lines[i])) buf.push(esc(lines[i++])); i++; out.push(`<pre class="box" dir="ltr" style="overflow:auto"><code>${buf.join('\n')}</code></pre>`); continue }
    if (/^---+$/.test(l.trim())) { out.push('<hr class="divider">'); i++; continue }
    if (l.trim()) out.push(`<p>${inline(l)}</p>`)
    i++
  }
  return out.join('')
}

// ——— drawers ———
function openDrawer(id) {
  if (window.RunHistory?.isOpen()) window.RunHistory.close() // the history panel sits above drawers
  closePops()
  S.drawer = S.drawer?.type === id ? S.drawer : { type: id }
  $('#detail').classList.toggle('on', id === 'detail')
  $('#chat').classList.toggle('on', id === 'chat')
  $('#scrim').classList.add('on')
  if (id === 'chat') { renderChat(); setTimeout(() => $('#chat-input').focus(), 200) }
  else setTimeout(() => { if (!$('#detail').contains(document.activeElement)) $('#detail [data-close]')?.focus({ preventScroll: true }) }, 60)
}
function closeDrawer() {
  S.drawer = null
  $('#detail').classList.remove('on'); $('#chat').classList.remove('on'); $('#scrim').classList.remove('on')
  $$('#detail video').forEach(v => v.pause())
  S.lastFocus?.focus?.({ preventScroll: true })
}

async function showDetail(c, series) {
  S.drawer = { type: 'detail', code: c, series }
  openDrawer('detail')
  $('#detail-title').innerHTML = `${code(c)} <span class="t3">در حال خواندن…</span>`
  $('#detail-body').innerHTML = '<div class="empty"><span class="spin"></span></div>'
  $('#detail-foot').innerHTML = ''
  await refreshDetail()
}

async function refreshDetail() {
  const { code: c, series } = S.drawer ?? {}
  if (!c) return
  const res = await fetch(`/api/detail?code=${encodeURIComponent(c)}${series ? `&series=${series}` : ''}`)
  if (!res.ok) { $('#detail-body').innerHTML = '<div class="empty">این کد در تقویم پیدا نشد</div>'; return }
  const d = await res.json()
  if (S.drawer?.code !== c || S.drawer?.type !== 'detail') return
  const r = d.row
  const st = STATUS[r.status] ?? STATUS.unknown
  $('#detail-title').innerHTML = `${code(r.code)} <span style="overflow:hidden;text-overflow:ellipsis">${esc(r.topic)}</span>`
  const m = d.media
  const keepVideo = $('#detail-body video')?.getAttribute('src') === (m.video ? media(m.video) : '')
  const oldVideo = keepVideo ? $('#detail-body .media') : null
  const visual = m.video
    ? `<div class="media" id="detail-media"><video controls preload="metadata" playsinline ${m.cover ? `poster="${media(m.cover)}"` : ''} src="${media(m.video)}"></video></div>`
    : m.slides.length ? `<div class="media" data-zoom-group style="overflow-x:auto;justify-content:flex-start">${m.slides.map(s => `<img loading="lazy" src="${media(s)}" data-zoom="${media(s)}" class="zoomable" alt="" style="max-height:300px">`).join('')}</div>`
      : m.cover ? `<div class="media"><img src="${media(m.cover)}" data-zoom="${media(m.cover)}" class="zoomable" alt=""></div>` : ''
  const metrics = d.metrics.length
    ? `<div class="box"><h5>${I('chart', 14)}نتایج اسنپ‌شات‌ها</h5><div class="tbl-wrap"><table><thead><tr><th>تاریخ</th><th>نقطه</th><th class="n">ریچ</th><th class="n">ویو</th><th class="n">لایک</th><th class="n">اشتراک</th><th class="n">ذخیره</th><th class="n">اسکیپ</th><th class="n">اشتراک/ریچ</th></tr></thead><tbody>${d.metrics.map(p => `<tr><td class="num">${faDate(p.analysisDate)}</td><td class="t3">${esc(cp(p.checkpoint))} · ${fa(p.ageDays)} روز</td><td class="n">${compact(p.reach)}</td><td class="n">${compact(p.views)}</td><td class="n">${compact(p.likes)}</td><td class="n">${compact(p.shares)}</td><td class="n">${compact(p.saves)}</td><td class="n">${p.skipRate === null ? '—' : `${fa(p.skipRate)}٪`}</td><td class="n">${pct(p.sharePerReach, 2)}</td></tr>`).join('')}</tbody></table></div></div>`
    : ''
  const post = S.data.posts.find(p => p.code && p.code.toUpperCase() === r.code.toUpperCase())
  const files = d.files.filter(f => f.kind !== 'other' && f.kind !== 'audio').slice(0, 16)
  const fIcon = k => (k === 'video' ? 'video' : k === 'image' ? 'image' : k === 'dir' ? 'folder' : 'file')
  $('#detail-body').innerHTML = `
    <div class="row" style="flex-wrap:wrap;gap:6px"><span class="badge ${st.cls}">${st.label}</span><span class="badge series">${r.series === 's3' ? 'سری ۲' : 'سری ۱'}</span>${r.family ? `<span class="badge series">${esc(r.family)}</span>` : ''}${post ? `<span class="ratio ${ratioCls(post)}" title="${esc(post.baselineGroup ?? '')}">${ratioTxt(post.ratio)} میانه</span>${postFlag(post)}` : ''}</div>
    ${r.status !== 'published' ? msteps(r) : ''}
    ${keepVideo ? '<div id="keep-media"></div>' : visual}
    <dl class="kv">
      ${r.hook ? `<dt>هوک</dt><dd>${esc(r.hook)}</dd>` : ''}
      ${r.source ? `<dt>منبع</dt><dd>${esc(r.source)}</dd>` : ''}
      ${r.angle ? `<dt>زاویه</dt><dd>${esc(r.angle)}</dd>` : ''}
      ${r.teaser ? `<dt>تیزر پایان</dt><dd>${esc(r.teaser)}</dd>` : ''}
      <dt>تاریخ تولید</dt><dd>${r.producedIso ? faDate(r.producedIso) : '—'}</dd>
      <dt>تاریخ انتشار</dt><dd>${r.publishedIso ? faDate(r.publishedIso) : '—'}</dd>
      <dt>سرور رسانه</dt><dd>${cloudDot(r)} ${r.cloud?.state === 'ok' ? `روی سرور است · <a href="${esc(r.cloud.url)}" target="_blank" rel="noopener" dir="ltr">${esc(r.cloud.url.split('/').pop())}</a>` : r.cloud?.state === 'checking' ? 'در حال بررسی…' : 'روی سرور نیست'}</dd>
      <dt>پوشه</dt><dd>${r.folder ? `<bdi dir="ltr" class="t3" style="font-family:var(--mono);font-size:12px">${esc(r.folder)}</bdi>` : '—'}</dd>
    </dl>
    ${metrics}
    ${files.length ? `<div class="box"><h5>${I('folder', 14)}فایل‌ها</h5><div class="files">${files.map(f => `<button type="button" class="btn ghost sm" data-open="${esc(f.path)}">${I(fIcon(f.kind), 14)} <bdi dir="ltr">${esc(f.name)}</bdi></button>`).join('')}</div></div>` : ''}
    ${d.links.length ? `<div class="box"><h5>${I('cloud', 14)}لینک‌های سرور رسانه</h5>${d.links.map(l => `<div><a href="${esc(l)}" target="_blank" rel="noopener" dir="ltr" style="font-family:var(--mono);font-size:12px">${esc(l.split('/').pop())}</a></div>`).join('')}</div>` : ''}
    ${(S.data.recordings ?? []).some(s => s.video === r.code.toUpperCase()) ? `<div class="box"><h5>${I('mic', 14)}اسکریپت‌های ضبط</h5><div class="sheets">${S.data.recordings.filter(s => s.video === r.code.toUpperCase()).map(sheetCard).join('')}</div></div>` : ''}
    ${d.caption ? `<div class="box"><h5>${I('file', 14)}کپشن و متادیتا</h5><div class="caption md">${md(d.caption)}</div></div>` : ''}
    ${d.notes ? `<div class="box"><h5>${I('list', 14)}یادداشت‌های تقویم</h5><div class="md t2" style="font-size:12.5px">${md(d.notes)}</div></div>` : ''}`
  if (oldVideo) $('#keep-media').replaceWith(oldVideo)
  const run = liveRun(r.code)
  $('#detail-foot').innerHTML = [
    run ? `<button type="button" class="btn primary" data-run="${esc(run.id)}">${I('clock', 15)}فرایند در حال اجرا (${fa(run.progress?.percent ?? 0)}٪)</button>` : '',
    !run && r.status === 'idea' ? split(`<button type="button" class="btn primary" data-act="produce" data-code="${esc(r.code)}" data-series="${r.series}">${I('play', 15)}شروع تولید</button>`, 'produce') : '',
    !run && r.status === 'idea' && r.series === 's3' && r.folder && r.stage !== 'idea' ? split(`<button type="button" class="btn" data-act="polish" data-code="${esc(r.code)}" data-series="${r.series}" title="${r.sol ? 'Sol 6.2 یک بار بهتر کرده؛ دوباره اجرا می‌شود و نسخهٔ پشتیبان اول می‌ماند' : 'GPT Sol 6.2 هوک، ریتم و دعوت پایانی را با اسکیل‌های اینستاگرام بهتر می‌کند؛ Claude تغییرها را با قواعد چک می‌کند'}">${I('sparkles', 15)}${r.sol ? 'بهبود دوباره با Sol' : 'بهبود متن با Sol 6.2'}</button>`, 'polish') : '',
    !run && r.status === 'ready' ? split(`<button type="button" class="btn primary" data-act="publish" data-code="${esc(r.code)}" data-series="${r.series}">${I('send', 15)}انتشار</button>`, 'publish') : '',
    r.permalink ? `<a class="btn" href="${esc(r.permalink)}" target="_blank" rel="noopener">${I('instagram', 15)}پست اینستاگرام</a>` : '',
    r.folder ? `<button type="button" class="btn ghost" data-open="${esc(r.folder)}">${I('folder', 15)}پوشه</button>` : '',
    d.metaPath ? `<button type="button" class="btn ghost" data-open="${esc(d.metaPath)}">${I('file', 15)}متادیتا</button>` : '',
    r.status !== 'idea' && d.media?.video ? split(`<button type="button" class="btn" data-convert="${esc(r.code)}" data-series="${r.series}">${I('tv', 15)}نسخهٔ افقی</button>`, 'convert') : '',
  ].join('')
}

function showPreview(path, title, poster) {
  S.drawer = { type: 'preview' }
  openDrawer('detail')
  S.drawer = { type: 'preview' }
  $('#detail-title').innerHTML = title
  $('#detail-body').innerHTML = `<div class="media media-xl"><video controls autoplay playsinline preload="metadata" ${poster ? `poster="${media(poster)}"` : ''} src="${media(path)}"></video></div><div class="t3" style="font-size:12px;text-align:center"><bdi dir="ltr">${esc(path)}</bdi></div>`
  $('#detail-foot').innerHTML = `<button type="button" class="btn ghost" data-open="${esc(path)}">${I('video', 15)}باز کردن در QuickTime</button>`
}

function showEvent(e) {
  S.drawer = { type: 'event' }
  openDrawer('detail')
  S.drawer = { type: 'event' }
  $('#detail-title').textContent = e.title.slice(0, 80)
  $('#detail-body').innerHTML = `<div class="row"><span style="color:var(--${e.platform === 'yt' ? 'yt' : 'ig'});display:inline-flex">${I(e.platform === 'yt' ? 'youtube' : 'instagram', 22)}</span><b>${e.platform === 'yt' ? 'یوتیوب' : 'اینستاگرام'}</b>${e.kind === 'scheduled' ? '<span class="badge pos">زمان‌بندی‌شده</span>' : ''}</div>
    <dl class="kv"><dt>زمان</dt><dd>${tsDate(e.ts).toLocaleString(G, { dateStyle: 'medium', timeStyle: 'short' })}</dd>
    ${e.metric !== null && e.metric !== undefined ? `<dt>${esc(e.metricLabel)}</dt><dd>${fa(e.metric)}</dd>` : ''}<dt>عنوان</dt><dd>${esc(e.title)}</dd></dl>`
  $('#detail-foot').innerHTML = e.url ? `<a class="btn primary" href="${esc(e.url)}" target="_blank" rel="noopener">${I('external', 15)}باز کردن</a>` : ''
}

// ——— chat ———
function renderChat() {
  if (chatMode() === 'telegram' && window.Assist) return window.Assist.renderTg()
  const box = $('#msgs')
  box.innerHTML = S.chat.length
    ? S.chat.map(m => `<div class="msg ${m.role}"><div class="who">${m.role === 'user' ? 'تو' : 'مشاور'}</div><div class="md">${md(m.text)}</div></div>`).join('')
    : '<div class="empty">از مشاور بپرس؛ مثلاً «چرا دو پست آخر بهتر جواب دادند و چه چیزی را باید تکرار کرد؟»</div>'
  if (S.chatPending) box.insertAdjacentHTML('beforeend', '<div class="msg assistant"><div class="who">مشاور</div><span class="typing"><i></i><i></i><i></i></span></div>')
  box.scrollTop = box.scrollHeight
  $('#chat-send').disabled = chatMode() === 'chat' && !!S.chatPending
}

function chatMode() { return store.get('chatMode', 'chat') }

function renderChatMode() {
  const m = chatMode()
  $$('#chat-modes button').forEach(b => { b.classList.toggle('on', b.dataset.mode === m); b.setAttribute('aria-pressed', String(b.dataset.mode === m)) })
  $('#chat-opts').hidden = m === 'chat' || m === 'telegram'
  $('#tg-panel').hidden = m !== 'telegram'
  $('#tg-attach').hidden = m !== 'telegram'
  $('#chat-apply-wrap').hidden = m === 'telegram'
  $('#chat-title').textContent = m === 'telegram' ? 'دستیار تلگرام کانال' : 'گفتگو با مشاور استراتژی'
  $('#chat-note').textContent = m === 'telegram'
    ? 'دستیار پست می‌نویسد و کار ربات را پیشنهاد می‌دهد؛ هیچ ارسال، پین، ویرایش یا حذفی بدون زدن «اجرا» یا «ارسال» انجام نمی‌شود. همه در dashboard/.telegram/actions.jsonl ثبت می‌شوند.'
    : 'مشاور استراتژی، دانش اینستاگرام، تقویم و آخرین اسنپ‌شات را می‌بیند. خودش فایلی را تغییر نمی‌دهد؛ «اعمال» یک جلسهٔ تازه باز می‌کند که تغییر را با تأیید تو ثبت می‌کند.'
  $('#chat-format-wrap').hidden = m !== 'idea'
  $('#chat-sb').checked = store.get('chatStoryboard', false)
  $('#chat-input').placeholder = m === 'telegram' ? 'از دستیار تلگرام بخواه: «یک پست بنویس دربارهٔ…»، «پست ۶۵ را پین کن»… (Enter ارسال)'
    : m === 'chat' ? 'بپرس یا ایده بده… (Enter ارسال، Shift+Enter خط تازه)'
    : m === 'qa-next' ? 'اختیاری: موضوع یا جهتی که برای پرسش و پاسخ بعدی در ذهن داری…'
      : 'ایده‌ات را بنویس؛ مشاور زاویه، هوک، اسکریپت و سناریو پیشنهاد می‌دهد…'
  const chip = $('#chat-chip')
  if (chip) { chip.dataset.mchip = m === 'telegram' ? 'chat' : m; refreshChips() }
  if (m === 'telegram') { window.Assist?.tgMount(); if (S.drawer?.type === 'chat') renderChat() } else if (S.drawer?.type === 'chat') renderChat()
  $('#chat-send').innerHTML = m === 'chat' || m === 'telegram' ? `${I('send', 15)}ارسال` : m === 'qa-next' ? `${I('mic', 15)}طراحی پرسش و پاسخ` : `${I('bulb', 15)}پیشنهاد اسکریپت`
}

async function sendChat() {
  const input = $('#chat-input')
  const text = input.value.trim()
  const mode = chatMode()
  if (mode === 'telegram') return window.Assist?.sendTg()
  if (mode !== 'chat') {
    if (mode === 'idea' && !text) return toast('ایده‌ات را بنویس')
    if ((S.ideaFiles ?? []).some(f => !f.path)) return toast('صبر کن فایل‌ها بارگذاری شوند')
    await act(mode, { text, format: $('#chat-format').value, storyboard: $('#chat-sb').checked, files: (S.ideaFiles ?? []).map(f => f.path) }, $('#chat-send'))
    S.ideaFiles = []
    renderIdeaFiles()
    input.value = ''
    return
  }
  if (!text || S.chatPending) return
  S.chat.push({ role: 'user', text })
  store.set('chat', S.chat)
  input.value = ''
  try {
    const res = await fetch('/api/chat', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ messages: S.chat, model: S.modelOnce.chat }) })
    const body = await res.json()
    if (!res.ok) throw new Error(body.error)
    delete S.modelOnce.chat
    refreshChips()
    S.chatPending = body.id
    watchChat(body.id)
  } catch (err) {
    S.chat.push({ role: 'assistant', text: `خطا: ${err.message ?? err}` })
  }
  renderChat()
}

function watchChat(id) {
  setTimeout(async () => {
    if (S.chatPending !== id) return
    const r = await fetch(`/api/result?id=${encodeURIComponent(id)}`).then(x => x.json()).catch(() => null)
    if (r && r.ok !== undefined) return onChatResult(r)
    watchChat(id)
  }, 4000)
}

function onChatResult(r) {
  if (window.Assist?.onChatResult(r)) return
  if (S.chatPending !== r.id) return
  S.chatPending = null
  S.chat.push({ role: 'assistant', text: r.ok ? r.text : `جوابی نیامد: ${r.error ?? ''}` })
  store.set('chat', S.chat)
  if (S.drawer?.type === 'chat') renderChat()
  else toast('مشاور جواب داد', 'گفتگو را باز کن', 'ok')
}

// ——— runs (background processes: Claude Code headless or Antigravity (Neon, Hydrogen, Helium), runner.mjs) ———
const RUN_STATE = {
  starting: ['در حال شروع', 'live'], running: ['در حال اجرا', 'live'], paused: ['مکث', 'idea'],
  waiting: ['منتظر تو', 'pos'], done: ['تمام شد', 'ready'], stopped: ['متوقف شد', 'idea'], failed: ['خطا', 'err'],
  limited: ['سقف مصرف مدل پر شد', 'err'], external: ['منتظر مدل دیگر', 'live'],
}
// A run waiting for another model or tool (bin/bg.mjs jobs): the dashboard resumes it by itself.
const jobsWaiting = r => (r.jobs ?? []).filter(j => !j.ended)
const externalText = r => { const js = jobsWaiting(r); return js.length ? `منتظر ${[...new Set(js.map(j => j.label))].join('، ')} · خودکار ادامه می‌دهد` : 'منتظر کار بیرونی · خودکار ادامه می‌دهد' }
/** Runs only the person can move on: a question, a review, or a pause at a spending cap. */
const needsYou = r => (r.state === 'waiting' || (r.state === 'paused' && !!r.capHit)) && !r.closed
const isLive = r => ['starting', 'running', 'paused', 'waiting', 'limited', 'external'].includes(r.state) && !r.closed
const liveRun = c => S.runs.find(r => r.code === c && isLive(r))
const upsertRun = run => { S.runs = [run, ...S.runs.filter(r => r.id !== run.id)]; onRuns() }

const cloudDot = r => {
  const st = r.cloud?.state ?? 'none'
  const label = st === 'ok' ? 'روی سرور رسانه هست' : st === 'checking' ? 'در حال بررسی سرور…' : st === 'missing' ? 'لینک سرور رسانه جواب نمی‌دهد' : 'روی سرور رسانه نیست'
  return `<span class="cloud ${st}" title="${label}" role="img" aria-label="${label}"></span>`
}

const pbar = (p, state) => `<div class="pbar ${state}" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${Math.round(p ?? 0)}"><i style="width:${Math.max(2, Math.min(100, p ?? 0))}%"></i></div>`

function runMini(run) {
  const p = run.progress ?? {}
  return `<button type="button" class="run-mini" data-run="${esc(run.id)}" title="${esc(p.step ?? '')}">
    <span class="run-mini-top"><span class="badge ${RUN_STATE[run.state]?.[1] ?? 'idea'}">${RUN_STATE[run.state]?.[0] ?? run.state}</span><b class="num">${fa(p.percent ?? 0)}٪</b></span>${pbar(p.percent, run.state)}</button>`
}

function runCard(run) {
  const p = run.progress ?? {}
  const [label, cls] = RUN_STATE[run.state] ?? [run.state, 'idea']
  return `<div class="run" data-run="${esc(run.id)}" tabindex="0" role="button" aria-label="${esc(run.title)}">
    <div class="run-head">${run.code ? code(run.code) : I('settings', 15)}<b class="t">${esc(run.title)}</b><span class="badge ${cls}">${label}</span>${run.model ? `<span class="badge series">${esc(modelLabel(run.model))}</span>` : ''}<span class="grow"></span><b class="num pct">${fa(p.percent ?? 0)}٪</b></div>
    ${pbar(p.percent, run.state)}
    <div class="run-step">${esc(p.step ?? '')}</div>
    <div class="run-meta">${p.left?.length ? `${fa(p.left.length)} مرحلهٔ مانده` : ''}${p.eta_minutes ? ` · حدود ${fa(p.eta_minutes)} دقیقه` : ''}${needsYou(run) ? ` · <b style="color:var(--accent-hi)">${run.capHit ? 'سقف هزینه پر شد؛ منتظر تصمیم تو' : 'منتظر پاسخ تو'}</b>` : ''}${run.state === 'external' ? ` · <span class="t3">${esc(externalText(run))}</span>` : ''}</div>
    <div class="run-ctl">${ctlButtons(run, true)}</div>
  </div>`
}

function ctlButtons(run, small) {
  const sm = small ? ' sm' : ''
  const b = (ctl, label, cls = '') => `<button type="button" class="btn${sm} ${cls}" data-runctl="${ctl}" data-id="${esc(run.id)}">${label}</button>`
  return [
    run.state === 'running' ? b('pause', `${I('pause', 14)}مکث`) : '',
    small && needsYou(run) ? `<button type="button" class="btn sm primary" data-run="${esc(run.id)}">${I('check', 14)}${run.capHit ? 'سقف و ادامه' : run.progress?.stage === 'review' ? 'دیدن و تأیید' : 'پاسخ و تأیید'}</button>` : '',
    run.state === 'paused' && !run.capHit ? b('resume', `${I('play', 14)}ادامه`, 'primary') : '',
    ['running', 'paused', 'starting', 'external'].includes(run.state) ? b('stop', `${I('stop', 14)}توقف`, 'danger') : '',
    ['waiting', 'stopped', 'failed', 'done'].includes(run.state) && !run.closed ? b('close', `${I('check', 14)}بستن`, 'ghost') : '',
  ].join('')
}

async function runCtl(id, action, btn) {
  if (action === 'stop' && !confirm('فرایند متوقف شود؟ کار نیمه‌تمام می‌ماند و بعداً می‌توانی با پاسخ دادن ادامه‌اش بدهی.')) return
  btn.disabled = true
  const res = await fetch(`/api/runs/${encodeURIComponent(id)}/${action}`, { method: 'POST' })
  const r = await res.json()
  btn.disabled = false
  if (!res.ok) return toast('انجام نشد', r.error, 'err')
  upsertRun(r)
}

// ——— publish gate: outward actions an Antigravity run asked for, waiting for the owner's yes (gate.mjs) ———
function onGate(list) {
  const fresh = list.filter(r => !(S.gate ?? []).some(g => g.hash === r.hash))
  S.gate = list
  if (S.gateSeen !== undefined && fresh.length) toast('منتظر تأیید تو', fresh.map(r => r.label).join('، '), 'ok')
  S.gateSeen = true
  renderRuns()
}
fetch('/api/gate').then(r => r.json()).then(onGate).catch(() => {})

function gateCard(r) {
  const run = S.runs.find(x => x.id === r.runId)
  const args = JSON.stringify(r.args ?? {}, null, 2)
  return `<div class="gate-card" data-gate="${esc(r.hash)}">
    <div class="run-head">${I('lock', 15)}<b class="t">${esc(r.label)}</b><span class="badge pos">منتظر تأیید تو</span><span class="grow"></span><span class="t3 num" dir="ltr">${esc(r.server)}.${esc(r.tool)}</span></div>
    <div class="run-step">${run ? `از فرایند <button type="button" class="linkish" data-run="${esc(run.id)}">${esc(run.title)}</button>` : 'از یک گفتگوی Antigravity بیرون از داشبورد'}</div>
    <details><summary>جزئیات دقیق فراخوان (فقط همین اجرا می‌شود)</summary><pre dir="ltr" class="gate-args">${esc(args)}</pre></details>
    <input type="text" class="gate-note" placeholder="یادداشت یا دلیل (اختیاری)" aria-label="یادداشت برای این تصمیم">
    <div class="run-ctl"><button type="button" class="btn sm primary" data-gatego="approve" data-hash="${esc(r.hash)}">${I('check', 14)}تأیید و اجرا</button><button type="button" class="btn sm danger" data-gatego="reject" data-hash="${esc(r.hash)}">${I('x', 14)}رد</button></div>
  </div>`
}

async function gateDecide(hash, action, btn) {
  const r = (S.gate ?? []).find(g => g.hash === hash)
  if (!r) return
  if (action === 'approve' && !confirm(`«${r.label}» دقیقاً با همین جزئیات اجرا شود؟\nاین کار بیرونی است و ممکن است برگشت‌پذیر نباشد.`)) return
  btn.disabled = true
  const note = btn.closest('.gate-card')?.querySelector('.gate-note')?.value ?? ''
  const res = await fetch(`/api/gate/${hash}/${action}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ note }) })
  const out = await res.json().catch(() => ({}))
  btn.disabled = false
  if (!res.ok) return toast('انجام نشد', out.error, 'err')
  toast(action === 'approve' ? 'تأیید شد' : 'رد شد', r.label, 'ok')
  onGate((S.gate ?? []).filter(g => g.hash !== hash))
}
document.addEventListener('click', e => {
  const b = e.target.closest('[data-gatego]')
  if (b) { e.preventDefault(); e.stopPropagation(); gateDecide(b.dataset.hash, b.dataset.gatego, b) }
}, true)

// ——— weekly archive (archive.mjs): Saturday list of archived files to delete, only with the owner's yes ———
function onArchive(a) {
  const was = S.archive?.proposal
  S.archive = a
  const p = a?.proposal
  if (was && p?.id !== was.id && p?.state === 'pending' && p.count) toast('پاک‌سازی هفتگی', `${fa(p.count)} فایل آرشیوشده منتظر تأیید تو`, 'ok')
  if (was?.state === 'approved' && p?.state === 'done') toast('پاک‌سازی انجام شد', `${fa(p.deleted)} فایل · ${gib(p.deletedBytes)} آزاد شد`, 'ok')
  renderRuns()
}
fetch('/api/archive').then(r => r.json()).then(onArchive).catch(() => {})
const gib = b => `${fa(Math.round((b ?? 0) / 2 ** 30 * 10) / 10)} گیگ`
const mib = b => b >= 2 ** 30 ? gib(b) : `${fa(Math.max(1, Math.round((b ?? 0) / 2 ** 20)))} مگ`

function archiveCard() {
  const a = S.archive, p = a?.proposal
  if (!p) return ''
  const recent = p.state === 'done' && Date.now() - Date.parse(p.deletedAt) < 24 * 3600e3
  if (p.state === 'done' && !recent) return ''
  if (!['pending', 'approved', 'done'].includes(p.state) || (p.state === 'pending' && !p.count)) return ''
  const when = new Date(p.createdAt).toLocaleString(G, { weekday: 'long', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })
  const body = p.state === 'pending' ? `
    <div class="run-step">${fa(p.count)} فایل رسانه‌ای (${gib(p.bytes)}) از ویدیوهای منتشرشده که روی Google Drive پشتیبان دارند و با هش تأیید شده‌اند.${p.backupOk ? '' : ' <b style="color:var(--err,#e55)">پشتیبان‌گیری آخر کامل نشد؛ فقط پوشه‌های تأییدشده در فهرست‌اند.</b>'}</div>
    <div class="t3" style="font-size:12px">می‌ماند: کاور، لوگو، تامبنیل، فایل نهایی هر ویدیو، متن و کد، و همهٔ کارهای منتشرنشده.${p.heldRecent?.length ? ` ویدیوهایی که کمتر از ${fa(p.graceDays)} روز از انتشارشان گذشته هم نگه داشته شدند (${p.heldRecent.map(f => esc(f.split('/').pop())).join('، ')}).` : ''}</div>
    <details><summary>بر اساس پوشه (${fa(p.folders.length)})</summary><div class="gate-args">${p.folders.map(f => `<div dir="ltr">${esc(f.folder)} · ${fa(f.files)} · ${mib(f.bytes)}</div>`).join('')}</div></details>
    <details><summary>فهرست فایل‌ها${p.count > p.files.length ? ` (${fa(p.files.length)} بزرگ‌ترین)` : ''}</summary><div class="gate-args">${p.files.map(f => `<div dir="ltr">${esc(f.rel)} · ${mib(f.size)}</div>`).join('')}</div></details>
    <div class="run-ctl"><button type="button" class="btn sm danger" data-archgo="approve" data-id="${esc(p.id)}">${I('check', 14)}تأیید و پاک کردن</button><button type="button" class="btn sm ghost" data-archgo="skip" data-id="${esc(p.id)}">این هفته نه</button></div>`
    : p.state === 'approved' ? `<div class="run-step">در حال پاک کردن… هر فایل پیش از حذف دوباره با نسخهٔ Drive مقایسه می‌شود.</div>`
    : `<div class="run-step">${fa(p.deleted)} فایل پاک شد و ${gib(p.deletedBytes)} آزاد شد${p.skipped ? `؛ ${fa(p.skipped)} فایل چون عوض شده بود یا در iCloud بود ماند` : ''}.</div>`
  return `<div class="runs-head">${I('archive', 17)}<b>پاک‌سازی هفتگی</b><span class="t3" style="font-size:12px">فهرست ${esc(when)}</span></div>
    <div class="runs"><div class="gate-card">${body}</div></div>`
}

async function archiveDecide(id, action, btn) {
  const p = S.archive?.proposal
  if (action === 'approve' && !confirm(`${p.count} فایل (${(p.bytes / 2 ** 30).toFixed(1)} گیگ) از روی Mac پاک شود؟\nنسخهٔ پشتیبان روی Google Drive می‌ماند، ولی پاک کردن از روی Mac برگشت‌پذیر نیست (به سطل زباله نمی‌رود).`)) return
  btn.disabled = true
  const res = await fetch(`/api/archive/${action}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ id }) })
  const out = await res.json().catch(() => ({}))
  btn.disabled = false
  if (!res.ok) return toast('انجام نشد', out.error, 'err')
  onArchive(out)
}
document.addEventListener('click', e => {
  const b = e.target.closest('[data-archgo]')
  if (b) { e.preventDefault(); e.stopPropagation(); archiveDecide(b.dataset.id, b.dataset.archgo, b) }
}, true)

function renderRuns() {
  const el = $('#runs')
  if (!el) return
  const arch = archiveCard()
  const gate = (S.gate ?? []).length ? `<div class="runs-head">${I('lock', 17)}<b>منتظر تأیید تو</b><span class="t3" style="font-size:12px">${fa(S.gate.length)} کار بیرونی (انتشار، آپلود، ارسال) که Antigravity خواسته</span></div><div class="runs">${S.gate.map(gateCard).join('')}</div>` : ''
  const now = Date.now()
  const shown = S.runs.filter(r => isLive(r) || (!r.closed && now - Date.parse(r.endedAt ?? r.startedAt) < 6 * 3600e3))
  const auth = S.runner && !S.runner.loggedIn
    ? `<div class="banner"><b>هنوز هیچ مدلی وصل نیست.</b> برای شروع کار، Claude Code، Codex یا کلید API یک مدل را در «اتصال‌ها» وصل کن. <button type="button" class="btn sm primary" data-goto="connections">باز کردن اتصال‌ها</button></div>`
    : ''
  const usesAg = S.models?.tasks.some(t => S.models.models.find(m => m.id === t.model)?.engine === 'antigravity')
  const ag = S.runner && S.runner.antigravity === false && usesAg
    ? `<div class="banner"><b>Antigravity باز نیست.</b> کارهایی که روی مدل‌های Antigravity هستند تا باز شدن برنامهٔ Antigravity شروع نمی‌شوند؛ آن را باز کن، یا برای یک بار از چیپ مدل کنار دکمه مدل دیگری انتخاب کن.</div>`
    : ''
  el.hidden = !shown.length && !auth && !gate && !ag && !arch
  el.innerHTML = `${auth}${ag}${gate}${arch}${shown.length ? `<div class="runs-head">${I('clock', 17)}<b>فرایندها</b><span class="t3" style="font-size:12px">${fa(shown.filter(r => r.state === 'running').length)} در حال اجرا · ${fa(shown.filter(needsYou).length)} منتظر تو${shown.some(r => r.state === 'external') ? ` · ${fa(shown.filter(r => r.state === 'external').length)} منتظر مدل دیگر` : ''}</span><span class="grow"></span><button type="button" class="btn ghost sm" data-history="1">${I('history', 14)}تاریخچه</button></div><div class="runs">${shown.map(runCard).join('')}</div>` : ''}`
}

function onRuns() {
  renderRuns()
  clearTimeout(S.usageT); S.usageT = setTimeout(loadUsage, 3000)
  if (S.data) { renderQueue(S.data); renderHistoryLink(); renderToday(); renderChrome(S.data) }
  if (S.drawer?.type === 'run') renderRunDrawer()
  const waiting = S.runs.filter(needsYou).map(r => r.id).join(',')
  if (S.prevWaiting !== undefined && waiting !== S.prevWaiting) {
    const fresh = S.runs.find(r => needsYou(r) && !S.prevWaiting.split(',').includes(r.id))
    if (fresh) toast(fresh.capHit ? 'سقف هزینه پر شد' : 'منتظر پاسخ تو', fresh.title, 'ok')
  }
  S.prevWaiting = waiting
}

async function showRun(id) {
  if (!S.runs.some(r => r.id === id)) {
    const all = await fetch('/api/runs', { cache: 'no-store' }).then(r => r.json()).catch(() => null)
    if (all) S.runs = all
    if (!S.runs.some(r => r.id === id)) return toast('فرایند پیدا نشد', id, 'err')
  }
  S.drawer = { type: 'run', id }
  openDrawer('detail')
  S.drawer = { type: 'run', id }
  S.runDraft = ''
  renderRunDrawer(true)
}

function renderRunDrawer(isFresh) {
  const run = S.runs.find(r => r.id === S.drawer?.id)
  if (!run) return
  const p = run.progress ?? {}
  const [label, cls] = RUN_STATE[run.state] ?? [run.state, 'idea']
  const input = $('#run-reply')
  if (input && !isFresh) S.runDraft = input.value
  const hadFocus = document.activeElement?.id === 'run-reply'
  const video = p.video ? `<div class="media media-xl"><video controls preload="metadata" playsinline src="${media(p.video)}#t=0.1"></video></div><div class="t3" style="font-size:12px;text-align:center"><bdi dir="ltr">${esc(p.video)}</bdi> · <a href="#" data-open="${esc(p.video)}">باز کردن در QuickTime</a></div>` : ''
  const keepVideo = $('#detail-body video')?.getAttribute('src') === (p.video ? `${media(p.video)}#t=0.1` : null)
  $('#detail-title').innerHTML = `${run.code ? code(run.code) + ' ' : ''}${esc(run.title)}`
  const actIcon = k => (k === 'tool' ? 'settings' : k === 'user' ? 'user' : 'chat')
  const body = `
    <div class="row" style="flex-wrap:wrap"><span class="badge ${cls}">${label}</span>${run.kind ? `<span class="badge series">${esc(kindLabel(run.kind))}</span>` : ''}${run.model ? `<span class="badge series">${esc(modelLabel(run.model))}</span>` : ''}<span class="t3" style="font-size:12px">شروع ${new Date(run.startedAt).toLocaleDateString(G, { day: 'numeric', month: 'short' })} ${hhmm(run.startedAt)} · نوبت ${fa(run.turns ?? 1)}</span><span class="grow"></span><b class="num" style="font-size:22px">${fa(p.percent ?? 0)}٪</b></div>
    ${pbar(p.percent, run.state)}
    <div><b>${esc(p.step ?? '')}</b>${p.eta_minutes ? ` <span class="t3">· حدود ${fa(p.eta_minutes)} دقیقهٔ دیگر</span>` : ''}</div>
    ${(p.done?.length || p.left?.length) ? `<div class="steps">${(p.done ?? []).map(x => `<div class="st done">${I('check', 13)} ${esc(x)}</div>`).join('')}${(p.left ?? []).map((x, i) => `<div class="st ${i === 0 && run.state === 'running' ? 'now' : ''}">${I(i === 0 && run.state === 'running' ? 'clock' : 'minus', 13)} ${esc(x)}</div>`).join('')}</div>` : ''}
    ${spendBox(run)}
    <div id="run-video">${video}</div>
    ${p.images?.length ? `<div class="box"><h5>${I('image', 14)}تصویرها</h5><div class="gallery" data-zoom-group>${p.images.map(x => `<a href="${media(x)}" data-zoom="${media(x)}" target="_blank" rel="noopener" aria-label="بزرگ‌نمایی تصویر"><img loading="lazy" src="${media(x)}" alt="" /></a>`).join('')}</div></div>` : ''}
    ${run.lastText && run.state !== 'running' ? `<div class="box"><h5>${I('chat', 14)}پیام فرایند</h5><div class="md">${md(run.lastText)}</div></div>` : ''}
    ${run.state === 'failed' ? '<div class="banner err">فرایند با خطا تمام شد. می‌توانی پاسخ بدهی تا دوباره تلاش کند.</div>' : ''}
    ${run.state === 'external' ? `<div class="banner"><b>${esc(externalText(run))}</b><div class="t3" style="margin-top:4px">این فرایند منتظر پاسخ تو نیست: کار به مدل یا ابزار دیگری سپرده شده و وقتی تمام شد، داشبورد خودش ادامه را راه می‌اندازد.</div>${(run.jobs ?? []).map(j => `<div class="t3" style="font-size:12px">${j.ended ? I('check', 12) : I('clock', 12)} ${esc(j.label)} · <bdi dir="ltr">${esc(j.out)}</bdi></div>`).join('')}</div>` : ''}
    ${run.state === 'limited' ? `<div class="banner err"><b>${isAg(run) ? `سهمیهٔ ${esc(modelLabel(run.model))} در Antigravity` : 'سقف مصرف Claude (پنجرهٔ ۵ ساعته)'} پر شد و فرایند وسط کار ایستاد.</b> کار انجام‌شده سر جایش است و جلسه همان‌جا ادامه پیدا می‌کند.
      <div style="margin-top:6px">${run.limitResetAt ? `زمان باز شدن: <b>${new Date(run.limitResetAt).toLocaleString(G, { weekday: 'short', hour: '2-digit', minute: '2-digit' })}</b>` : 'زمان باز شدن معلوم نیست؛ هر ۲۰ دقیقه یک بار امتحان می‌شود.'}</div>
      <label class="auto-toggle"><input type="checkbox" id="run-auto" ${run.autoResume ? 'checked' : ''}/> بعد از باز شدن سقف، خودکار ادامه بده</label>
      <div class="t3" style="font-size:11.5px">${esc(run.limitText ?? '')}</div></div>` : ''}
    <details class="box"><summary>${I('list', 14)} گزارش کار (${fa(run.activity.length)})</summary><div class="log">${run.activity.map(a => `<div class="lg ${a.kind}">${I(actIcon(a.kind), 12)} ${esc(a.text)}</div>`).join('')}</div></details>`
  if (keepVideo) {
    const v = $('#run-video')
    const tmp = document.createElement('div'); tmp.innerHTML = body
    tmp.querySelector('#run-video').replaceWith(v)
    $('#detail-body').replaceChildren(...tmp.childNodes)
  } else $('#detail-body').innerHTML = body
  $('#raise-go')?.addEventListener('click', () => raiseCaps(run.id))
  const canReply = ['waiting', 'stopped', 'failed', 'done', 'limited'].includes(run.state) || (run.state === 'paused' && run.agPaused && !run.capHit)
  const approve = p.stage === 'review'
    ? `<button type="button" class="btn primary" data-approve="review">${I('check', 15)}تأیید و آپلود روی سرور رسانه</button>`
    // A waiting run always gets a yes button, even when it forgot to set its stage.
    : p.stage === 'question' || run.state === 'waiting' ? `<button type="button" class="btn primary" data-approve="question">${I('check', 15)}تأیید، ادامه بده</button>` : ''
  $('#detail-foot').innerHTML = `
    ${canReply ? `<div class="reply"><textarea id="run-reply" aria-label="پاسخ به فرایند" placeholder="${p.stage === 'review' ? 'اصلاحات لازم را بنویس… اسکرین‌شات یا هر فایلی را پیست کن (⌘V) یا بکش و رها کن' : 'پاسخ یا دستور بعدی… (اسکرین‌شات، ویدیو، صدا، SRT یا متن را پیست کن یا بکش و رها کن)'}"></textarea>
      <div class="shots" id="run-shots"></div>
      <div class="row">${run.state === 'limited' ? `<button type="button" class="btn primary" id="run-continue">${I('play', 15)}ادامه همین حالا</button>` : ''}${approve}<span class="split"><button type="button" class="btn" id="run-send">${I('send', 15)}${p.stage === 'review' ? 'ارسال اصلاحات' : 'ارسال'}</button>${run.model ? mchip(`run:${run.id}`) : ''}</span><span class="grow"></span>${ctlButtons(run)}</div></div>`
      : `<div class="row">${ctlButtons(run)}<span class="grow"></span><span class="t3" style="font-size:12px">${run.state === 'running' ? 'وقتی نوبتش تمام شود می‌توانی جواب بدهی' : ''}</span></div>`}`
  $('#run-auto')?.addEventListener('change', e => runCtl(run.id, e.target.checked ? 'auto-on' : 'auto-off', e.target))
  $('#run-continue')?.addEventListener('click', () => sendRun(run.id, 'کار را دقیقاً از همان جایی که ماند ادامه بده: اول progress.json و فایل‌های ساخته‌شده را بخوان، کار انجام‌شده را دوباره نساز.'))
  const ta = $('#run-reply')
  if (ta) {
    renderShots(run.id)
    ta.addEventListener('paste', e => {
      const files = [...(e.clipboardData?.items ?? [])].filter(i => i.kind === 'file').map(i => i.getAsFile()).filter(Boolean)
      if (files.length) { e.preventDefault(); files.forEach(f => attachShot(run.id, f)) }
    })
    const box = $('.reply')
    box.addEventListener('dragover', e => { e.preventDefault(); box.classList.add('dragover') })
    box.addEventListener('dragleave', () => box.classList.remove('dragover'))
    box.addEventListener('drop', e => {
      e.preventDefault(); box.classList.remove('dragover')
      ;[...(e.dataTransfer?.files ?? [])].forEach(f => attachShot(run.id, f))
    })
    ta.value = S.runDraft ?? ''
    if (hadFocus) ta.focus()
    $('#run-send').addEventListener('click', () => sendRun(run.id, ta.value))
    ta.addEventListener('keydown', e => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) sendRun(run.id, ta.value) })
    $('[data-approve]')?.addEventListener('click', e => sendRun(run.id, e.currentTarget.dataset.approve === 'review'
      ? `تأیید شد.${ta.value.trim() ? ` ${ta.value.trim()}` : ''} فایل نهایی و کاور را روی سرور رسانه آپلود کن، لینک‌ها را در UPLOAD_METADATA.md و یادداشت‌های تقویم ثبت کن و تقویم را به‌روز کن.`
      : `تأیید شد؛ ادامه بده.${ta.value.trim() ? ` ${ta.value.trim()}` : ''}`))
  }
}

// Screenshots pasted or dropped into a reply: uploaded at once, sent as file paths the run reads.
const shotsOf = id => (S.shots ??= {})[id] ??= []

function renderShots(id) {
  const el = $('#run-shots')
  if (!el) return
  const list = shotsOf(id)
  el.innerHTML = list.map((x, i) => `<div class="shot${x.path ? '' : ' up'}" title="${esc(x.name ?? '')}">${x.url ? `<img src="${x.url}" alt="پیوست ${fa(i + 1)}" />` : `<span class="shot-file">${fileIcon(x.kind)}<small>${esc((x.name ?? '').slice(-18))}</small></span>`}${x.path ? `<button type="button" data-shot="${i}" aria-label="حذف">${I('x', 12)}</button>` : '<span class="spin"></span>'}</div>`).join('')
  el.querySelectorAll('[data-shot]').forEach(b => b.addEventListener('click', () => { list.splice(Number(b.dataset.shot), 1); renderShots(id) }))
}

async function attachShot(id, file) {
  if (!file.type.startsWith('image/') || file.size > 20e6) {
    // Any other file (video, audio, SRT, text, PDF, a big image): streamed to the ideas inbox.
    const item = { url: null, path: null, name: file.name, kind: guessKind(file.name) }
    shotsOf(id).push(item); renderShots(id)
    try {
      const res = await fetch(`/api/ideas/upload?batch=run-${encodeURIComponent(id)}&name=${encodeURIComponent(file.name)}`, { method: 'POST', body: file })
      if (!res.ok) throw new Error()
      item.path = (await res.json()).path
    } catch { shotsOf(id).splice(shotsOf(id).indexOf(item), 1); toast('فایل بارگذاری نشد', file.name, 'err') }
    return renderShots(id)
  }
  const item = { url: URL.createObjectURL(file), path: null }
  shotsOf(id).push(item)
  renderShots(id)
  const data = await new Promise(ok => { const fr = new FileReader(); fr.onload = () => ok(String(fr.result).split(',')[1]); fr.readAsDataURL(file) })
  const res = await fetch(`/api/runs/${encodeURIComponent(id)}/attach`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name: file.name || 'clipboard', type: file.type, data }) })
  if (!res.ok) { shotsOf(id).splice(shotsOf(id).indexOf(item), 1); renderShots(id); return toast('تصویر بارگذاری نشد', '', 'err') }
  item.path = (await res.json()).path
  renderShots(id)
}

async function sendRun(id, text) {
  const shots = shotsOf(id)
  if (shots.some(x => !x.path)) return toast('صبر کن تصویر بارگذاری شود')
  if (!String(text).trim() && !shots.length) return toast('متنی ننوشتی')
  const res = await fetch(`/api/runs/${encodeURIComponent(id)}/reply`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ text, attachments: shots.map(x => x.path), model: S.modelOnce[`run:${id}`] }) })
  const r = await res.json()
  if (!res.ok) return toast('پاسخ فرستاده نشد', r.error, 'err')
  delete S.modelOnce[`run:${id}`]
  S.runDraft = ''
  S.shots[id] = []
  upsertRun(r)
}

// ——— API usage (header chip + popover) & caps ———
const enCompact = n => (n === null || n === undefined ? '—' : new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 1 }).format(n))
const usd = n => (n === null || n === undefined || Number.isNaN(n) ? '—' : `$${Number(n).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`)

async function loadUsage() {
  try { S.usage = await fetch('/api/usage', { cache: 'no-store' }).then(r => r.json()); renderUsage() } catch {}
}

function renderUsage() {
  const u = S.usage
  if (!u) return
  const row = (name, v, sub, extra = '', err = false) => `<div class="usage-row"><span class="k">${name}</span><span class="v">${v}</span><span class="s${err ? ' err' : ''}">${sub}</span>${extra}</div>`
  const el = u.eleven && !u.eleven.error ? u.eleven : null
  const elPct = el ? Math.min(100, (el.used / el.limit) * 100) : 0
  const warns = []
  if (u.fal?.error) warns.push(`fal: ${u.fal.error}`)
  else if (typeof u.fal?.balance === 'number' && u.fal.balance < 5) warns.push('موجودی fal زیر ۵ دلار')
  if (u.hedra?.error) warns.push(`Hedra: ${u.hedra.error}`)
  if (u.eleven?.error) warns.push(`ElevenLabs: ${u.eleven.error}`)
  else if (elPct > 85) warns.push('ElevenLabs نزدیک سقف')
  $('#spend-v').textContent = usd(u.claude?.today?.cost)
  $('#spend-warn').hidden = !warns.length
  $('#spend-btn').title = `مصرف API · Claude امروز ${usd(u.claude?.today?.cost)}${warns.length ? ` · ${warns.join(' · ')}` : ''}`
  $('#pop-spend').innerHTML = `<h4>${I('wallet', 15)} مصرف API <span class="t3" style="font-weight:400;font-size:11.5px;margin-inline-start:auto">به‌روز ${hhmm(u.at)}</span></h4>
    ${row('Claude', usd(u.claude.today.cost), `فرایندهای داشبورد امروز · ${compact(u.claude.today.tokens)} توکن · کل <bdi>${usd(u.claude.total.cost)}</bdi> (${compact(u.claude.total.tokens)} توکن)`)}
    ${u.fal?.error ? row('fal.ai', '—', esc(u.fal.error), '', true) : row('fal.ai', usd(u.fal.balance), `موجودی · امروز <bdi>${usd(u.fal.spentToday)}</bdi> خرج شد`)}
    ${u.hedra?.error ? row('Hedra', '—', esc(u.hedra.error), '', true) : u.hedra.balance !== null && u.hedra.balance !== undefined
      ? row('Hedra', usd(u.hedra.balance), `موجودی · امروز <bdi>${usd(u.hedra.today)}</bdi> خرج شد · ۷ روز <bdi>${usd(u.hedra.week)}</bdi>`)
      : row('Hedra', usd(u.hedra.today), `خرج امروز · موجودی خوانده نمی‌شود (کلید دسترسی usage:read ندارد) · ۷ روز <bdi>${usd(u.hedra.week)}</bdi> (${fa(u.hedra.jobsWeek)} کار)`)}
    ${el ? row('ElevenLabs', `${enCompact(el.used)} / ${enCompact(el.limit)}`, `کاراکتر این دوره${el.tier ? ` · ${esc(el.tier)}` : ''} · تمدید ${new Date(el.resetAt).toLocaleDateString(G, { day: 'numeric', month: 'short' })}`, `<div class="meter"><i class="${elPct > 85 ? 'warn' : ''}" style="width:${elPct}%"></i></div>`) : row('ElevenLabs', '—', esc(u.eleven?.error ?? ''), '', true)}`
}

/** Only a connected, measured service gets a spending cap. */
const capped = key => S.models?.services?.[key] !== false
const hasCaps = () => capped('fal') || capped('hedra')
const capSlider = (key, label, max, step, hint) => !capped(key) ? '' : `<div class="cap">
    <div class="cap-top"><b>${label}</b><span class="grow"></span><b class="num cap-val" id="cap-${key}-val">${usd(S.caps[key])}</b></div>
    <input type="range" id="cap-${key}" min="0" max="${max}" step="${step}" value="${S.caps[key]}" aria-label="سقف ${label}" />
    <div class="cap-scale t3"><span>$0</span><span>${hint}</span><span>$${max}</span></div>
  </div>`

function bindCaps() {
  for (const key of ['fal', 'hedra']) {
    $(`#cap-${key}`)?.addEventListener('input', e => {
      S.caps[key] = Number(e.target.value)
      $(`#cap-${key}-val`).textContent = usd(S.caps[key])
      store.set('caps', S.caps)
    })
  }
}

// Logos: picked per target (instagram / tv / youtube), remembered, defaults from the server.
const logoPick = target => {
  const saved = store.get(`logos:${target}`, null)
  return new Set(saved ?? S.logos?.defaults?.[target] ?? [])
}

function logoBox(target) {
  const picked = logoPick(target)
  return `<div class="box"><h5>${I('tag', 14)}لوگوها <span class="t3" style="font-weight:400">(${target === 'tv' ? 'تلویزیون' : target === 'youtube' ? 'یوتیوب' : 'اینستاگرام'})</span></h5>
    <div class="logos" data-logos="${target}">${(S.logos?.logos ?? []).map(l => `<label class="logo-pick${picked.has(l.id) ? ' on' : ''}"><input type="checkbox" value="${l.id}" ${picked.has(l.id) ? 'checked' : ''}/><img src="${media(l.path)}" alt="" /><span>${esc(l.label)}</span></label>`).join('')}</div></div>`
}

function bindLogos() {
  for (const box of $$('[data-logos]')) {
    box.addEventListener('change', e => {
      const target = box.dataset.logos
      const now = [...box.querySelectorAll('input:checked')].map(i => i.value)
      store.set(`logos:${target}`, now)
      e.target.closest('.logo-pick').classList.toggle('on', e.target.checked)
    })
  }
}

const dcard = (r, sub, meta = '') => `<div class="dcard">${r.thumb ? `<img class="thumb" src="${media(r.thumb)}" alt="" />` : `<div class="thumb">${esc(r.code)}</div>`}
  <div class="dmain"><div class="dtitle">${code(r.code)} <span>${esc(r.topic)}</span></div>${sub ? `<div class="dsub">${esc(sub)}</div>` : ''}${meta ? `<div class="dmeta">${esc(meta)}</div>` : ''}</div></div>`

function showConvert(c, series) {
  const r = S.data.rows.find(x => x.code === c && (!series || x.series === series))
  if (!r) return
  S.convertTarget = store.get('convertTarget', 'tv')
  S.drawer = { type: 'convert', code: c, series }
  openDrawer('detail')
  S.drawer = { type: 'convert', code: c, series }
  $('#detail-title').innerHTML = `${I('tv', 17)} نسخهٔ افقی ${code(r.code)}`
  const draw = () => {
    const t = S.convertTarget
    $('#detail-body').innerHTML = `
      ${dcard(r, 'نسخهٔ اینستاگرام ۹:۱۶ ← نسخهٔ ۱۶:۹ (۱۹۲۰×۱۰۸۰)')}
      <div class="box"><h5>${I('target', 14)}مقصد</h5>
        <div class="seg" role="group">${[['tv', 'tv', 'تلویزیون'], ['youtube', 'youtube', 'یوتیوب']].map(([v, ic, l]) => `<button type="button" data-target="${v}" class="${t === v ? 'on' : ''}" aria-pressed="${t === v}">${I(ic, 14)}${l}</button>`).join('')}</div>
        <div class="t3" style="font-size:12px;margin-top:8px;line-height:1.8">${t === 'tv'
          ? 'زیر ۳ دقیقه، بدون هوک و تیزر، کارت پایانی فقط نوشتاری، بدون کاور، صدای ‎−23 LUFS (روش نسخه‌های تلویزیونی G و N).'
          : 'هوک می‌ماند، کارت پایانی با دعوت به سابسکرایب، کاور ۱۶:۹، صدای ‎−14 LUFS. آپلود روی یوتیوب جزو این کار نیست.'}</div></div>
      ${logoBox(t)}
      ${hasCaps() ? `<div class="box"><h5>${I('wallet', 14)}سقف هزینه</h5>${capSlider('fal', 'fal', 20, 0.25, S.usage?.fal?.balance !== undefined ? `موجودی ${usd(S.usage.fal.balance)}` : '')}${capSlider('hedra', 'Hedra', 10, 0.25, '')}</div>` : ''}`
    bindCaps(); bindLogos()
    $$('[data-target]').forEach(b => b.addEventListener('click', () => { S.convertTarget = b.dataset.target; store.set('convertTarget', S.convertTarget); draw() }))
  }
  draw()
  $('#detail-foot').innerHTML = `${split(`<button type="button" class="btn primary" data-act="convert" data-confirm="1" data-code="${esc(r.code)}" data-series="${r.series}">${I('tv', 15)}شروع تبدیل</button>`, 'convert')}<button type="button" class="btn ghost" data-close>انصراف</button>`
}

async function showProduce(c, series) {
  const r = S.data.rows.find(x => x.code === c && (!series || x.series === series))
  if (!r) return
  if (!S.prodSkills) S.prodSkills = await fetch('/api/production-skills').then(x => x.json()).catch(() => ({ groups: [] }))
  S.drawer = { type: 'produce', code: c, series }
  openDrawer('detail')
  S.drawer = { type: 'produce', code: c, series }
  const fal = S.usage?.fal
  $('#detail-title').innerHTML = `${I('play', 17)} تولید ${code(r.code)}`
  $('#detail-body').innerHTML = `
    ${dcard(r, r.hook, r.family)}
    ${msteps(r)}
    ${hasCaps() ? `<div class="box">
      <h5>${I('wallet', 14)}سقف هزینهٔ این تولید</h5>
      ${capSlider('fal', 'fal', 20, 0.25, fal?.balance !== undefined ? `موجودی ${usd(fal.balance)}` : '')}
      ${capSlider('hedra', 'Hedra', 10, 0.25, 'Character-3 ≈ ۲٫۵ سنت هر ثانیه')}
      <div class="t3" style="font-size:12px;line-height:1.8">فرایند پیش از هر تولید هزینه را تخمین می‌زند و زیر این سقف می‌ماند. داشبورد هم هزینهٔ واقعی را هر ۴۰ ثانیه می‌سنجد (fal از کاهش موجودی، Hedra از هزینهٔ هر کار) و اگر از سقف رد شد فرایند را مکث می‌کند تا تو سقف را بالا ببری یا متوقفش کنی. صفر یعنی بدون آن سرویس.</div>
    </div>` : ''}
    ${imgBox()}
    ${wishBox(r)}
    ${recBox(r)}
    ${logoBox('instagram')}`
  $('#detail-foot').innerHTML = `${split(`<button type="button" class="btn primary" data-act="produce" data-confirm="1" data-code="${esc(r.code)}" data-series="${r.series}">${I('play', 15)}شروع تولید</button>`, 'produce')}<button type="button" class="btn ghost" data-close>انصراف</button>`
  bindCaps(); bindImg(); bindLogos(); bindRecs(r); bindWish(r)
}

// ——— which tools may make this production's images (none ticked = project default) ———
const IMAGE_TOOLS = [['connected', 'سرویس تصویر وصل‌شده', 'از صفحهٔ اتصال‌ها؛ ممکن است پولی باشد'], ['codex', 'Codex', 'ابزار تصویر Codex'], ['antigravity', 'Antigravity', 'ابزار تصویر داخلی Antigravity']]
const imageTools = () => IMAGE_TOOLS.filter(([id]) => id === 'connected' || S.models?.models.some(m => m.engine === id))
function imgBox() {
  const on = store.get('imageTools', [])
  return `<div class="box" id="img-tools">
    <h5>${I('sparkles', 14)}تولید عکس‌ها با</h5>
    <div class="wish-sk">${imageTools().map(([id, label, hint]) => `<label class="sk${on.includes(id) ? ' on' : ''}" title="${esc(hint)}"><input type="checkbox" value="${id}" ${on.includes(id) ? 'checked' : ''}/><span>${label}</span></label>`).join('')}</div>
    <div class="t3 wish-hint">عکس‌ها فقط با ابزارهایی ساخته می‌شوند که تیک بزنی. هیچ تیکی = قاعدهٔ همیشگی پروژه.</div>
  </div>`
}
const imgPick = () => $$('#img-tools input:checked').map(i => i.value)
function bindImg() {
  for (const i of $$('#img-tools input')) i.addEventListener('change', () => { i.closest('.sk').classList.toggle('on', i.checked); store.set('imageTools', imgPick()) })
}

// ——— the owner's own requests + required skills for one production (both optional) ———
function wishBox(r) {
  const draft = store.get(`wish:${r.code}`, '')
  const groups = S.prodSkills?.groups ?? []
  return `<div class="box wish">
    <h5>${I('chat', 14)}درخواست‌های تو و اسکیل‌ها<span class="t3" style="font-weight:400">· اختیاری</span></h5>
    <textarea id="wish-text" rows="3" dir="auto" placeholder="هر چیزی که می‌خواهی در این تولید رعایت شود: سبک، ریتم، صحنهٔ خاص، موسیقی، چیزی که نباید باشد…">${esc(draft)}</textarea>
    <div class="t3 wish-hint">همهٔ اسکیل‌ها به‌طور پیش‌فرض <b>اختیاری</b>‌اند: مدل از روی فهرست <code>Series 2/SKILLS.md</code> (کاربرد و مسیر هر اسکیل) خودش انتخاب می‌کند. هر اسکیلی را تیک بزنی در این تولید <b>اجباری</b> می‌شود.</div>
    <div class="wish-jev"><button type="button" class="btn sm" id="wish-jev">${I('sparkles', 14)}انتخاب اسکیل با Jev</button><span class="t3" id="wish-jev-st" aria-live="polite">اسکیل‌بوک (<code>Series 2/SKILLBOOK.md</code>) و اسکریپت این ویدیو به Jev می‌رود؛ تیک‌های فعلی با انتخاب Jev جایگزین می‌شوند و بعد خودت کم و زیادش می‌کنی.</span></div>
    ${groups.map(g => `<div class="wish-g"><div class="wish-gl">${esc(g.label)}</div><div class="wish-sk">${g.skills.map(s => `<label class="sk${s.always ? ' on locked' : ''}" title="${esc(s.desc ?? '')}"><input type="checkbox" value="${esc(s.id)}" ${s.always ? 'checked disabled' : ''}/><span>${esc(s.label)}</span>${s.always ? '<em>همیشه</em>' : ''}</label>`).join('')}</div></div>`).join('')}
    <div class="wish-count" id="wish-count" aria-live="polite"></div>
  </div>`
}
function bindWish(r) {
  const ta = $('#wish-text')
  ta?.addEventListener('input', () => store.set(`wish:${r.code}`, ta.value))
  const count = () => {
    const on = $$('.wish .sk input:checked:not(:disabled)')
    $('#wish-count').innerHTML = on.length ? `${I('lock', 12)} اجباری: ${on.map(i => esc(i.closest('.sk').querySelector('span').textContent)).join('، ')}` : ''
  }
  for (const i of $$('.wish .sk input:not(:disabled)')) i.addEventListener('change', () => { i.closest('.sk').classList.toggle('on', i.checked); count() })
  const jevKey = `jev:${r.series}:${r.code}`
  const applyJev = (res, tick) => {
    for (const i of $$('.wish .sk input:not(:disabled)')) {
      const sk = i.closest('.sk'), p = res.scores?.[i.value]
      if (tick) { i.checked = res.picked.includes(i.value); sk.classList.toggle('on', i.checked) }
      sk.classList.toggle('jev', res.picked.includes(i.value))
      const old = sk.querySelector('.jp')
      if (old) old.outerHTML = ''
      if (p !== undefined) sk.insertAdjacentHTML('beforeend', `<b class="jp" title="احتمال «بله» از نظر Jev">${Math.round(p * 100).toLocaleString(LOC)}٪</b>`)
    }
    count()
  }
  const status = res => `${I('sparkles', 12)} Jev ${res.picked.length.toLocaleString(LOC)} اسکیل را تیک زد${res.script ? ` · از روی <code>${esc(res.script)}</code>` : ' · اسکریپت پیدا نشد، فقط از روی ردیف تقویم'}${res.cost_usd !== undefined ? ` · $${Number(res.cost_usd).toFixed(4)}` : ''}${res.missing?.length ? ` · بدون بخش در اسکیل‌بوک: ${res.missing.map(esc).join('، ')}` : ''}`
  const saved = store.get(jevKey, null)
  if (saved) { S.jevPick = { code: r.code, series: r.series, picked: saved.picked }; applyJev(saved, true); $('#wish-jev-st').innerHTML = status(saved) }
  else S.jevPick = null
  $('#wish-jev')?.addEventListener('click', async e => {
    const btn = e.currentTarget, st = $('#wish-jev-st')
    btn.disabled = true; st.textContent = 'Jev دارد اسکیل‌بوک و اسکریپت را می‌خواند…'
    try {
      const resp = await fetch('/api/production-skills/jev', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ code: r.code, series: r.series }) })
      const res = await resp.json()
      if (!resp.ok) throw new Error(res.error ?? `HTTP ${resp.status}`)
      store.set(jevKey, res)
      S.jevPick = { code: r.code, series: r.series, picked: res.picked }
      applyJev(res, true); st.innerHTML = status(res)
    } catch (err) {
      st.textContent = `Jev جواب نداد: ${err.message}`
      toast('انتخاب اسکیل با Jev انجام نشد', err.message, 'err')
    } finally { btn.disabled = false }
  })
  count()
}
const wishValue = () => {
  const d = S.drawer, j = S.jevPick
  return { request: $('#wish-text')?.value.trim() ?? '', skills: $$('.wish .sk input:checked:not(:disabled)').map(i => i.value), ...(j && d && j.code === d.code && (!d.series || j.series === d.series) ? { jevSkills: j.picked } : {}) }
}

// ——— recorded footage for a production (Q&A and anything filmed for real) ———
const isRecorded = r => !!r && (/^QA/i.test(r.code) || /ضبط|پرسش و پاسخ|مصاحبه|دوربین/.test(`${r.topic} ${r.family} ${r.angle}`) || (S.data?.recordings ?? []).some(s => s.video === r.code.toUpperCase()))
const recsOf = c => (S.recs ??= {})[c] ??= store.get(`recs:${c}`, [])
const saveRecs = c => store.set(`recs:${c}`, recsOf(c).filter(x => x.path).map(({ path, name, size, kind, note, picked }) => ({ path, name, size, kind, note, picked })))

function recBox(r) {
  const need = isRecorded(r)
  return `<div class="box rec-box" id="rec-box">
    <h5>${I('video', 14)}ضبط‌ها و فوتیج ${need ? '<span class="badge pos">برای این ویدیو لازم است</span>' : '<span class="t3" style="font-weight:400">(اختیاری)</span>'}</h5>
    <div class="rec-drop" id="rec-drop">ویدیوهای ضبط‌شدهٔ خودت و دوستانت را اینجا بکش و رها کن، یا <button type="button" class="btn sm" id="rec-pick">${I('paperclip', 14)}انتخاب از Finder</button>
      <div class="t3" style="font-size:11.5px;margin-top:4px">فایل‌های بزرگ را از Finder انتخاب کن تا کپی‌اش بعداً و فقط یک بار انجام شود. کنار هر فایل بنویس کیست یا کدام بخش است.</div></div>
    <div class="recs" id="recs"></div></div>`
}

function renderRecs(c) {
  const el = $('#recs')
  if (!el) return
  const list = recsOf(c)
  el.innerHTML = list.map((f, i) => `<div class="recf${f.path ? '' : ' up'}">
    <span class="icn">${fileIcon(f.kind)}</span>
    <div class="rec-main"><div class="nm" title="${esc(f.path ?? f.name)}">${esc(f.name)}</div>
      <input class="rec-note" data-rec="${i}" placeholder="مثلاً: مهمان، سؤال‌ها · دوربین ۱" value="${esc(f.note ?? '')}" ${f.path ? '' : 'disabled'} aria-label="یادداشت ${esc(f.name)}" /></div>
    <span class="t3 sz">${f.path ? sizeOf(f.size) : `${Math.round((f.progress ?? 0) * 100)}٪`}</span>
    ${f.path ? `<button type="button" data-recdel="${i}" aria-label="حذف از این تولید">${I('x', 14)}</button>` : `<i style="width:${Math.round((f.progress ?? 0) * 100)}%"></i>`}</div>`).join('')
  el.querySelectorAll('[data-recdel]').forEach(b => b.addEventListener('click', () => { list.splice(Number(b.dataset.recdel), 1); saveRecs(c); renderRecs(c) }))
  el.querySelectorAll('.rec-note').forEach(inp => inp.addEventListener('input', () => { list[Number(inp.dataset.rec)].note = inp.value; saveRecs(c) }))
}

function uploadRecs(r, files) {
  const list = recsOf(r.code)
  for (const file of files) {
    const item = { name: file.name, size: file.size, kind: guessKind(file.name), progress: 0, path: null, note: '' }
    list.push(item)
    const xhr = new XMLHttpRequest()
    xhr.open('POST', `/api/production/recordings?code=${encodeURIComponent(r.code)}&series=${r.series}&name=${encodeURIComponent(file.name)}`)
    xhr.upload.onprogress = e => { if (e.lengthComputable) { item.progress = e.loaded / e.total; renderRecs(r.code) } }
    xhr.onload = () => {
      if (xhr.status === 200) Object.assign(item, JSON.parse(xhr.responseText))
      else { list.splice(list.indexOf(item), 1); toast('فایل بارگذاری نشد', file.name, 'err') }
      saveRecs(r.code); renderRecs(r.code)
    }
    xhr.onerror = () => { list.splice(list.indexOf(item), 1); renderRecs(r.code); toast('آپلود قطع شد', file.name, 'err') }
    xhr.send(file)
  }
  renderRecs(r.code)
}

async function bindRecs(r) {
  // Files already in the code's recordings/ folder (from an earlier upload) join the list.
  const onDisk = await fetch(`/api/production/recordings?code=${encodeURIComponent(r.code)}&series=${r.series}`).then(x => x.json()).catch(() => [])
  const list = recsOf(r.code)
  for (const f of onDisk) if (!list.some(x => x.path === f.path)) list.push({ ...f, note: '' })
  renderRecs(r.code)
  const drop = $('#rec-box')
  if (!drop) return
  drop.addEventListener('dragover', e => { e.preventDefault(); drop.classList.add('over') })
  drop.addEventListener('dragleave', () => drop.classList.remove('over'))
  drop.addEventListener('drop', e => { e.preventDefault(); e.stopPropagation(); drop.classList.remove('over'); uploadRecs(r, [...(e.dataTransfer?.files ?? [])]) })
  $('#rec-pick').addEventListener('click', async () => {
    toast('پنجرهٔ انتخاب فایل در Finder باز شد', 'ممکن است پشت پنجره‌های دیگر باشد')
    const res = await fetch('/api/production/pick', { method: 'POST' }).then(x => x.json()).catch(() => ({ files: [] }))
    for (const f of res.files) if (!list.some(x => x.path === f.path)) list.push({ ...f, note: '' })
    saveRecs(r.code); renderRecs(r.code)
  })
}

function spendBox(run) {
  if (!run.caps) return ''
  const sp = run.spend ?? {}
  const row = (key, label) => {
    const cap = run.caps[key], used = sp[key]
    const p = cap > 0 && used !== null && used !== undefined ? Math.min(100, (used / cap) * 100) : 0
    return `<div class="spend-row"><span>${label}</span><div class="pbar ${p >= 100 ? 'failed' : p > 80 ? 'paused' : ''}"><i style="width:${Math.max(2, p)}%"></i></div><b class="num">${usd(used)} / ${usd(cap)}</b></div>`
  }
  const hit = run.capHit
    ? `<div class="banner err"><b>سقف ${run.capHit === 'fal' ? 'fal' : 'Hedra'} رد شد؛ فرایند مکث شد.</b> سقف تازه بگذار و ادامه بده، یا متوقفش کن.
        <div class="cap-raise"><label>fal $<input type="number" id="raise-fal" min="0" step="0.25" value="${Math.ceil((Math.max(run.caps.fal, sp.fal ?? 0) + 1) * 4) / 4}"></label>
        <label>Hedra $<input type="number" id="raise-hedra" min="0" step="0.25" value="${Math.ceil((Math.max(run.caps.hedra, sp.hedra ?? 0) + 0.5) * 4) / 4}"></label>
        <button type="button" class="btn primary sm" id="raise-go">بالا بردن سقف و ادامه</button></div></div>`
    : ''
  return `<div class="box"><h5>${I('wallet', 14)}هزینه تا اینجا ${sp.at ? `<span class="t3">(${hhmm(sp.at)})</span>` : ''}</h5>${row('fal', 'fal')}${row('hedra', 'Hedra')}
    <div class="t3" style="font-size:11.5px">${isAg(run) ? `مدل: ${esc(modelLabel(run.model))} در Antigravity · بدون مصرف توکن Claude` : `Claude این فرایند: ${usd(run.usage?.cost)} · ${compact(run.usage?.tokens)} توکن`}</div></div>${hit}`
}

async function raiseCaps(id) {
  const fal = Number($('#raise-fal').value), hedra = Number($('#raise-hedra').value)
  const res = await fetch(`/api/runs/${encodeURIComponent(id)}/caps`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ fal, hedra }) })
  if (!res.ok) return toast('سقف عوض نشد', (await res.json()).error, 'err')
  const r = await fetch(`/api/runs/${encodeURIComponent(id)}/resume`, { method: 'POST' })
  const d = await r.json()
  if (!r.ok) return toast('سقف عوض شد، ولی کار ادامه پیدا نکرد', d.error, 'err')
  upsertRun(d)
}

// ——— landscape (16:9) versions ———
const mmss = sec => (sec === null || sec === undefined ? '—' : `${fa(Math.floor(sec / 60))}:${String(sec % 60).padStart(2, '0').replace(/\d/g, x => '۰۱۲۳۴۵۶۷۸۹'[x])}`)

function renderLandscape(d) {
  const list = d.landscape ?? []
  const el = $('#landscape')
  if (!el) return
  const kindF = S.landKind ?? 'all'
  const shown = list.filter(x => kindF === 'all' || x.kind === kindF)
  const limit = S.landAll ? shown.length : 6
  const ytState = x => {
    if (!x.youtube) return ''
    const st = x.youtube.privacy === 'public' ? ['عمومی', 'ok'] : x.youtube.privacy === 'private' ? ['زمان‌بندی/خصوصی', 'warn'] : [x.youtube.privacy ?? 'ثبت شده', '']
    return `<span class="pill xs ${st[1]}">${esc(st[0])}</span>`
  }
  el.innerHTML = `
    <div class="tv-tools">
      <div class="chips" role="group" aria-label="نوع">${[['all', 'همه'], ['tv', 'تلویزیون'], ['youtube', 'یوتیوب']].map(([v, l]) => `<button type="button" data-landkind="${v}" aria-pressed="${kindF === v}">${l}</button>`).join('')}</div>
      <span class="t3" style="font-size:11.5px">${fa(list.filter(x => !x.youtube).length)} هنوز روی یوتیوب نیست</span>
    </div>
    ${shown.length ? `<div class="list">${shown.slice(0, limit).map(x => `<div class="tv" data-land="${esc(x.key)}" tabindex="0" role="button" aria-label="${esc(x.code)} ${esc(x.topic)}">
        ${x.thumb ? `<img src="${media(x.thumb)}" alt="" loading="lazy" />` : '<span class="ph"></span>'}
        <div class="body"><div class="ttl">${code(x.code)} ${esc(x.topic)}</div>
          <div class="meta"><span>${x.kind === 'tv' ? 'تلویزیون' : 'یوتیوب'}</span>·<span class="num">${mmss(x.seconds)}</span>·${x.cloud ? `<a href="${esc(x.cloud)}" target="_blank" rel="noopener" title="روی سرور رسانه">${I('cloud', 12)}سرور رسانه</a>` : '<span title="روی سرور نیست">بدون سرور رسانه</span>'}${x.youtube ? `·<a href="https://youtu.be/${esc(x.youtube.id)}" target="_blank" rel="noopener" title="باز کردن در یوتیوب">${I('youtube', 12)} ${esc(x.youtube.when)}${x.youtube.views !== null ? ` · ${fa(x.youtube.views)} ویو` : ''}</a>` : ''}</div></div>
        ${x.youtube ? ytState(x) : `<button type="button" class="btn sm" data-ytup="${esc(x.key)}">${I('upload', 14)}یوتیوب</button>`}
      </div>`).join('')}</div>
      ${shown.length > limit ? `<button type="button" class="btn ghost more" data-landall="1">نمایش ${fa(shown.length - limit)} مورد دیگر</button>` : ''}` : '<div class="empty">هنوز نسخهٔ افقی‌ای نیست</div>'}
    <div class="t3" style="font-size:11.5px;margin-top:var(--sp-3)">نسخهٔ تازه از دکمهٔ «نسخهٔ افقی» در جزئیات هر ردیف ساخته می‌شود.</div>`
  $('#land-count').textContent = fa(list.length)
}

/** The user's own cadence rule (48 h after the last scheduled YouTube video, 17:00 UTC) — only filled in on request. */
function cadenceTime() {
  const sched = (S.data.events ?? []).filter(e => e.platform === 'yt').map(e => Date.parse(e.ts)).filter(Boolean)
  const base = Math.max(Date.now(), ...sched)
  const t = new Date(base + 48 * 3600e3)
  t.setUTCHours(17, 0, 0, 0)
  if (t.getTime() < base + 24 * 3600e3) t.setUTCDate(t.getUTCDate() + 1)
  return t.toISOString().slice(0, 16)
}

function showLandscape(key, isUpload) {
  const x = (S.data.landscape ?? []).find(v => v.key === key)
  if (!x) return
  S.drawer = { type: 'land', key }
  openDrawer('detail')
  S.drawer = { type: 'land', key }
  $('#detail-title').innerHTML = `${I(x.kind === 'tv' ? 'tv' : 'youtube', 17)} ${code(x.code)} ${esc(x.topic)}`
  const priv = store.get('ytPrivacy', 'scheduled')
  $('#detail-body').innerHTML = `
    <div class="media"><video controls preload="metadata" playsinline src="${media(x.file)}#t=0.1" style="max-height:none;width:100%"></video></div>
    <dl class="kv"><dt>فایل</dt><dd><bdi dir="ltr" class="t3" style="font-family:var(--mono);font-size:12px">${esc(x.file)}</bdi></dd><dt>مدت</dt><dd>${mmss(x.seconds)}</dd>
      <dt>سرور رسانه</dt><dd>${x.cloud ? `<a href="${esc(x.cloud)}" target="_blank" rel="noopener" dir="ltr">${esc(x.cloud.split('/').pop())}</a>` : 'روی سرور نیست'}</dd>
      <dt>یوتیوب</dt><dd>${x.youtube ? `<a href="https://youtu.be/${esc(x.youtube.id)}" target="_blank" rel="noopener" dir="ltr">${esc(x.youtube.id)}</a> · ${esc(x.youtube.when)}` : 'هنوز آپلود نشده'}</dd></dl>
    ${x.youtube ? '' : `<div class="box"><h5>${I('youtube', 14)}آپلود روی یوتیوب، همین فایل بدون تغییر</h5>
      <div class="seg" role="group" id="yt-priv">${[['scheduled', 'clock', 'زمان‌بندی'], ['public', 'send', 'عمومی همین حالا'], ['unlisted', 'link', 'Unlisted']].map(([v, ic, l]) => `<button type="button" data-priv="${v}" class="${priv === v ? 'on' : ''}" aria-pressed="${priv === v}">${I(ic, 14)}${l}</button>`).join('')}</div>
      <div class="yt-when" id="yt-when-wrap" style="${priv === 'scheduled' ? '' : 'display:none'}">
        <label class="t3" style="font-size:12px" for="yt-when">زمان انتشار (UTC) را خودت تعیین کن</label>
        <div class="row" style="flex-wrap:wrap"><input type="datetime-local" id="yt-when" dir="ltr" /><button type="button" class="btn ghost sm" id="yt-cadence" title="۴۸ ساعت بعد از آخرین ویدیوی زمان‌بندی‌شده، ساعت ۱۷:۰۰ UTC">${I('clock', 14)}طبق قاعدهٔ ۴۸ ساعت پر کن</button></div>
      </div>
      <div class="t3" style="font-size:12px;margin-top:8px">فرایند عنوان و توضیحات را به سبک آپلودهای قبلی می‌نویسد و پیش از آپلود برای تأیید تو می‌آورد.</div></div>`}`
  $('#detail-foot').innerHTML = `${x.youtube ? '' : split(`<button type="button" class="btn primary" id="yt-go">${I('upload', 15)}شروع آپلود</button>`, 'yt-upload')}<button type="button" class="btn ghost" data-open="${esc(x.file)}">${I('video', 15)}QuickTime</button><button type="button" class="btn ghost" data-close>بستن</button>`
  $$('#yt-priv [data-priv]').forEach(b => b.addEventListener('click', () => {
    store.set('ytPrivacy', b.dataset.priv)
    $$('#yt-priv [data-priv]').forEach(o => { o.classList.toggle('on', o === b); o.setAttribute('aria-pressed', String(o === b)) })
    $('#yt-when-wrap').style.display = b.dataset.priv === 'scheduled' ? '' : 'none'
  }))
  $('#yt-cadence')?.addEventListener('click', () => { $('#yt-when').value = cadenceTime() })
  $('#yt-go')?.addEventListener('click', e => {
    const privacy = store.get('ytPrivacy', 'scheduled')
    const when = $('#yt-when')?.value
    if (privacy === 'scheduled' && !when) { $('#yt-when')?.focus(); return toast('زمان انتشار را تعیین کن', 'برای زمان‌بندی، تاریخ و ساعت (UTC) لازم است', 'err') }
    act('yt-upload', { key, privacy, publishAt: when ? `${when.replace('T', ' ')}` : null }, e.currentTarget)
  })
  if (isUpload) $('#yt-go')?.focus()
}

// ——— files for the advisor's idea / Q&A modes (footage or references) ———
const fileIcon = k => I(({ 'ویدیو': 'video', 'صدا': 'headphones', 'زیرنویس': 'chat', 'تصویر': 'image', 'متن/سند': 'file' })[k] ?? 'paperclip', 16)
const sizeOf = n => (n > 1e9 ? `${(n / 1e9).toFixed(1)} GB` : n > 1e6 ? `${(n / 1e6).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1e3))} KB`)
const guessKind = name => {
  const e = name.toLowerCase().split('.').pop()
  return ['mp4', 'mov', 'm4v', 'webm', 'mkv'].includes(e) ? 'ویدیو' : ['mp3', 'wav', 'm4a', 'aac', 'flac', 'ogg'].includes(e) ? 'صدا'
    : ['srt', 'vtt'].includes(e) ? 'زیرنویس' : ['jpg', 'jpeg', 'png', 'webp', 'gif', 'heic'].includes(e) ? 'تصویر'
      : ['txt', 'md', 'pdf', 'docx', 'doc', 'rtf'].includes(e) ? 'متن/سند' : 'فایل'
}

function renderIdeaFiles() {
  const el = $('#idea-files')
  if (!el) return
  const list = S.ideaFiles ?? []
  el.innerHTML = list.map((f, i) => `<div class="ifile${f.path ? '' : ' up'}" title="${esc(f.path ?? f.name)}">
    <span class="ic">${fileIcon(f.kind)}</span><span class="nm">${esc(f.name)}</span><span class="t3 sz">${f.path ? sizeOf(f.size) : `${Math.round((f.progress ?? 0) * 100)}٪`}</span>
    ${f.path ? `<button type="button" data-ifile="${i}" aria-label="حذف">${I('x', 13)}</button>` : ''}${f.path ? '' : `<i style="width:${Math.round((f.progress ?? 0) * 100)}%"></i>`}</div>`).join('')
  el.querySelectorAll('[data-ifile]').forEach(b => b.addEventListener('click', () => { list.splice(Number(b.dataset.ifile), 1); renderIdeaFiles() }))
}

function ensureFileMode() {
  if (chatMode() === 'chat' || chatMode() === 'telegram') { store.set('chatMode', 'idea'); renderChatMode(); toast('حالت «ایدهٔ موردی» شد', 'فایل‌ها برای ایده و پرسش و پاسخ به کار می‌روند') }
}

function addIdeaFiles(fileList) {
  ensureFileMode()
  S.ideaFiles ??= []
  const batch = S.ideaBatch ??= `${Date.now()}`
  for (const file of fileList) {
    const item = { name: file.name, size: file.size, kind: guessKind(file.name), progress: 0, path: null }
    S.ideaFiles.push(item)
    const xhr = new XMLHttpRequest()
    xhr.open('POST', `/api/ideas/upload?batch=${encodeURIComponent(batch)}&name=${encodeURIComponent(file.name)}`)
    xhr.upload.onprogress = e => { if (e.lengthComputable) { item.progress = e.loaded / e.total; renderIdeaFiles() } }
    xhr.onload = () => {
      if (xhr.status === 200) Object.assign(item, JSON.parse(xhr.responseText))
      else { S.ideaFiles.splice(S.ideaFiles.indexOf(item), 1); toast('فایل بارگذاری نشد', file.name, 'err') }
      renderIdeaFiles()
    }
    xhr.onerror = () => { S.ideaFiles.splice(S.ideaFiles.indexOf(item), 1); renderIdeaFiles(); toast('آپلود قطع شد', file.name, 'err') }
    xhr.send(file)
  }
  renderIdeaFiles()
}

async function pickIdeaFiles() {
  ensureFileMode()
  toast('پنجرهٔ انتخاب فایل در Finder باز شد')
  const r = await fetch('/api/ideas/pick', { method: 'POST' }).then(x => x.json()).catch(() => ({ files: [] }))
  S.ideaFiles ??= []
  S.ideaFiles.push(...r.files.map(f => ({ ...f })))
  renderIdeaFiles()
}

// ——— collaborators ———
const MAX_COLLABS = 5

const addCollabForm = id => `<form class="collab-add" data-collab-form="${id}">
  <input name="nick" placeholder="نام مستعار (مثلاً سارا)" required aria-label="نام مستعار" />
  <input name="username" dir="ltr" placeholder="@username" required aria-label="نام کاربری اینستاگرام" />
  <button class="btn sm" type="submit">${I('plus', 14)}افزودن</button>
</form>`

async function addCollab(form) {
  const body = Object.fromEntries(new FormData(form))
  const res = await fetch('/api/collaborators', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
  const r = await res.json()
  if (!res.ok) return toast('کولب اضافه نشد', r.error, 'err')
  S.collabs = r
  form.reset()
  toast('به فهرست کولب‌ها اضافه شد', `${body.nick} (@${String(body.username).replace(/^@/, '')})`, 'ok')
  renderCollabs()
  if (S.drawer?.type === 'publish') renderPublishList()
}

function renderCollabs() {
  const el = $('#collabs')
  if (!el) return
  el.innerHTML = `${addCollabForm('section')}
    <div class="collabs">${S.collabs.map(c => `<a class="collab" href="https://www.instagram.com/${esc(c.username)}/" target="_blank" rel="noopener" title="@${esc(c.username)}"><span class="avatar">${esc([...c.nick][0] ?? '')}</span>${esc(c.nick)}<span class="u">@${esc(c.username)}</span></a>`).join('')}</div>
    <div class="t3" style="font-size:11.5px;margin-top:10px">فهرست در <bdi dir="ltr">Series 1/COLLABORATORS.md</bdi> است. سقف API: ۵ کولب برای هر پست.</div>`
  $('#collab-n').textContent = fa(S.collabs.length)
}

function renderPublishList() {
  const q = norm($('#collab-q')?.value ?? '')
  const list = S.collabs.filter(c => !q || norm(`${c.nick} ${c.username}`).includes(q))
  $('#collab-list').innerHTML = list.length
    ? list.map(c => `<label class="check${S.picked.has(c.username) ? ' on' : ''}"><input type="checkbox" value="${esc(c.username)}" ${S.picked.has(c.username) ? 'checked' : ''} /><span><b>${esc(c.nick)}</b><bdi dir="ltr" class="t3">@${esc(c.username)}</bdi></span></label>`).join('')
    : '<div class="empty">کسی پیدا نشد</div>'
  $('#collab-count').textContent = `${fa(S.picked.size)} از ${fa(MAX_COLLABS)}`
  $('#collab-count').classList.toggle('full', S.picked.size >= MAX_COLLABS)
}

function showPublish(c, series) {
  const r = S.data.rows.find(x => x.code === c && (!series || x.series === series))
  if (!r) return
  S.picked = new Set(store.get('lastCollabs', []).filter(u => S.collabs.some(x => x.username === u)).slice(0, MAX_COLLABS))
  S.drawer = { type: 'publish', code: c, series }
  openDrawer('detail')
  S.drawer = { type: 'publish', code: c, series }
  $('#detail-title').innerHTML = `${I('send', 17)} انتشار ${code(r.code)}`
  $('#detail-body').innerHTML = `
    ${dcard(r, r.hook)}
    <div class="box">
      <h5 style="display:flex;align-items:center;gap:8px">${I('users', 14)}کولب‌های این پست <span class="count" id="collab-count"></span>
        <span class="grow"></span><button class="btn ghost sm" type="button" id="collab-none">هیچ‌کدام</button></h5>
      <label class="search" style="margin-bottom:8px">${I('search', 16)}<input id="collab-q" type="search" placeholder="جست‌وجوی نام یا نام کاربری…" autocomplete="off" aria-label="جست‌وجوی کولب" /></label>
      <div class="checks" id="collab-list"></div>
    </div>
    <div class="box"><h5>${I('plus', 14)}اکانت تازه به فهرست کولب‌ها</h5>${addCollabForm('publish')}</div>
    <div class="t3" style="font-size:12px">با زدن دکمه، فرایند انتشار بی‌درنگ شروع می‌شود و پیش از انتشار، فایل، کاور، کپشن و همین کولب‌ها را برای تأیید تو خلاصه می‌کند.</div>`
  $('#detail-foot').innerHTML = `${split(`<button type="button" class="btn primary" data-act="publish" data-confirm="1" data-code="${esc(r.code)}" data-series="${r.series}">${I('send', 15)}شروع فرایند انتشار</button>`, 'publish')}<button type="button" class="btn ghost" data-close>انصراف</button>`
  renderPublishList()
  $('#collab-q').addEventListener('input', renderPublishList)
  $('#collab-none').addEventListener('click', () => { S.picked.clear(); store.set('lastCollabs', []); renderPublishList() })
  $('#collab-list').addEventListener('change', e => {
    const u = e.target.value
    if (e.target.checked) {
      if (S.picked.size >= MAX_COLLABS) { e.target.checked = false; return toast('حداکثر ۵ کولب', 'API اینستاگرام بیشتر از ۵ نفر را نمی‌پذیرد', 'err') }
      S.picked.add(u)
    } else S.picked.delete(u)
    store.set('lastCollabs', [...S.picked])
    e.target.closest('.check').classList.toggle('on', e.target.checked)
    $('#collab-count').textContent = `${fa(S.picked.size)} از ${fa(MAX_COLLABS)}`
    $('#collab-count').classList.toggle('full', S.picked.size >= MAX_COLLABS)
  })
}

// ——— events ———
function copyFlash(btn) {
  if (!btn?.classList.contains('copy')) return
  const span = btn.querySelector('span'), was = span?.textContent
  btn.classList.add('done'); if (span) span.textContent = 'کپی شد'
  setTimeout(() => { btn.classList.remove('done'); if (span) span.textContent = was }, 1600)
}

function bind() {
  document.addEventListener('change', e => {
    if (onSourceChange(e.target)) return
    if (e.target.id !== 'src-del-trash' || !S.srcDel) return
    S.srcDel.trash = e.target.checked
    renderSources(S.data)
  })
  document.addEventListener('click', e => {
    const pb = e.target.closest('[data-pop]')
    if (pb) {
      e.stopPropagation()
      const pop = $(`#${pb.dataset.pop}`), open = !pop.classList.contains('open')
      closePops(pop)
      pop.classList.toggle('open', open); pb.setAttribute('aria-expanded', String(open))
      return
    }
    if (!e.target.closest('.pop')) closePops()
    const t = e.target.closest('[data-tab],[data-goto],[data-history],[data-chat],[data-preview],[data-folrange],[data-pfilter],[data-psort],[data-landall],[data-sheetarc],[data-archivevideo],[data-mchip],[data-srcdel],[data-srcdelgo],[data-srcdelno],[data-castedit],[data-copysheet],[data-viewsheet],[data-landkind],[data-ytup],[data-landplay],[data-land],[data-convert],[data-run],[data-runctl],[data-act],[data-open],[data-detail],[data-ev],[data-day],[data-month],[data-sort],[data-series-filter],[data-showall],[data-close],[data-srcfilter],[data-action]')
    if (!t) return
    if (t.dataset.tab) return showTab(t.dataset.tab)
    if (t.dataset.goto) { closePops(); showTab(t.dataset.goto); if (t.dataset.anchor) setTimeout(() => scrollToEl($(t.dataset.anchor)), 30); return }
    if (t.dataset.history) { e.stopPropagation(); S.lastFocus = t; return window.RunHistory?.open() }
    if (t.dataset.chat) { S.lastFocus = t; return openDrawer('chat') }
    if (t.dataset.preview) { S.lastFocus = t; return showPreview(t.dataset.preview, t.dataset.title ?? '', t.dataset.poster) }
    if (t.dataset.folrange) { S.folRange = t.dataset.folrange; store.set('folRange', S.folRange); return renderInsights(S.data) }
    if (t.dataset.pfilter) { S.postFilter = t.dataset.pfilter; store.set('postFilter', S.postFilter); return renderInsights(S.data) }
    if (t.dataset.psort) {
      const k = t.dataset.psort
      S.postSort = S.postSort.key === k ? { key: k, dir: -S.postSort.dir } : { key: k, dir: k === 'post' ? 1 : -1 }
      store.set('postSort', S.postSort)
      renderInsights(S.data)
      return $(`[data-psort="${k}"]`)?.focus()
    }
    if (t.dataset.landall) { S.landAll = true; return renderLandscape(S.data) }
    if (t.dataset.sheetarc) {
      e.stopPropagation()
      S.sheetArchive = t.dataset.sheetarc === '1'
      return renderRecordings(S.data)
    }
    if (t.dataset.archivevideo) {
      e.stopPropagation()
      const v = t.dataset.archivevideo, on = t.dataset.on === '1'
      t.disabled = true
      fetch('/api/recordings/archive', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ video: v, archived: on }) })
        .then(async res => {
          if (!res.ok) throw new Error((await res.json()).error ?? '')
          toast(on ? 'بایگانی شد' : 'بازگردانده شد', on ? `اسکریپت‌های ${v} در آرشیو است` : `اسکریپت‌های ${v} دوباره در فهرست است`, 'ok')
          load()
        })
        .catch(err => { t.disabled = false; toast('انجام نشد', err.message, 'err') })
      return
    }
    if ('castedit' in t.dataset) {
      e.stopPropagation()
      S.castEdit = t.dataset.castedit || null
      renderRecordings(S.data)
      if (S.castEdit) $('.cast-form input')?.select()
      return
    }
    if (t.dataset.mchip) {
      e.stopPropagation()
      return openModelPop(t)
    }
    if (t.dataset.srcdel || t.dataset.srcdelgo || t.dataset.srcdelno) {
      e.stopPropagation()
      return deleteSourceFlow(t)
    }
    if (t.dataset.copysheet) {
      e.stopPropagation()
      const s = S.data.recordings.find(x => x.id === t.dataset.copysheet)
      copyText(s?.text ?? '').then(ok => {
        if (ok && s) { copyFlash(t); toast('اسکریپت کپی شد', `${s.person} · ${s.video}`, 'ok') }
        else toast('کپی نشد', 'متن را باز کن و دستی کپی کن', 'err')
      })
      return
    }
    if (t.dataset.viewsheet) {
      e.stopPropagation()
      S.sheetOpen ??= new Set()
      const id = t.dataset.viewsheet
      if (S.sheetOpen.has(id)) S.sheetOpen.delete(id); else S.sheetOpen.add(id)
      renderRecordings(S.data)
      if (S.drawer?.type === 'detail') refreshDetail()
      return
    }
    if (t.dataset.landkind) { S.landKind = t.dataset.landkind; return renderLandscape(S.data) }
    if (t.dataset.ytup) { e.stopPropagation(); S.lastFocus = t; return showLandscape(t.dataset.ytup, true) }
    if (t.dataset.landplay || t.dataset.land) {
      if (e.target.closest('a')) return // links inside a row open as links
      S.lastFocus = t; return showLandscape(t.dataset.landplay ?? t.dataset.land)
    }
    if (t.dataset.convert) { e.stopPropagation(); S.lastFocus = t; return showConvert(t.dataset.convert, t.dataset.series) }
    if (t.dataset.runctl) { e.stopPropagation(); return runCtl(t.dataset.id, t.dataset.runctl, t) }
    if (t.dataset.run) { e.stopPropagation(); S.lastFocus = t; return showRun(t.dataset.run) }
    if (t.dataset.act === 'produce' && !t.dataset.confirm) {
      e.stopPropagation()
      S.lastFocus = t
      return showProduce(t.dataset.code, t.dataset.series)
    }
    if (t.dataset.act === 'produce' && t.dataset.confirm) {
      e.stopPropagation()
      const recs = recsOf(t.dataset.code)
      if (recs.some(x => !x.path)) return toast('صبر کن بارگذاری ضبط‌ها تمام شود')
      const row = S.data.rows.find(x => x.code === t.dataset.code)
      if (row && isRecorded(row) && !recs.length && !confirm('این ویدیو ضبط واقعی لازم دارد ولی هیچ فایلی اضافه نکردی. بدون ضبط شروع شود؟ (فرایند فقط می‌تواند آماده‌سازی کند و منتظر ضبط‌ها بماند)')) return
      return act('produce', { code: t.dataset.code, series: t.dataset.series, caps: { ...S.caps }, imageTools: imgPick(), logos: [...logoPick('instagram')], recordings: recs.map(x => ({ path: x.path, note: x.note })), ...wishValue() }, t)
    }
    if (t.dataset.act === 'convert' && t.dataset.confirm) {
      e.stopPropagation()
      return act('convert', { code: t.dataset.code, series: t.dataset.series, target: S.convertTarget, caps: { ...S.caps }, logos: [...logoPick(S.convertTarget)] }, t)
    }
    if (t.dataset.act === 'publish' && !t.dataset.confirm) {
      e.stopPropagation()
      S.lastFocus = t
      return showPublish(t.dataset.code, t.dataset.series)
    }
    if (t.dataset.act === 'expand') {
      e.stopPropagation()
      S.lastFocus = t
      const src = t.dataset.source !== undefined ? S.data.sources[Number(t.dataset.source)] : undefined
      return window.Assist.showExpand(src?.code)
    }
    if (t.dataset.act) {
      e.stopPropagation()
      if (t.dataset.confirm) return act('publish', { code: t.dataset.code, series: t.dataset.series, collaborators: [...S.picked] }, t)
      const src = t.dataset.source !== undefined ? S.data.sources[Number(t.dataset.source)] : undefined
      return act(t.dataset.act, { code: t.dataset.code, series: t.dataset.series, source: src }, t)
    }
    if (t.dataset.srcfilter !== undefined) { S.srcCat = t.dataset.srcfilter === '*' ? null : t.dataset.srcfilter; return renderSources(S.data) }
    if (t.dataset.action === 'src-auto') return autoCategory()
    if (t.dataset.action === 'src-uncat') return setSrcCategory([...srcPick()], '').then(ok => { if (ok) { srcPick().clear(); renderSources(S.data) } })
    if (t.dataset.action === 'src-clear') { srcPick().clear(); return renderSources(S.data) }
    if (t.dataset.action === 'src-expand') { S.lastFocus = t; return window.Assist.showExpand([...srcPick()]) }
    if (t.dataset.action === 'expand') { S.lastFocus = t; return window.Assist.showExpand() }
    if (t.dataset.open) { e.preventDefault(); e.stopPropagation(); return openFile(t.dataset.open) }
    if (t.dataset.close !== undefined) return closeDrawer()
    if (t.dataset.detail) { if (e.target.closest('a')) return; S.lastFocus = t; return showDetail(t.dataset.detail, t.dataset.series || undefined) }
    if (t.dataset.ev) { S.lastFocus = t; return showEvent(S.evIndex[Number(t.dataset.ev)]) }
    if (t.dataset.day) {
      const list = S.data.events.filter(x => dayKey(tsDate(x.ts)) === t.dataset.day)
      S.lastFocus = t
      S.drawer = { type: 'day' }; openDrawer('detail'); S.drawer = { type: 'day' }
      $('#detail-title').textContent = new Date(`${t.dataset.day}T12:00:00`).toLocaleDateString(G, { dateStyle: 'full' })
      const base = S.evIndex.length
      S.evIndex = S.evIndex.concat(list)
      $('#detail-body').innerHTML = `<div class="list" style="gap:6px">${list.map((x, i) => `<button type="button" class="ev lg ${x.platform}${x.kind === 'scheduled' ? ' scheduled' : ''}" ${x.code ? `data-detail="${esc(x.code)}" data-series="${x.series ?? ''}"` : `data-ev="${base + i}"`}><span class="lbl">${x.code ? code(x.code) + ' ' : ''}${esc(x.title)}</span><span class="m">${compact(x.metric)}</span></button>`).join('')}</div>`
      $('#detail-foot').innerHTML = ''
      return
    }
    if (t.dataset.month !== undefined) {
      const n = Number(t.dataset.month)
      const now = new Date()
      S.month = n === 0 ? new Date(now.getFullYear(), now.getMonth(), 1) : new Date(S.month.getFullYear(), S.month.getMonth() + n, 1)
      renderCalendar(S.data)
      return $(`[data-month="${n}"]`)?.focus()
    }
    if (t.dataset.sort) {
      const k = t.dataset.sort
      S.sort = S.sort.key === k ? { key: k, dir: -S.sort.dir } : { key: k, dir: k === 'reach' || k.endsWith('Iso') ? -1 : 1 }
      store.set('sort', S.sort)
      renderTable(S.data)
      return $(`[data-sort="${k}"]`)?.focus()
    }
    if (t.dataset.seriesFilter) { S.series = t.dataset.seriesFilter; store.set('series', S.series); return renderTable(S.data) }
    if (t.dataset.showall) { S.showAll[t.dataset.showall] = true; return renderQueue(S.data) }
  })

  document.addEventListener('keydown', e => {
    const typing = /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName ?? '') || document.activeElement?.isContentEditable
    if (e.key === 'Escape') {
      if (window.Palette?.isOpen() || window.RunHistory?.isOpen()) return
      if ($('.pop.open')) { const p = $('.pop.open'); closePops(); $(`[data-pop="${p.id}"]`)?.focus(); return }
      if (S.drawer) return closeDrawer()
    }
    if (typing || e.metaKey || e.ctrlKey || e.altKey) return
    if (window.Palette?.isOpen() || window.RunHistory?.isOpen()) return
    if (e.key === '/') { e.preventDefault(); showTab('production'); $('#q').focus(); return }
    if (e.key === 'c' && !S.drawer) { S.lastFocus = document.activeElement; return openDrawer('chat') }
    const n = '12345'.indexOf(e.key) >= 0 ? '12345'.indexOf(e.key) : '۱۲۳۴۵'.indexOf(e.key)
    if (n >= 0 && !S.drawer) { e.preventDefault(); return showTab(TABS[n]) }
    const a = document.activeElement
    if ((e.key === 'Enter' || e.key === ' ') && a && (a.classList.contains('qcard') || a.classList.contains('run') || a.classList.contains('tv') || a.classList.contains('history-link') || a.matches('th.sortable') || a.classList.contains('li') && a.classList.contains('click'))) { e.preventDefault(); a.click() }
  })
  // arrow keys inside the tab bar (RTL: right = previous)
  $('.tabs').addEventListener('keydown', e => {
    if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(e.key) || !e.target.classList.contains('tab')) return
    e.preventDefault()
    const i = TABS.indexOf(S.tab)
    const j = e.key === 'Home' ? 0 : e.key === 'End' ? TABS.length - 1 : (i + (e.key === (LANG === 'en' ? 'ArrowRight' : 'ArrowLeft') ? 1 : -1) + TABS.length) % TABS.length
    showTab(TABS[j], { focusTab: true })
  })

  document.addEventListener('change', async e => {
    if (e.target.id === 'report-pick') {
      const v = e.target.value
      if (!v) { S.report = null; return renderInsights(S.data) }
      const [kind, name] = [v.slice(0, 2), v.slice(3)]
      const r = await fetch(`/api/report?kind=${kind}&name=${encodeURIComponent(name)}`).then(x => x.json())
      S.report = { key: v, text: r.text }
      renderInsights(S.data)
    }
  })
  document.addEventListener('click', e => {
    if (e.target.closest('#report-close')) { S.report = null; renderInsights(S.data) }
  })

  document.addEventListener('submit', e => {
    const f = e.target.closest('[data-collab-form]')
    if (!f) return
    e.preventDefault()
    addCollab(f)
  })

  let qt
  $('#q').addEventListener('input', e => { clearTimeout(qt); qt = setTimeout(() => { S.q = e.target.value; renderQueue(S.data) }, 150) })
  $('#scrim').addEventListener('click', closeDrawer)
  $('#chat-btn').addEventListener('click', () => { S.lastFocus = $('#chat-btn'); openDrawer('chat') })
  $('#pal-btn').addEventListener('click', () => window.Palette?.open())
  $('#chat-send').addEventListener('click', sendChat)
  $$('#chat-modes button').forEach(b => b.addEventListener('click', () => { store.set('chatMode', b.dataset.mode); renderChatMode() }))
  $('#chat-sb').addEventListener('change', e => store.set('chatStoryboard', e.target.checked))
  renderChatMode()
  $('#idea-pick').addEventListener('click', pickIdeaFiles)
  $('#chat-input').addEventListener('paste', e => {
    const files = [...(e.clipboardData?.files ?? [])]
    if (files.length && chatMode() === 'telegram') { e.preventDefault(); return window.Assist.addTgFiles(files) }
    if (files.length && chatMode() !== 'chat') { e.preventDefault(); addIdeaFiles(files) }
  })
  $('#chat-input').addEventListener('keydown', e => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); sendChat() } })
  $('#chat-clear').addEventListener('click', () => { if (chatMode() === 'telegram') return window.Assist.clearTg(); S.chat = []; S.chatPending = null; store.set('chat', S.chat); renderChat() })
  $('#chat-apply').addEventListener('click', e => S.chat.length ? act('apply-chat', { messages: S.chat }, e.currentTarget) : toast('هنوز گفتگویی نیست'))
  window.addEventListener('hashchange', () => showTab(location.hash.slice(1)))

  bindIntake()
}

// ——— source intake: drop, pick or link → the model names it ———
const fmtSize = n => (n >= 1e9 ? `${(n / 1e9).toFixed(1)} GB` : n >= 1e6 ? `${Math.round(n / 1e6)} MB` : `${Math.max(1, Math.round(n / 1e3))} KB`)

function intakeCard(label, detail) {
  const el = document.createElement('div')
  el.className = 'intake'
  el.innerHTML = '<span class="spin"></span><div class="what"><b></b><span></span><div class="bar"><i></i></div></div>'
  $('b', el).textContent = label
  $('.what > span', el).textContent = detail
  $('#intakes').prepend(el)
  showTab('sources')
  return {
    el,
    progress: f => { const b = $('.bar i', el); if (b) b.style.width = `${Math.round(f * 100)}%` },
    status: t => { $('.what > span', el).textContent = t },
    done: (ok, title, detail2) => {
      el.classList.add(ok ? 'ok' : 'err')
      $('.spin', el)?.replaceWith(Object.assign(document.createElement('span'), { innerHTML: I(ok ? 'check' : 'alert', 18), style: `color:var(--${ok ? 'ok' : 'danger'});display:inline-flex` }))
      $('b', el).textContent = title
      $('.what > span', el).textContent = detail2
      $('.bar', el)?.remove()
      setTimeout(() => el.remove(), ok ? 20000 : 60000)
    },
  }
}

function upload(file, batch, onProgress) {
  return new Promise((ok, fail) => {
    const xhr = new XMLHttpRequest()
    xhr.open('POST', `/api/sources/upload?batch=${encodeURIComponent(batch)}&name=${encodeURIComponent(file.name)}`)
    xhr.upload.onprogress = e => e.lengthComputable && onProgress(e.loaded / e.total)
    xhr.onload = () => (xhr.status === 200 ? ok(JSON.parse(xhr.responseText)) : fail(new Error(xhr.responseText)))
    xhr.onerror = () => fail(new Error('آپلود قطع شد'))
    xhr.send(file)
  })
}

const intakes = new Map()

async function startIntake(body, card) {
  card.status('مدل در حال شناسایی منبع و تعیین کد و عنوان…')
  card.progress(1)
  const hint = $('#src-hint').value.trim()
  const res = await fetch('/api/sources/intake', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ ...body, hint, model: S.modelOnce['source-intake'] }) })
  $('#src-hint').value = ''
  const r = await res.json()
  if (!res.ok) throw new Error(r.error)
  delete S.modelOnce['source-intake']
  refreshChips()
  intakes.set(r.id, card)
  pollIntake(r.id, 0)
}

function pollIntake(id, n) {
  setTimeout(async () => {
    if (!intakes.has(id)) return
    const r = await fetch(`/api/sources/intake?id=${encodeURIComponent(id)}`).then(x => x.json()).catch(() => null)
    if (r && r.ok !== undefined) return onIntake(r)
    if (r?.state === 'pending' && n === 3) intakes.get(id)?.status('مدل هنوز در حال کار است…')
    pollIntake(id, n + 1)
  }, 5000)
}

function onIntake(r) {
  const card = intakes.get(r.id)
  if (!card) return
  intakes.delete(r.id)
  if (r.ok) {
    card.done(true, `${r.code} · ${r.title}`, `${r.kind} · ${r.path}`)
    toast('منبع تازه اضافه شد', `${r.code}: ${r.title}`, 'ok')
  } else {
    card.done(false, 'منبع اضافه نشد', r.error)
    toast('منبع اضافه نشد', r.error, 'err')
  }
}

async function intakeFiles(fileList) {
  const files = [...fileList].filter(f => f.size > 0 || f.type)
  if (!files.length) return toast('فایلی پیدا نشد', 'پوشه را نمی‌شود کشید؛ خود فایل‌ها را بکش.', 'err')
  const total = files.reduce((n, f) => n + f.size, 0)
  const card = intakeCard(files.map(f => f.name).join(' + '), `در حال انتقال ${fmtSize(total)}…`)
  try {
    const batch = `${Date.now()}`
    const paths = []
    let sent = 0
    for (const f of files) {
      const r = await upload(f, batch, p => card.progress((sent + p * f.size) / total))
      sent += f.size
      paths.push(r.path)
    }
    await startIntake({ files: paths }, card)
  } catch (err) {
    card.done(false, 'منبع اضافه نشد', String(err.message ?? err))
  }
}

function bindIntake() {
  const drop = $('#drop')
  let depth = 0
  const hasFiles = e => [...(e.dataTransfer?.types ?? [])].includes('Files')
  const blocked = () => S.drawer || window.RunHistory?.isOpen() || window.Palette?.isOpen()
  window.addEventListener('dragenter', e => { if (!hasFiles(e) || blocked()) return; depth++; document.body.classList.add('dragging') })
  window.addEventListener('dragleave', e => { if (!hasFiles(e)) return; depth = Math.max(0, depth - 1); if (!depth) document.body.classList.remove('dragging') })
  window.addEventListener('dragover', e => { if (hasFiles(e)) e.preventDefault() })
  window.addEventListener('drop', e => {
    if (!hasFiles(e)) return
    e.preventDefault()
    if (S.drawer?.type === 'chat') return chatMode() === 'telegram' ? window.Assist.addTgFiles(e.dataTransfer.files) : addIdeaFiles(e.dataTransfer.files)
    if (blocked()) return // a drawer's own drop zone (a run reply, production recordings) handles it
    depth = 0
    document.body.classList.remove('dragging')
    drop.classList.remove('over')
    intakeFiles(e.dataTransfer.files)
  })
  drop.addEventListener('dragover', () => drop.classList.add('over'))
  drop.addEventListener('dragleave', () => drop.classList.remove('over'))

  const pickLabel = $('#src-pick').innerHTML
  $('#src-pick').addEventListener('click', async e => {
    e.stopPropagation()
    const btn = e.currentTarget
    btn.disabled = true
    btn.innerHTML = '<span class="spin"></span> پنجرهٔ انتخاب باز است…'
    try {
      const r = await fetch('/api/sources/pick', { method: 'POST' }).then(x => x.json())
      if (!r.files?.length) return
      const card = intakeCard(r.files.map(f => f.name).join(' + '), fmtSize(r.files.reduce((n, f) => n + f.size, 0)))
      await startIntake({ files: r.files.map(f => f.path) }, card).catch(err => card.done(false, 'منبع اضافه نشد', String(err.message ?? err)))
    } finally {
      btn.disabled = false
      btn.innerHTML = pickLabel
    }
  })
  drop.addEventListener('keydown', e => { if (e.key === 'Enter' && e.target === drop) $('#src-pick').click() })

  $('#src-bulk').addEventListener('submit', async e => {
    e.preventDefault()
    const name = $('#src-newcat').value.trim()
    if (!name) return $('#src-newcat').focus()
    if (!await setSrcCategory([...srcPick()], name)) return
    srcPick().clear()
    $('#src-newcat').value = ''
    renderSources(S.data)
  })
  $('#src-link').addEventListener('submit', async e => {
    e.preventDefault()
    const input = e.currentTarget.elements.link
    const link = input.value.trim()
    if (!/^https?:\/\//.test(link)) return toast('لینک درست نیست', 'با http:// یا https:// شروع شود', 'err')
    input.value = ''
    const card = intakeCard(link, 'لینک')
    await startIntake({ link }, card).catch(err => card.done(false, 'منبع اضافه نشد', String(err.message ?? err)))
  })
}

// ——— models: a default per job, and a one-time choice beside each button ———
/** Models a picker may offer: direct jobs skip Antigravity; an open run keeps its engine (and API service). */
function modelsFor(key) {
  const all = S.models?.models ?? []
  if (isRunKey(key)) {
    const cur = all.find(m => m.id === baseModel(key))
    const run = S.runs.find(r => r.id === key.slice(4))
    const engine = cur?.engine ?? run?.engine ?? 'claude'
    return all.filter(m => m.engine === engine && (engine !== 'api' || m.provider === (cur?.provider ?? String(run?.model).split(':')[0])))
  }
  return S.models?.tasks.find(t => t.key === key)?.direct ? all.filter(m => m.engine !== 'antigravity') : all
}
const isAg = run => (run?.engine ?? S.models?.models.find(m => m.id === run?.model)?.engine) === 'antigravity'
/** Why a picker offers fewer models than the full list (shown under the options). */
function modelNote(key) {
  if (isRunKey(key)) return 'موتور و سرویس یک فرایند وسط کار عوض نمی‌شود؛ برای مدل دیگر، فرایند تازه شروع کن.'
  if (S.models?.tasks.find(t => t.key === key)?.direct) return 'این کار را خود داشبورد جواب می‌دهد و روی Antigravity اجرا نمی‌شود.'
  return ''
}
function modelLabel(id) { return S.models?.models.find(m => m.id === id)?.label ?? id ?? '…' }
const noEmoji = s => String(s ?? '').replace(/^(?:\p{Extended_Pictographic}|\uFE0F|\u200D|\s)+/u, '')
const isRunKey = key => key.startsWith('run:')
const baseModel = key => isRunKey(key) ? S.runs.find(r => r.id === key.slice(4))?.model : S.models?.tasks.find(t => t.key === key)?.model
function chipBody(key) { return `${S.modelOnce[key] ? I('bolt', 11) : ''}${esc(modelLabel(S.modelOnce[key] ?? baseModel(key)))}${I('chevron-down', 11)}` }
function mchip(key) {
  return `<button type="button" class="mchip${S.modelOnce[key] ? ' once' : ''}" data-mchip="${esc(key)}" aria-haspopup="menu" title="مدل این کار" aria-label="مدل این کار: ${esc(modelLabel(S.modelOnce[key] ?? baseModel(key)))}">${chipBody(key)}</button>`
}
function refreshChips() {
  $$('[data-mchip]').forEach(el => {
    el.innerHTML = chipBody(el.dataset.mchip)
    el.classList.toggle('once', !!S.modelOnce[el.dataset.mchip])
  })
}

const closeModelPop = () => { S.mpopFor = null; $('#mpop')?.remove() }
function openModelPop(chip) {
  const key = chip.dataset.mchip
  const same = S.mpopFor === chip
  closeModelPop()
  if (same || !S.models) return
  S.mpopFor = chip
  const base = baseModel(key)
  const current = S.modelOnce[key] ?? base
  const pop = document.createElement('div')
  pop.id = 'mpop'
  pop.className = 'mpop'
  pop.setAttribute('role', 'menu')
  pop.innerHTML = `<div class="mpop-head">${isRunKey(key) ? 'مدل از این پاسخ به بعد' : `${esc(noEmoji(S.models.tasks.find(t => t.key === key)?.label))}: فقط همین یک بار`}</div>
    ${modelsFor(key).map(m => `<button type="button" role="menuitemradio" aria-checked="${m.id === current}" class="mpop-opt${m.id === current ? ' on' : ''}" data-mpick="${esc(m.id)}">
      <b>${esc(m.label)}</b>${m.id === base ? `<span class="badge series">${isRunKey(key) ? 'فعلی' : 'پیش‌فرض'}</span>` : ''}<span class="faint">${esc(m.hint)}</span></button>`).join('')}
    ${modelNote(key) ? `<div class="mpop-note faint">${modelNote(key)}</div>` : ''}
    <button type="button" class="mpop-foot" data-msettings="1">${I('settings', 14)}تغییر پیش‌فرض‌ها</button>`
  document.body.append(pop)
  const r = chip.getBoundingClientRect(), w = pop.offsetWidth, h = pop.offsetHeight
  pop.style.left = `${Math.max(8, Math.min(r.right - w, innerWidth - w - 8))}px`
  pop.style.top = `${r.bottom + h + 6 > innerHeight ? Math.max(8, r.top - h - 6) : r.bottom + 6}px`
  pop.addEventListener('click', e => {
    e.stopPropagation()
    if (e.target.closest('[data-msettings]')) { closeModelPop(); return showModels() }
    const opt = e.target.closest('[data-mpick]')
    if (!opt) return
    if (opt.dataset.mpick === base) delete S.modelOnce[key]; else S.modelOnce[key] = opt.dataset.mpick
    closeModelPop()
    refreshChips()
  })
  pop.querySelector('.mpop-opt.on')?.focus()
}
document.addEventListener('click', e => {
  if (S.mpopFor && !e.target.closest('#mpop') && !e.target.closest('[data-mchip]')) closeModelPop()
}, true)
document.addEventListener('keydown', e => {
  if (e.key !== 'Escape' || !S.mpopFor) return
  e.stopPropagation()
  const chip = S.mpopFor
  closeModelPop()
  chip.focus?.()
}, true)

/** <option>s of the models, grouped by the service they come from. */
function modelOptions(list, current) {
  const groups = [...new Set(list.map(m => m.group))]
  return groups.map(g => `<optgroup label="${esc(g)}">${list.filter(m => m.group === g).map(m => `<option value="${esc(m.id)}"${m.id === current ? ' selected' : ''}>${esc(m.label)}</option>`).join('')}</optgroup>`).join('')
}
function renderModels() {
  const all = S.models.models
  const link = `<button type="button" class="btn sm" data-mconnect="1">${I('link', 14)}اتصال‌ها</button>`
  if (!all.length) {
    $('#detail-body').innerHTML = `<p>هنوز هیچ مدلی وصل نیست. اول یک سرویس را وصل کن.</p>${link}`
    $('#detail-foot').innerHTML = ''
    return
  }
  const groups = [...new Set(S.models.tasks.map(t => t.group))]
  $('#detail-body').innerHTML = `<p class="t3" style="margin:0;font-size:12.5px">این فهرست از سرویس‌هایی می‌آید که در «اتصال‌ها» وصل کرده‌ای. برای یک مورد استثنایی، چیپ مدل کنار دکمهٔ همان کار را بزن.</p>
    <div class="box"><h5>مدل پیش‌فرض همهٔ کارها</h5><select class="input mselect" data-mset="_default" aria-label="مدل پیش‌فرض همهٔ کارها">${modelOptions(all, S.models.defaultModel)}</select></div>
    ${groups.map(g => `<div class="box"><h5>${esc(noEmoji(g))}</h5>${S.models.tasks.filter(t => t.group === g).map(t => `<div class="mrow">
      <div class="mrow-t"><b>${esc(noEmoji(t.label))}</b><div class="faint">${esc(t.hint)}</div></div>
      <select class="input mselect" data-mset="${esc(t.key)}" aria-label="مدل ${esc(noEmoji(t.label))}"><option value="">همان پیش‌فرض</option>${modelOptions(modelsFor(t.key), t.isSet ? t.model : '')}</select>
    </div>`).join('')}</div>`).join('')}`
  $('#detail-foot').innerHTML = `<button type="button" class="btn ghost" data-mreset="1">${I('refresh', 15)}بازگشت به پیشنهاد اولیه</button>${link}`
}
function showModels() {
  if (!S.models) return toast('فهرست مدل‌ها هنوز نیامده')
  openDrawer('detail')
  S.drawer = { type: 'models' }
  $('#detail-title').innerHTML = `${I('cpu', 17)} مدل هر کار`
  renderModels()
}
async function saveModels(body) {
  try {
    const res = await fetch('/api/models', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
    const r = await res.json()
    if (!res.ok) throw new Error(r.error)
    S.models = r
    renderModels()
    refreshChips()
  } catch (err) {
    toast('مدل ذخیره نشد', String(err.message ?? err), 'err')
  }
}
document.addEventListener('click', e => {
  if (e.target.closest('#models-btn')) { S.lastFocus = $('#models-btn'); return showModels() }
  if (e.target.closest('[data-mconnect]')) { closeDrawer(); return showTab('connections') }
  if (e.target.closest('[data-mreset]')) return saveModels({ reset: true })
})

document.addEventListener('change', e => {
  const set = e.target.closest?.('[data-mset]')
  if (set) saveModels({ key: set.dataset.mset, model: set.value })
})
/** The connections page changed which models exist. */
window.reloadModels = () => Promise.all([
  fetch('/api/models').then(r => r.json()).then(m => { S.models = m; refreshChips() }),
  fetch('/api/runner').then(r => r.json()).then(r => { S.runner = r; renderRuns() }),
]).catch(() => {})

// ——— command palette + run history ———
function initExtras() {
  window.Palette?.init({
    getData: () => S.data,
    onGo: p => {
      if (p.type === 'code') { S.lastFocus = $('#pal-btn'); return showDetail(p.id, p.series) }
      if (p.type === 'tab') return showTab(p.id)
      if (p.type === 'source') {
        showTab('sources')
        const el = document.getElementById(`src-${p.id}`)
        if (el) { scrollToEl(el); el.style.borderColor = 'var(--accent-line)'; setTimeout(() => { el.style.borderColor = '' }, 1800) }
        return
      }
      if (p.type === 'action') {
        if (p.id === 'chat') { S.lastFocus = $('#chat-btn'); return openDrawer('chat') }
        if (p.id === 'models') return showModels()
        if (p.id === 'history') return window.RunHistory?.open()
        if (p.id === 'snapshot') return act('snapshot-ig')
        if (p.id === 'weekly') return act('weekly')
        if (p.id === 'expand') return window.Assist.showExpand()
      }
    },
  })
  window.RunHistory?.init({
    onOpenRun: id => { window.RunHistory.close(); S.lastFocus = $('#history-link'); showRun(id) },
    toast,
  })
}

// ——— boot (after every script has loaded) ———
document.addEventListener('DOMContentLoaded', () => {
  fillIcons()
  showTab(location.hash.slice(1) || store.get('tab', 'today'), { keepScroll: true })
  bind()
  initExtras()
  fetch('/api/models').then(r => r.json()).then(m => { S.models = m; refreshChips() }).catch(() => {})
  loadUsage(); setInterval(loadUsage, 60_000)
  load().then(connect).catch(err => {
    $('#today').innerHTML = `<div class="empty">داده‌ها خوانده نشد: ${esc(err.message)}</div>`
    connect()
  })
})

// ——— replace a speaker: the series cast file drives every unrecorded script ———
document.addEventListener('submit', async e => {
  const f = e.target.closest('[data-castform]')
  if (!f) return
  e.preventDefault()
  const name = new FormData(f).get('name')
  const res = await fetch('/api/cast', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ path: f.dataset.path, role: f.dataset.role, name }) })
  if (!res.ok) return toast('جایگزینی انجام نشد', (await res.json()).error ?? '', 'err')
  S.castEdit = null
  toast('گوینده عوض شد', `${name}: همهٔ اسکریپت‌های ضبط‌نشده به‌روز شد`, 'ok')
  load()
})
