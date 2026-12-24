/* Command palette (⌘K / Ctrl+K) — window.Palette
 * Palette.init({ getData, onGo }) · Palette.open() · Palette.close() · Palette.isOpen()
 * onGo({ type: 'code'|'tab'|'action'|'source', id, series? })
 */
;(function () {
  'use strict'

  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]))

  // ——— normalisation: Persian/Arabic letter variants, digits, ZWNJ, diacritics, case ———
  const DIGITS = {}
  '۰۱۲۳۴۵۶۷۸۹'.split('').forEach((d, i) => { DIGITS[d] = String(i) })
  '٠١٢٣٤٥٦٧٨٩'.split('').forEach((d, i) => { DIGITS[d] = String(i) })
  const norm = s =>
    String(s ?? '')
      .replace(/[۰-۹٠-٩]/g, d => DIGITS[d])
      .replace(/[يى]/g, 'ی')
      .replace(/ك/g, 'ک')
      .replace(/[ةۀ]/g, 'ه')
      .replace(/[أإآ]/g, 'ا')
      .replace(/[‌‍‎‏ـ]/g, '') // ZWNJ, ZWJ, direction marks, tatweel
      .replace(/[ً-ٰٟ]/g, '') // harakat
      .toLowerCase()
      .replace(/\s+/g, ' ')
      .trim()

  const STATUS = { idea: 'ایده', ready: 'آماده', published: 'منتشرشده' }

  const TABS = [
    { id: 'today', label: 'امروز', hint: 'نمای کلی و کار بعدی', kw: 'today home امروز خانه' },
    { id: 'production', label: 'تولید', hint: 'صف انتظار و اسکریپت‌های ضبط', kw: 'production queue تولید صف' },
    { id: 'publish', label: 'انتشار', hint: 'تقویم و جدول انتشار', kw: 'publish calendar انتشار تقویم' },
    { id: 'insights', label: 'تحلیل', hint: 'اینسایت و گزارش‌ها', kw: 'insights analytics تحلیل اینسایت' },
    { id: 'sources', label: 'منابع', hint: 'منابع و افزودن منبع تازه', kw: 'sources منابع' },
  ]
  const ACTIONS = [
    { id: 'chat', label: 'گفتگو با مشاور', hint: 'گفتگو دربارهٔ استراتژی', kw: 'chat advisor مشاور استراتژی', icon: 'chat' },
    { id: 'models', label: 'مدل‌ها', hint: 'کدام مدل کدام کار را انجام دهد', kw: 'models مدل', icon: 'cpu' },
    { id: 'history', label: 'تاریخچهٔ فرایندها', hint: 'اجراهای گذشته، هزینه و پاک‌سازی', kw: 'history runs تاریخچه فرایند لاگ', icon: 'clock' },
    { id: 'snapshot', label: 'اسنپ‌شات اینستاگرام', hint: 'ثبت وضعیت فعلی پیج', kw: 'snapshot instagram اینستاگرام', icon: 'camera' },
    { id: 'weekly', label: 'مرور هفتگی', hint: 'خلاصهٔ عملکرد هفته', kw: 'weekly review مرور هفتگی هفته', icon: 'calendar' },
    { id: 'expand', label: 'ردیف تازه با مدل', hint: 'پیشنهاد ردیف تازه برای تقویم', kw: 'expand new row ردیف تازه گسترش', icon: 'plus' },
  ]

  const ICONS = {
    video: '<rect x="3" y="5" width="13" height="14" rx="2"/><path d="m16 10 5-3v10l-5-3"/>',
    layout: '<rect x="3" y="3" width="18" height="18" rx="2"/><path d="M3 9h18M9 21V9"/>',
    chat: '<path d="M21 12a8 8 0 0 1-11.6 7.1L4 20l1-4.6A8 8 0 1 1 21 12z"/>',
    cpu: '<rect x="6" y="6" width="12" height="12" rx="2"/><path d="M9 2v4M15 2v4M9 18v4M15 18v4M2 9h4M2 15h4M18 9h4M18 15h4"/>',
    clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
    camera: '<path d="M4 8h3l2-3h6l2 3h3a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V9a1 1 0 0 1 1-1z"/><circle cx="12" cy="13" r="3.5"/>',
    calendar: '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4"/>',
    plus: '<path d="M12 5v14M5 12h14"/>',
    doc: '<path d="M7 3h7l5 5v13H7z"/><path d="M14 3v5h5M10 13h6M10 17h6"/>',
    search: '<circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/>',
  }
  // icons.js is the app's icon source; the local set above is only a fallback.
  const ICON_MAP = { video: 'video', layout: 'grid', chat: 'chat', cpu: 'cpu', clock: 'history', camera: 'camera', calendar: 'compass', plus: 'sparkles', doc: 'file', search: 'search' }
  const svg = n => (typeof window.icon === 'function'
    ? window.icon(ICON_MAP[n] || n, 16, 'pal-ic')
    : `<svg class="pal-ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[n]}</svg>`)

  const GROUPS = [
    { key: 'code', label: 'ویدیوها' },
    { key: 'tab', label: 'بخش‌ها' },
    { key: 'action', label: 'کارها' },
    { key: 'source', label: 'منابع' },
  ]
  const MAX_PER_GROUP = 8

  // ——— scoring (0 = no match, higher is better) ———
  function isSubsequence(q, t) {
    let i = 0
    for (let j = 0; j < t.length && i < q.length; j++) if (t[j] === q[i]) i++
    return i === q.length
  }
  function scoreToken(tok, item) {
    if (item.codeN) {
      if (item.codeN === tok) return 1000
      if (item.codeN.startsWith(tok)) return 900 - (item.codeN.length - tok.length)
    }
    const t = item.hay
    const idx = t.indexOf(tok)
    if (idx === 0) return 600
    if (idx > 0) return (t[idx - 1] === ' ' ? 520 : 400) - Math.min(idx, 100) / 4
    if (tok.length >= 3 && isSubsequence(tok, t)) return 120
    return 0
  }
  function score(query, item) {
    const toks = query.split(' ').filter(Boolean)
    let total = 0
    for (const tok of toks) {
      const s = scoreToken(tok, item)
      if (!s) return 0
      total += s
    }
    return total / toks.length
  }

  const S = { opts: null, built: false, el: null, input: null, list: null, scrim: null, open: false, items: [], flat: [], active: -1, prevFocus: null, keyBound: false, uid: '', hideT: 0 }

  function buildIndex() {
    const data = (S.opts && S.opts.getData && S.opts.getData()) || {}
    const items = []
    const rows = Array.isArray(data.rows) ? data.rows : []
    const orderRank = new Map((Array.isArray(data.order) ? data.order : []).map((o, i) => [o.code, i]))
    rows.forEach((r, i) => {
      if (!r || !r.code) return
      const status = STATUS[r.status] || r.status || ''
      items.push({
        type: 'code', id: r.code, series: r.series, group: 'code', title: r.code, sub: r.topic || '', status: r.status, statusLabel: status,
        codeN: norm(r.code), hay: norm(`${r.code} ${r.topic || ''} ${status} ${r.status || ''} ${r.series || ''}`),
        rank: orderRank.has(r.code) ? orderRank.get(r.code) : 1000 + i, icon: 'video',
      })
    })
    TABS.forEach(t => items.push({ type: 'tab', id: t.id, group: 'tab', title: t.label, sub: t.hint, codeN: '', hay: norm(`${t.label} ${t.kw}`), icon: 'layout', rank: 0 }))
    ACTIONS.forEach(a => items.push({ type: 'action', id: a.id, group: 'action', title: a.label, sub: a.hint, codeN: '', hay: norm(`${a.label} ${a.kw}`), icon: a.icon, rank: 0 }))
    ;(Array.isArray(data.sources) ? data.sources : []).forEach(s => {
      if (!s || !s.code) return
      items.push({ type: 'source', id: s.code, group: 'source', title: s.code, sub: s.title || '', tag: s.kind || '', codeN: norm(s.code), hay: norm(`${s.code} ${s.title || ''} ${s.kind || ''} ${s.note || ''} ${s.category || ''}`), icon: 'doc', rank: 0 })
    })
    return items
  }

  function compute(rawQuery) {
    const q = norm(rawQuery)
    const by = { code: [], tab: [], action: [], source: [] }
    if (!q) {
      by.code = S.items.filter(i => i.type === 'code' && i.status !== 'published').sort((a, b) => a.rank - b.rank).slice(0, 5)
      by.tab = S.items.filter(i => i.type === 'tab')
      by.action = S.items.filter(i => i.type === 'action')
      return by
    }
    S.items.forEach(it => {
      const s = score(q, it)
      if (s > 0) by[it.group].push({ it, s })
    })
    GROUPS.forEach(g => {
      by[g.key] = by[g.key].sort((a, b) => b.s - a.s || a.it.rank - b.it.rank).slice(0, MAX_PER_GROUP).map(x => x.it)
    })
    return by
  }

  function optionHtml(it, idx) {
    let right = ''
    if (it.type === 'code') right = `<span class="badge ${esc(it.status)}">${esc(it.statusLabel)}</span>`
    else if (it.tag) right = `<span class="pal-tag">${esc(it.tag)}</span>`
    const title = it.type === 'code' || it.type === 'source' ? `<bdi class="code pal-code">${esc(it.title)}</bdi>` : `<span class="pal-t">${esc(it.title)}</span>`
    return `<div class="pal-opt" role="option" id="pal-o-${S.uid}-${idx}" data-i="${idx}" aria-selected="false">
      <span class="pal-ico">${svg(it.icon)}</span>
      <span class="pal-main">${title}${it.sub ? `<span class="pal-sub">${esc(it.sub)}</span>` : ''}</span>${right}</div>`
  }

  function render() {
    const by = compute(S.input.value)
    const flat = []
    let html = ''
    GROUPS.forEach(g => {
      const list = by[g.key]
      if (!list.length) return
      const gid = `pal-g-${S.uid}-${g.key}`
      html += `<div class="pal-group" role="group" aria-labelledby="${gid}"><div class="pal-ghead" id="${gid}">${g.label}</div>`
      list.forEach(it => { html += optionHtml(it, flat.length); flat.push(it) })
      html += '</div>'
    })
    S.flat = flat
    if (!flat.length) html = `<div class="pal-empty" role="status">${svg('search')}<b>نتیجه‌ای پیدا نشد</b><span>کد ویدیو، موضوع، بخش یا کار را امتحان کن.</span></div>`
    S.list.innerHTML = html
    setActive(flat.length ? 0 : -1, false)
  }

  function setActive(i, scroll) {
    S.active = i
    S.list.querySelectorAll('.pal-opt').forEach(el => {
      const on = Number(el.dataset.i) === i
      el.classList.toggle('on', on)
      el.setAttribute('aria-selected', on ? 'true' : 'false')
      if (on) {
        S.input.setAttribute('aria-activedescendant', el.id)
        if (scroll !== false) el.scrollIntoView({ block: 'nearest' })
      }
    })
    if (i < 0) S.input.removeAttribute('aria-activedescendant')
  }

  function choose(i) {
    const it = S.flat[i]
    if (!it) return
    const payload = { type: it.type, id: it.id }
    if (it.type === 'code' && it.series) payload.series = it.series
    close()
    try { S.opts && S.opts.onGo && S.opts.onGo(payload) } catch (e) { console.error(e) }
  }

  function build() {
    if (S.built) return
    S.uid = Math.random().toString(36).slice(2, 7)
    const scrim = document.createElement('div')
    scrim.className = 'pal-scrim'
    scrim.hidden = true
    scrim.innerHTML = `<div class="pal-box" role="dialog" aria-modal="true" aria-label="جست‌وجوی سریع">
      <div class="pal-field">${svg('search')}
        <input class="pal-input" type="text" role="combobox" aria-expanded="true" aria-haspopup="listbox" aria-controls="pal-list-${S.uid}" aria-autocomplete="list" aria-label="جست‌وجو: ویدیو، بخش، کار یا منبع" placeholder="جست‌وجو: کد ویدیو، موضوع، بخش، کار…" autocomplete="off" autocapitalize="off" spellcheck="false" />
        <kbd class="pal-esc">Esc</kbd>
      </div>
      <div class="pal-list" id="pal-list-${S.uid}" role="listbox" aria-label="نتایج"></div>
      <div class="pal-foot" aria-hidden="true"><span><kbd>↑</kbd><kbd>↓</kbd> حرکت</span><span><kbd>↵</kbd> انتخاب</span><span><kbd>Esc</kbd> بستن</span></div>
    </div>`
    document.body.appendChild(scrim)
    S.scrim = scrim
    S.el = scrim.querySelector('.pal-box')
    S.input = scrim.querySelector('.pal-input')
    S.list = scrim.querySelector('.pal-list')

    scrim.addEventListener('mousedown', e => { if (e.target === scrim) { e.preventDefault(); close() } })
    S.input.addEventListener('input', render)
    S.input.addEventListener('keydown', onInputKey)
    S.input.addEventListener('blur', () => { if (S.open) setTimeout(() => { if (S.open && document.activeElement !== S.input) S.input.focus() }, 0) }) // focus trap
    S.list.addEventListener('mousemove', e => {
      const o = e.target.closest('.pal-opt')
      if (o && Number(o.dataset.i) !== S.active) setActive(Number(o.dataset.i), false)
    })
    S.list.addEventListener('mousedown', e => { if (e.target.closest('.pal-opt')) e.preventDefault() }) // keep input focus
    S.list.addEventListener('click', e => {
      const o = e.target.closest('.pal-opt')
      if (o) choose(Number(o.dataset.i))
    })
    S.built = true
  }

  function onInputKey(e) {
    const n = S.flat.length
    if (e.key === 'ArrowDown') { e.preventDefault(); if (n) setActive((S.active + 1) % n) }
    else if (e.key === 'ArrowUp') { e.preventDefault(); if (n) setActive((S.active - 1 + n) % n) }
    else if (e.key === 'Enter') { if (e.isComposing) return; e.preventDefault(); if (S.active >= 0) choose(S.active) }
    else if (e.key === 'Tab') e.preventDefault() // the input is the only tab stop
  }

  function onDocKey(e) {
    if ((e.metaKey || e.ctrlKey) && !e.altKey && !e.shiftKey && (e.key === 'k' || e.key === 'K' || e.code === 'KeyK')) {
      e.preventDefault()
      S.open ? close() : open()
      return
    }
    if (S.open && e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close() }
  }

  function open() {
    if (!S.opts) return
    build()
    clearTimeout(S.hideT)
    if (S.open) { S.input.focus(); S.input.select(); return }
    S.prevFocus = document.activeElement
    S.items = buildIndex() // lazy: fresh index each open
    S.input.value = ''
    S.scrim.hidden = false
    void S.scrim.offsetWidth // let the transition run
    S.scrim.classList.add('on')
    S.open = true
    render()
    S.input.focus()
  }

  function close() {
    if (!S.open) return
    S.open = false
    S.scrim.classList.remove('on')
    const reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches
    const hide = () => { if (!S.open) S.scrim.hidden = true }
    if (reduce) hide()
    else S.hideT = setTimeout(hide, 180)
    const p = S.prevFocus
    S.prevFocus = null
    if (p && typeof p.focus === 'function' && document.contains(p)) {
      try { p.focus({ preventScroll: true }) } catch (_) {}
    }
  }

  window.Palette = {
    init(opts) {
      S.opts = opts || {}
      if (!S.keyBound) {
        document.addEventListener('keydown', onDocKey, true)
        S.keyBound = true
      }
    },
    open,
    close,
    isOpen: () => S.open,
  }
})()
