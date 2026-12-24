/* Run history panel — window.RunHistory
 * RunHistory.init({ onOpenRun(id), toast(title, body, kind) }) · RunHistory.open() · RunHistory.close() · RunHistory.isOpen()
 * Uses GET /api/runs/history?q=&limit=200 and POST /api/runs/cleanup {olderThanDays, dryRun}
 */
;(function () {
  'use strict'

  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]))
  const isNum = n => typeof n === 'number' && Number.isFinite(n)
  const fa = n => (isNum(n) ? n.toLocaleString(LOC) : '—')
  const usd = n => (isNum(n) ? `$${n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}` : '—')
  const size = n => {
    if (!isNum(n)) return '—'
    const f = (v, u) => `${v.toLocaleString(LOC, { maximumFractionDigits: v >= 100 ? 0 : 1 })} ${u}`
    if (n >= 1e9) return f(n / 1e9, 'GB')
    if (n >= 1e6) return f(n / 1e6, 'MB')
    return f(Math.max(1, n / 1e3), 'KB')
  }
  const dur = s => {
    if (!isNum(s)) return '—'
    if (s < 60) return `${fa(Math.max(1, Math.round(s)))} ثانیه`
    const m = Math.round(s / 60)
    if (m < 60) return `${fa(m)} دقیقه`
    const h = Math.floor(m / 60), r = m % 60
    return r ? `${fa(h)} ساعت و ${fa(r)} دقیقه` : `${fa(h)} ساعت`
  }
  const when = iso => {
    const d = new Date(iso)
    if (!iso || Number.isNaN(d.getTime())) return '—'
    const day = d.toLocaleDateString(LOC_G, { day: 'numeric', month: 'short', year: d.getFullYear() === new Date().getFullYear() ? undefined : 'numeric' })
    const t = d.toLocaleTimeString(LOC, { hour: '2-digit', minute: '2-digit', hour12: false })
    return `${day} · ${t}`
  }

  // same labels/classes as app.js RUN_STATE
  const STATE = {
    starting: ['در حال شروع', 'ready'], running: ['در حال اجرا', 'ready'], paused: ['مکث', 'idea'], waiting: ['منتظر تو', 'pos'], external: ['منتظر مدل دیگر', 'ready'],
    done: ['تمام شد', 'published'], stopped: ['متوقف شد', 'idea'], failed: ['خطا', 'err'], limited: ['سقف مصرف', 'err'],
  }

  const I = {
    close: '<path d="M6 6l12 12M18 6 6 18"/>',
    search: '<circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/>',
    trash: '<path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v6M14 11v6"/>',
    layers: '<path d="m12 3 9 5-9 5-9-5 9-5z"/><path d="m3 13 9 5 9-5"/>',
    clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
    chev: '<path d="m15 6-6 6 6 6"/>',
    alert: '<path d="M12 3 2 20h20L12 3z"/><path d="M12 10v4M12 17.5v.01"/>',
    inbox: '<path d="M3 13l3-8h12l3 8v6H3z"/><path d="M3 13h5l1 3h6l1-3h5"/>',
  }
  // icons.js is the app's icon source; the local set above is only a fallback.
  const ICON_MAP = { close: 'x', search: 'search', trash: 'trash', layers: 'layers', clock: 'history', chev: 'chevron-left', alert: 'alert', inbox: 'inbox' }
  const svg = (n, cls) => (typeof window.icon === 'function'
    ? window.icon(ICON_MAP[n] || n, 16, cls || 'rh-ic')
    : `<svg class="${cls || 'rh-ic'}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${I[n]}</svg>`)

  // Persian labels for run kinds (shared with app.js through window.RUN_KINDS)
  const KIND = {
    produce: 'تولید', publish: 'انتشار', 'snapshot-ig': 'اسنپ‌شات اینستاگرام', 'snapshot-yt': 'اسنپ‌شات یوتیوب', weekly: 'مرور هفتگی',
    expand: 'ردیف تازه', 'apply-chat': 'اعمال گفتگو', convert: 'نسخهٔ افقی', 'yt-upload': 'آپلود یوتیوب', 'qa-next': 'پرسش و پاسخ بعدی',
    idea: 'ایدهٔ موردی', 'source-intake': 'شناسایی منبع', chat: 'گفتگو',
  }
  window.RUN_KINDS = KIND
  const kindLabel = k => KIND[k] || k

  const S = {
    opts: null, built: false, open: false, scrim: null, panel: null, prevFocus: null, hideT: 0, debT: 0, ctl: null, seq: 0,
    q: '', grouped: false, days: 14, data: null, status: 'idle', // idle | loading | error | ready
    clean: { phase: 'idle', res: null, msg: '' }, // idle | checking | confirm | working | done | error
  }
  const el = {}

  function build() {
    if (S.built) return
    const uid = Math.random().toString(36).slice(2, 7)
    S.uid = uid
    const scrim = document.createElement('div')
    scrim.className = 'rh-scrim'
    scrim.hidden = true
    scrim.innerHTML = `
    <aside class="rh-panel" role="dialog" aria-modal="true" aria-labelledby="rh-title-${uid}" tabindex="-1">
      <header class="rh-head">
        ${svg('clock', 'rh-ic rh-head-ic')}
        <h2 class="rh-title" id="rh-title-${uid}">تاریخچهٔ فرایندها</h2>
        <button type="button" class="btn ghost sm rh-x" data-rh="close" aria-label="بستن">${svg('close')}</button>
      </header>
      <div class="rh-tools">
        <label class="rh-search">
          <span class="sr">جست‌وجو در فرایندها</span>${svg('search')}
          <input type="search" class="rh-q" placeholder="جست‌وجو: عنوان، کد، مدل…" autocomplete="off" />
        </label>
        <button type="button" class="rh-toggle" role="switch" aria-checked="false" data-rh="group">
          <span class="rh-sw" aria-hidden="true"></span><span>گروه‌بندی بر اساس ویدیو</span>
        </button>
      </div>
      <div class="rh-totals" aria-live="polite"></div>
      <div class="rh-body" tabindex="-1"></div>
      <footer class="rh-clean"></footer>
    </aside>`
    document.body.appendChild(scrim)
    S.scrim = scrim
    S.panel = scrim.querySelector('.rh-panel')
    el.q = scrim.querySelector('.rh-q')
    el.group = scrim.querySelector('[data-rh="group"]')
    el.totals = scrim.querySelector('.rh-totals')
    el.body = scrim.querySelector('.rh-body')
    el.clean = scrim.querySelector('.rh-clean')

    scrim.addEventListener('mousedown', e => { if (e.target === scrim) close() })
    scrim.addEventListener('click', onClick)
    el.q.addEventListener('input', () => {
      clearTimeout(S.debT)
      S.debT = setTimeout(() => { S.q = el.q.value.trim(); load() }, 260)
    })
    el.q.addEventListener('keydown', e => { if (e.key === 'Enter') { clearTimeout(S.debT); S.q = el.q.value.trim(); load() } })
    S.built = true
  }

  function onClick(e) {
    const t = e.target.closest('[data-rh]')
    if (!t) {
      const row = e.target.closest('[data-run]')
      if (row) openRun(row.dataset.run)
      return
    }
    const a = t.dataset.rh
    if (a === 'close') close()
    else if (a === 'group') { S.grouped = !S.grouped; renderAll() }
    else if (a === 'retry') load()
    else if (a === 'filter') {
      S.grouped = false
      S.q = t.dataset.code
      el.q.value = S.q
      load()
    } else if (a === 'days') { S.days = Number(t.dataset.days); S.clean = { phase: 'idle', res: null, msg: '' }; renderClean() }
    else if (a === 'check') dryRun()
    else if (a === 'cancel') { S.clean = { phase: 'idle', res: null, msg: '' }; renderClean() }
    else if (a === 'confirm') doCleanup()
  }

  function openRun(id) {
    if (!id) return
    try { S.opts && S.opts.onOpenRun && S.opts.onOpenRun(id) } catch (err) { console.error(err) }
  }

  // ——— data ———
  async function load() {
    if (S.ctl) S.ctl.abort()
    S.ctl = new AbortController()
    const my = ++S.seq
    S.status = 'loading'
    renderAll()
    try {
      const r = await fetch(`/api/runs/history?q=${encodeURIComponent(S.q)}&limit=200`, { cache: 'no-store', signal: S.ctl.signal })
      if (!r.ok) throw new Error(`HTTP ${r.status}`)
      const j = await r.json()
      if (my !== S.seq) return
      S.data = {
        runs: Array.isArray(j.runs) ? j.runs : [],
        totals: j.totals || { count: 0, costUsd: 0, sizeBytes: 0 },
        byCode: j.byCode || {},
      }
      S.status = 'ready'
    } catch (err) {
      if (err && err.name === 'AbortError') return
      if (my !== S.seq) return
      S.status = 'error'
      S.err = String((err && err.message) || err)
    }
    renderAll()
  }

  async function post(body) {
    const r = await fetch('/api/runs/cleanup', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
    if (!r.ok) {
      let m = `HTTP ${r.status}`
      try { const j = await r.json(); if (j && j.error) m = j.error } catch (_) {}
      throw new Error(m)
    }
    return r.json()
  }

  async function dryRun() {
    S.clean = { phase: 'checking', res: null, msg: '' }
    renderClean()
    try {
      const res = await post({ olderThanDays: S.days, dryRun: true })
      S.clean = { phase: 'confirm', res: { candidates: res.candidates || [], freedBytes: res.freedBytes || 0 }, msg: '' }
    } catch (err) {
      S.clean = { phase: 'error', res: null, msg: String(err.message || err) }
    }
    renderClean()
  }

  async function doCleanup() {
    const before = S.clean.res
    S.clean = { phase: 'working', res: before, msg: '' }
    renderClean()
    try {
      const res = await post({ olderThanDays: S.days, dryRun: false })
      const n = isNum(res.removed) ? res.removed : Array.isArray(res.removed) ? res.removed.length : before.candidates.length
      S.clean = { phase: 'done', res: { removed: n, freedBytes: res.freedBytes ?? before.freedBytes }, msg: '' }
      if (S.opts && S.opts.toast) S.opts.toast('پاک‌سازی انجام شد', `${fa(n)} فرایند به سطل زبالهٔ macOS رفت · ${size(res.freedBytes ?? before.freedBytes)} آزاد شد`, 'ok')
      load()
    } catch (err) {
      S.clean = { phase: 'error', res: null, msg: String(err.message || err) }
      if (S.opts && S.opts.toast) S.opts.toast('پاک‌سازی ناموفق بود', String(err.message || err), 'err')
    }
    renderClean()
  }

  // ——— render ———
  function renderAll() {
    el.group.setAttribute('aria-checked', S.grouped ? 'true' : 'false')
    el.group.classList.toggle('on', S.grouped)
    renderTotals()
    renderBody()
    renderClean()
  }

  function renderTotals() {
    const t = S.data && S.data.totals
    const cell = (label, val) => `<div class="rh-stat"><span class="rh-stat-l">${label}</span><b class="num">${val}</b></div>`
    if (!t) { el.totals.innerHTML = [cell('فرایند', '—'), cell('هزینهٔ کل', '—'), cell('حجم روی دیسک', '—')].join(''); return }
    el.totals.innerHTML = cell('فرایند', fa(t.count)) + cell('هزینهٔ کل', `<bdi dir="ltr">${usd(t.costUsd)}</bdi>`) + cell('حجم روی دیسک', size(t.sizeBytes))
  }

  function renderBody() {
    const b = el.body
    b.setAttribute('aria-busy', S.status === 'loading' ? 'true' : 'false')
    if (S.status === 'error') {
      b.innerHTML = `<div class="rh-state rh-err" role="alert">${svg('alert', 'rh-ic rh-state-ic')}<b>خواندن تاریخچه ممکن نشد</b><span dir="ltr">${esc(S.err)}</span><button type="button" class="btn sm" data-rh="retry">تلاش دوباره</button></div>`
      return
    }
    if (S.status === 'loading' && !S.data) {
      b.innerHTML = `<div class="rh-skel" aria-hidden="true">${'<i></i>'.repeat(6)}</div><span class="sr" role="status">در حال بارگذاری…</span>`
      return
    }
    if (!S.data) { b.innerHTML = ''; return }
    const loadingCls = S.status === 'loading' ? ' rh-dim' : ''
    if (S.grouped) {
      const rows = Object.entries(S.data.byCode).sort((a, b) => (b[1].costUsd || 0) - (a[1].costUsd || 0) || (b[1].count || 0) - (a[1].count || 0))
      if (!rows.length) return void (b.innerHTML = emptyHtml())
      b.innerHTML = `<ul class="rh-list${loadingCls}">${rows.map(([code, v]) => `
        <li><button type="button" class="rh-row rh-grp" data-rh="filter" data-code="${esc(code)}" title="نمایش فرایندهای ${esc(code)}">
          <bdi class="code rh-code">${esc(code)}</bdi>
          <span class="rh-grow muted">${fa(v.count)} فرایند</span>
          <b class="num rh-cost"><bdi dir="ltr">${usd(v.costUsd)}</bdi></b>
          ${svg('chev', 'rh-ic rh-go')}
        </button></li>`).join('')}</ul>`
      return
    }
    const runs = S.data.runs
    if (!runs.length) return void (b.innerHTML = emptyHtml())
    b.innerHTML = `<ul class="rh-list${loadingCls}">${runs.map(rowHtml).join('')}</ul>`
  }

  function emptyHtml() {
    return `<div class="rh-state">${svg('inbox', 'rh-ic rh-state-ic')}<b>${S.q ? 'فرایندی با این جست‌وجو پیدا نشد' : 'هنوز فرایندی ثبت نشده'}</b><span>${S.q ? 'عبارت دیگری امتحان کن.' : 'بعد از اجرای اولین کار، اینجا می‌آید.'}</span></div>`
  }

  function rowHtml(r) {
    const [label, cls] = STATE[r.state] || [r.state || '—', 'idea']
    const live = r.closed === false && ['starting', 'running', 'paused', 'waiting', 'limited', 'external'].includes(r.state)
    return `<li><button type="button" class="rh-row" data-run="${esc(r.id)}">
      <span class="rh-top">
        <span class="rh-name">${esc(r.title || r.id)}</span>
        ${r.code ? `<bdi class="code rh-code">${esc(r.code)}</bdi>` : ''}
        <span class="badge ${cls}">${esc(label)}</span>
      </span>
      <span class="rh-meta">
        ${r.kind ? `<span class="rh-kind">${esc(kindLabel(r.kind))}</span>` : ''}
        <span>${when(r.startedAt)}</span>
        <span>${r.durationSec != null ? dur(r.durationSec) : live ? 'در حال اجرا' : '—'}</span>
        <span class="num"><bdi dir="ltr">${usd(r.costUsd)}</bdi></span>
        ${r.sizeBytes ? `<span>${size(r.sizeBytes)}</span>` : ''}
        ${r.model ? `<bdi class="rh-model" dir="ltr">${esc(r.model)}</bdi>` : ''}
      </span>
    </button></li>`
  }

  function renderClean() {
    const c = S.clean
    const dayBtns = [7, 14, 30].map(d => `<button type="button" role="radio" aria-checked="${S.days === d}" class="${S.days === d ? 'on' : ''}" data-rh="days" data-days="${d}">${fa(d)} روز</button>`).join('')
    let msg = '', actions = ''
    const busy = c.phase === 'checking' || c.phase === 'working'
    if (c.phase === 'idle') {
      actions = `<button type="button" class="btn sm" data-rh="check">بررسی</button>`
    } else if (c.phase === 'checking') {
      actions = `<button type="button" class="btn sm" disabled><i class="spin"></i> در حال بررسی…</button>`
    } else if (c.phase === 'confirm') {
      const n = c.res.candidates.length
      if (!n) {
        msg = `<p class="rh-msg ok" role="status">لاگ قدیمی‌تر از ${fa(S.days)} روز وجود ندارد.</p>`
        actions = `<button type="button" class="btn sm ghost" data-rh="cancel">باشه</button>`
      } else {
        msg = `<div class="rh-confirm" role="alertdialog" aria-labelledby="rh-cf-${S.uid}">
          <p id="rh-cf-${S.uid}"><b class="num">${fa(n)}</b> فرایند قدیمی‌تر از ${fa(S.days)} روز پاک می‌شود و <b>${size(c.res.freedBytes)}</b> آزاد می‌شود. فایل‌ها حذف همیشگی نمی‌شوند و به <b>سطل زبالهٔ macOS</b> می‌روند.</p>
          <details class="rh-more"><summary>فهرست فرایندها</summary><ul>${c.res.candidates.slice(0, 40).map(x => `<li><span>${esc(x.title || x.id)}</span><em>${size(x.sizeBytes)}</em></li>`).join('')}${n > 40 ? `<li class="faint">و ${fa(n - 40)} مورد دیگر…</li>` : ''}</ul></details></div>`
        actions = `<button type="button" class="btn sm danger" data-rh="confirm">${svg('trash')} انتقال ${fa(n)} فرایند به سطل زباله</button><button type="button" class="btn sm ghost" data-rh="cancel">انصراف</button>`
      }
    } else if (c.phase === 'working') {
      actions = `<button type="button" class="btn sm" disabled><i class="spin"></i> در حال انتقال…</button>`
    } else if (c.phase === 'done') {
      msg = `<p class="rh-msg ok" role="status">${fa(c.res.removed)} فرایند به سطل زبالهٔ macOS رفت · ${size(c.res.freedBytes)} آزاد شد.</p>`
      actions = `<button type="button" class="btn sm ghost" data-rh="cancel">باشه</button>`
    } else if (c.phase === 'error') {
      msg = `<p class="rh-msg bad" role="alert">${esc(c.msg)}</p>`
      actions = `<button type="button" class="btn sm" data-rh="check">تلاش دوباره</button>`
    }
    const hadFocus = el.clean.contains(document.activeElement)
    const focusedDays = hadFocus && document.activeElement.dataset ? document.activeElement.dataset.days : null
    el.clean.innerHTML = `<div class="rh-clean-row">
        <span class="rh-clean-t">${svg('trash')} پاک‌سازی لاگ‌های قدیمی</span>
        <span class="rh-days" role="radiogroup" aria-label="قدیمی‌تر از" ${busy ? 'aria-disabled="true"' : ''}>${dayBtns}</span>
        <span class="rh-clean-act">${actions}</span>
      </div>${msg}`
    if (busy) el.clean.querySelectorAll('.rh-days button').forEach(b => { b.disabled = true })
    if (hadFocus && !busy) {
      // keep keyboard focus in the footer after its markup is replaced (safest button last: cancel / ok)
      const target = focusedDays ? el.clean.querySelector(`[data-days="${focusedDays}"]`) : Array.from(el.clean.querySelectorAll('.rh-clean-act button')).pop()
      if (target) target.focus()
    } else if (hadFocus) S.panel.focus()
  }

  // ——— open / close / focus trap ———
  function focusables() {
    return Array.from(S.panel.querySelectorAll('button:not([disabled]), input, summary, [tabindex="0"]')).filter(n => n.offsetParent !== null)
  }
  function onKey(e) {
    if (!S.open) return
    if (e.key === 'Escape') {
      if (window.Palette && window.Palette.isOpen && window.Palette.isOpen()) return
      e.preventDefault(); close(); return
    }
    if (e.key !== 'Tab') return
    const f = focusables()
    if (!f.length) { e.preventDefault(); S.panel.focus(); return }
    const first = f[0], last = f[f.length - 1]
    if (!S.panel.contains(document.activeElement)) { e.preventDefault(); first.focus() }
    else if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus() }
    else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus() }
  }

  function open() {
    build()
    clearTimeout(S.hideT)
    if (S.open) { el.q.focus(); return }
    S.prevFocus = document.activeElement
    S.open = true
    S.scrim.hidden = false
    void S.scrim.offsetWidth
    S.scrim.classList.add('on')
    document.addEventListener('keydown', onKey, true)
    S.clean = { phase: 'idle', res: null, msg: '' }
    renderAll()
    load()
    setTimeout(() => { if (S.open) el.q.focus() }, 30)
  }

  function close() {
    if (!S.open) return
    S.open = false
    S.scrim.classList.remove('on')
    document.removeEventListener('keydown', onKey, true)
    if (S.ctl) S.ctl.abort()
    clearTimeout(S.debT)
    const reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches
    const hide = () => { if (!S.open) S.scrim.hidden = true }
    if (reduce) hide()
    else S.hideT = setTimeout(hide, 300)
    const p = S.prevFocus
    S.prevFocus = null
    if (p && typeof p.focus === 'function' && document.contains(p)) { try { p.focus({ preventScroll: true }) } catch (_) {} }
  }

  window.RunHistory = {
    init(opts) { S.opts = opts || {} },
    open,
    close,
    isOpen: () => S.open,
  }
})()
