'use strict'
// Two dashboard helpers built on app.js globals (S, $, $$, esc, md, act, toast, store, I, fa, split, mchip, refreshChips):
//  1. «ردیف تازه با مدل» window: pick sources with checkboxes and talk with the model before the run starts.
//  2. «دستیار تلگرام» tab of the advisor drawer: write text posts, send them, and have the bot pin/edit/delete.
;(() => {
  const X = S.ex = { picks: new Set(store.get('exPicks', [])), chat: store.get('exChat', []), pending: null, q: '' }
  const T = S.tg = { chat: store.get('tgChat', []), pending: null, ov: null, loading: false, err: null, files: [] }
  const saveEx = () => { store.set('exPicks', [...X.picks]); store.set('exChat', X.chat) }
  const saveTg = () => store.set('tgChat', T.chat)
  const typing = who => `<div class="msg assistant"><div class="who">${who}</div><span class="typing"><i></i><i></i><i></i></span></div>`

  // ——— shared chat plumbing (answers come back through the bridge mod as `result` events) ———
  async function ask(state, purpose, extra, render) {
    const res = await fetch('/api/chat', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ messages: state.chat, purpose, model: S.modelOnce.chat, ...extra }) })
    const body = await res.json()
    if (!res.ok) throw new Error(body.error)
    delete S.modelOnce.chat
    refreshChips()
    state.pending = body.id
    const poll = () => setTimeout(async () => {
      if (state.pending !== body.id) return
      const r = await fetch(`/api/result?id=${encodeURIComponent(body.id)}`).then(x => x.json()).catch(() => null)
      if (r && r.ok !== undefined) return onChatResult(r)
      poll()
    }, 4000)
    poll()
    render()
  }
  function take(state, r, save, render, label) {
    if (state.pending !== r.id) return false
    state.pending = null
    state.chat.push({ role: 'assistant', text: r.ok ? r.text : `جوابی نیامد: ${r.error ?? ''}` })
    save(); render()
    if (!$('#detail').classList.contains('on') && !$('#chat').classList.contains('on')) toast(`${label} جواب داد`, '', 'ok')
    return true
  }

  // ——— 1. new rows window ———
  function showExpand(preCode) {
    if (preCode?.length) { X.picks = new Set([preCode].flat()); saveEx() }
    S.drawer = { type: 'expand' }
    openDrawer('detail')
    S.drawer = { type: 'expand' }
    $('#detail-title').innerHTML = `${I('sparkles', 17)} ردیف تازه با مدل`
    $('#detail-body').innerHTML = `
      <div class="box">
        <h5>${I('book', 14)}منابع این کار <span class="count" id="ex-count"></span><span class="grow"></span>
          <button class="btn ghost sm" type="button" id="ex-all">همه</button><button class="btn ghost sm" type="button" id="ex-none">هیچ‌کدام</button></h5>
        <label class="search" style="margin-bottom:8px">${I('search', 16)}<input id="ex-q" type="search" placeholder="جست‌وجوی کد یا عنوان منبع…" autocomplete="off" aria-label="جست‌وجوی منبع" /></label>
        <div class="checks ex-checks" id="ex-list"></div>
        <div class="t3" style="font-size:11.5px;margin-top:6px">اگر هیچ منبعی تیک نخورد، مدل همهٔ منابع را نگاه می‌کند.</div>
      </div>
      <div class="box">
        <h5>${I('chat', 14)}گفتگو با مدل پیش از شروع <span class="t3" style="font-weight:400">(اختیاری)</span><span class="grow"></span>
          <button type="button" class="btn ghost icon sm" id="ex-clear" title="پاک کردن گفتگو" aria-label="پاک کردن گفتگو">${I('eraser', 15)}</button></h5>
        <div class="msgs inline" id="ex-msgs"></div>
        <div class="composer inline">
          <textarea id="ex-input" placeholder="بگو چه ردیف‌هایی می‌خواهی، چند تا، با چه زاویه‌ای… (Enter ارسال)" aria-label="پیام به مدل"></textarea>
          <div class="row"><span class="split"><button type="button" class="btn" id="ex-send">${I('send', 15)}ارسال</button>${mchip('chat')}</span>
          <span class="t3" style="font-size:11.5px">همین گفتگو با کار به فرایند داده می‌شود.</span></div>
        </div>
      </div>`
    $('#detail-foot').innerHTML = `${split(`<button type="button" class="btn primary" id="ex-go">${I('sparkles', 15)}شروع کار</button>`, 'expand')}<button type="button" class="btn ghost" data-close>انصراف</button>`
    renderExList(); renderExChat()
    $('#ex-q').addEventListener('input', e => { X.q = e.target.value; renderExList() })
    $('#ex-all').addEventListener('click', () => { exVisible().forEach(s => X.picks.add(s.code)); saveEx(); renderExList() })
    $('#ex-none').addEventListener('click', () => { X.picks.clear(); saveEx(); renderExList() })
    $('#ex-list').addEventListener('change', e => {
      const codes = e.target.dataset.cat === undefined ? [e.target.value] : exVisible().filter(s => (s.category || '') === e.target.dataset.cat).map(s => s.code)
      for (const c of codes) if (e.target.checked) X.picks.add(c); else X.picks.delete(c)
      saveEx(); renderExList()
    })
    $('#ex-clear').addEventListener('click', () => { X.chat = []; X.pending = null; saveEx(); renderExChat() })
    $('#ex-send').addEventListener('click', sendEx)
    $('#ex-input').addEventListener('keydown', e => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); sendEx() } })
    $('#ex-go').addEventListener('click', async e => {
      if (X.pending && !confirm('مدل هنوز جواب آخر را نداده. بدون آن شروع شود؟')) return
      const before = S.runs[0]?.id
      await act('expand', { sources: [...X.picks], messages: X.chat }, e.currentTarget)
      if (S.runs[0]?.id !== before) { X.chat = []; X.pending = null; saveEx() }
    })
  }
  const exVisible = () => {
    const q = norm(X.q)
    return (S.data?.sources ?? []).filter(s => !q || norm(`${s.code} ${s.title} ${s.kind} ${s.note} ${s.category || ''}`).includes(q))
  }
  function exCount() {
    const el = $('#ex-count')
    if (el) el.textContent = X.picks.size ? `${fa(X.picks.size)} انتخاب` : 'همه'
  }
  function renderExList() {
    const el = $('#ex-list')
    if (!el) return
    const list = exVisible()
    const item = s => `<label class="check${X.picks.has(s.code) ? ' on' : ''}" title="${esc(s.note && s.note !== '—' ? s.note : s.path)}"><input type="checkbox" value="${esc(s.code)}" ${X.picks.has(s.code) ? 'checked' : ''} /><span><b><bdi dir="ltr" class="code">${esc(s.code)}</bdi> ${esc(s.title)}</b><span class="t3" style="font-size:11.5px">${esc(s.kind || '')}</span></span></label>`
    el.innerHTML = list.length
      ? srcGroups(list).map(g => {
        const n = g.items.filter(s => X.picks.has(s.code)).length
        return `<label class="ex-cat"><input type="checkbox" data-cat="${esc(g.name)}" ${n === g.items.length ? 'checked' : ''} ${n && n < g.items.length ? 'data-some' : ''} /><b>${esc(g.name || 'بدون دسته')}</b><span class="t3">${n ? `${fa(n)} از ` : ''}${fa(g.items.length)}</span></label>${g.items.map(item).join('')}`
      }).join('')
      : '<div class="empty">منبعی پیدا نشد</div>'
    el.querySelectorAll('[data-some]').forEach(x => { x.indeterminate = true })
    exCount()
  }
  function renderExChat() {
    const box = $('#ex-msgs')
    if (!box) return
    box.innerHTML = X.chat.length
      ? X.chat.map(m => `<div class="msg ${m.role}"><div class="who">${m.role === 'user' ? 'تو' : 'مدل'}</div><div class="md">${md(m.text)}</div></div>`).join('')
      : '<div class="empty" style="padding:10px">می‌توانی پیش از شروع، خواسته‌ات را با مدل روشن کنی؛ یا مستقیم «شروع کار» را بزن.</div>'
    if (X.pending) box.insertAdjacentHTML('beforeend', typing('مدل'))
    box.scrollTop = box.scrollHeight
    $('#ex-send').disabled = !!X.pending
  }
  async function sendEx() {
    const input = $('#ex-input')
    const text = input.value.trim()
    if (!text || X.pending) return
    X.chat.push({ role: 'user', text }); saveEx(); input.value = ''
    try { await ask(X, 'expand', { sources: [...X.picks] }, renderExChat) } catch (err) { X.chat.push({ role: 'assistant', text: `خطا: ${err.message ?? err}` }); renderExChat() }
  }

  // ——— 2. Telegram assistant ———
  const ACT = {
    send: 'ارسال پست تازه', send_file: 'ارسال فایل به کانال', pin: 'پین کردن پست', unpin: 'برداشتن پین', unpin_all: 'برداشتن همهٔ پین‌ها', edit: 'ویرایش پست',
    delete: 'حذف پست', invite: 'ساخت لینک دعوت با تأیید', welcome_get: 'دیدن متن خوش‌آمد', welcome_set: 'تغییر متن خوش‌آمد',
  }
  const tgUrl = id => `https://t.me/${T.ov?.channel?.username ?? 'your_channel'}/${id}`

  async function loadTg(force) {
    if (T.loading || (T.ov && !force)) return renderTgPanel()
    T.loading = true; renderTgPanel()
    try {
      const r = await fetch('/api/telegram', { cache: 'no-store' })
      const b = await r.json()
      if (!r.ok) throw new Error(b.error)
      T.ov = b; T.err = null
    } catch (err) { T.err = String(err.message ?? err) }
    T.loading = false
    renderTgPanel()
  }

  async function tgDo(a, btn) {
    const risky = { send: 'این پست به کانال فرستاده شود؟', send_file: 'این فایل به کانال فرستاده شود؟', delete: `پست #${a.message_id} از کانال حذف شود؟ برگشت ندارد.`, unpin_all: 'همهٔ پین‌های کانال برداشته شود؟', edit: `متن پست #${a.message_id} عوض شود؟`, welcome_set: 'متن خوش‌آمد ربات عوض شود؟' }
    if (risky[a.action] && !confirm(risky[a.action])) return null
    const was = btn?.innerHTML
    if (btn) { btn.disabled = true; btn.innerHTML = '<span class="spin"></span>' }
    try {
      const r = await fetch('/api/telegram/action', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(a) })
      const b = await r.json()
      if (!r.ok) throw new Error(b.error)
      toast(`${ACT[a.action] ?? 'کار'} انجام شد`, b.url ?? b.invite_link ?? '', 'ok')
      loadTg(true)
      return b
    } catch (err) {
      toast('تلگرام انجام نداد', String(err.message ?? err), 'err')
      return null
    } finally {
      if (btn?.isConnected) { btn.disabled = false; btn.innerHTML = was }
    }
  }

  function renderTgPanel() {
    const el = $('#tg-panel')
    if (!el || el.hidden) return
    const ov = T.ov, ch = ov?.channel
    const open = store.get('tgOpen', { posts: false, write: false })
    const posts = ov?.posts ?? []
    el.innerHTML = `
      <div class="tg-head">
        <span class="tg-dot${T.err || ov?.error ? ' off' : ''}"></span>
        <b>${esc(ch?.title ?? 'کانال من')}</b><bdi dir="ltr" class="t3">@${esc(ch?.username ?? 'your_channel')}</bdi>
        ${ch?.members ? `<span class="t3">· ${fa(ch.members)} عضو</span>` : ''}
        ${ch?.pinned ? `<a class="pill" href="${esc(tgUrl(ch.pinned.id))}" target="_blank" rel="noopener" title="${esc(ch.pinned.text)}">${I('flag', 12)} پین: #${fa(ch.pinned.id)}</a>` : ov ? '<span class="t3">· پستی پین نیست</span>' : ''}
        <span class="grow"></span>
        <button type="button" class="btn ghost icon sm" id="tg-refresh" title="تازه کردن" aria-label="تازه کردن">${T.loading ? '<span class="spin"></span>' : I('refresh', 15)}</button>
      </div>
      ${T.err || ov?.error ? `<div class="t3 tg-err">${esc(T.err ?? ov.error)}</div>` : ''}
      <details class="tg-sec" data-sec="write" ${open.write ? 'open' : ''}><summary>${I('plus', 13)} نوشتن مستقیم پست متنی</summary>
        <textarea id="tg-draft" class="tg-ta" placeholder="متن پست… (بدون Markdown؛ تا ۴۰۹۶ نویسه)">${esc(store.get('tgDraft', ''))}</textarea>
        <div class="row tg-row"><label class="auto-toggle" style="margin:0"><input type="checkbox" id="tg-silent" /> بی‌صدا</label>
          <label class="auto-toggle" style="margin:0"><input type="checkbox" id="tg-pin" /> بعد از ارسال پین شود</label>
          <span class="t3" id="tg-len"></span><span class="grow"></span>
          <button type="button" class="btn primary sm" id="tg-send">${I('send', 14)}ارسال به کانال</button></div>
      </details>
      <details class="tg-sec" data-sec="posts" ${open.posts ? 'open' : ''}><summary>${I('list', 13)} پست‌های اخیر <span class="t3">(${fa(posts.length)})</span></summary>
        ${ov?.serverError ? `<div class="t3 tg-err">${esc(ov.serverError)}</div>` : ''}
        <div class="tg-posts">${posts.length ? posts.map(p => `<div class="tg-post${p.pinned ? ' pinned' : ''}">
          <a href="${esc(p.url)}" target="_blank" rel="noopener" class="tg-id" dir="ltr">#${p.id}</a>
          <span class="tg-kind">${I(p.kind === 'video' ? 'video' : 'file', 13)}</span>
          <span class="tg-lbl" title="${esc(p.text ?? p.label)}">${esc(p.label)}</span>
          <span class="t3 tg-at">${p.at ? new Date(p.at).toLocaleDateString(G, { day: 'numeric', month: 'short' }) : ''}</span>
          ${p.pinned ? `<button type="button" class="btn ghost sm" data-tgq='${esc(JSON.stringify({ action: 'unpin', message_id: p.id }))}'>برداشتن پین</button>` : `<button type="button" class="btn ghost sm" data-tgq='${esc(JSON.stringify({ action: 'pin', message_id: p.id }))}'>${I('flag', 13)}پین</button>`}
          <button type="button" class="btn ghost icon sm danger" title="حذف از کانال" aria-label="حذف پست ${p.id}" data-tgq='${esc(JSON.stringify({ action: 'delete', message_id: p.id }))}'>${I('trash', 13)}</button>
        </div>`).join('') : `<div class="empty" style="padding:8px">${T.loading ? 'در حال خواندن…' : 'پستی ثبت نشده'}</div>`}</div>
        <div class="t3" style="font-size:11px">ربات تاریخچهٔ کانال را نمی‌بیند: این فهرست ویدیوهایی است که سرور فرستاده و پست‌هایی که از همین داشبورد رفته. برای پست دیگر، لینکش را به دستیار بده.</div>
      </details>`
    const draft = $('#tg-draft')
    const len = () => { $('#tg-len').textContent = draft.value.length ? `${fa(draft.value.length)} نویسه` : '' }
    len()
    draft.addEventListener('input', () => { store.set('tgDraft', draft.value); len() })
    $('#tg-refresh').addEventListener('click', () => loadTg(true))
    $('#tg-send').addEventListener('click', async e => {
      const text = draft.value.trim()
      if (!text) return toast('متن پست خالی است')
      const r = await tgDo({ action: 'send', text, silent: $('#tg-silent').checked, pin: $('#tg-pin').checked }, e.currentTarget)
      if (r) { store.set('tgDraft', ''); draft.value = ''; len() }
    })
    el.querySelectorAll('details.tg-sec').forEach(d => d.addEventListener('toggle', () => { const o = store.get('tgOpen', { posts: false, write: false }); o[d.dataset.sec] = d.open; store.set('tgOpen', o) }))
  }

  // Assistant answers: ```tg {json}``` blocks become action cards the owner runs with one click.
  const BLOCK = /```(?:tg|json)?\s*\n(\{[\s\S]*?\})\s*\n?```/g
  function splitAnswer(text) {
    const parts = []
    let last = 0
    for (const m of String(text).matchAll(BLOCK)) {
      let a
      try { a = JSON.parse(m[1]) } catch { continue }
      if (!a || !ACT[a.action]) continue
      parts.push({ text: text.slice(last, m.index) }, { action: a })
      last = m.index + m[0].length
    }
    parts.push({ text: text.slice(last) })
    return parts
  }
  function card(a, mi, bi, done) {
    const key = `${mi}:${bi}`
    const idLink = a.message_id ? `<a href="${esc(tgUrl(a.message_id))}" target="_blank" rel="noopener" dir="ltr">#${esc(a.message_id)}</a>` : ''
    const needsText = ['send', 'edit', 'welcome_set', 'send_file'].includes(a.action)
    const f = a.action === 'send_file' ? fileById(a.file) : null
    const fileLine = a.action === 'send_file' ? `<div class="tg-file">${I(f?.kind === 'image' ? 'image' : f?.kind === 'video' ? 'video' : 'file', 14)}<span dir="auto">${esc(f?.name ?? a.url ?? a.file ?? '؟')}</span>${f?.size ? `<span class="t3">${sizeOf(f.size)}</span>` : ''}${!f && a.file ? '<span class="tg-err">پیوست پیدا نشد</span>' : ''}</div>` : ''
    return `<div class="tg-card${done ? ' done' : ''}" data-card="${key}">
      <div class="tg-card-h">${I(a.action === 'delete' ? 'trash' : a.action === 'send' || a.action === 'send_file' ? 'send' : a.action.startsWith('welcome') ? 'users' : a.action === 'invite' ? 'link' : 'flag', 14)}<b>${ACT[a.action]}</b> ${idLink}<span class="grow"></span>${done ? `<span class="badge ready">${I('check', 11)} انجام شد</span>` : ''}</div>
      ${fileLine}
      ${needsText ? `<textarea class="tg-ta${a.action === 'send_file' ? ' short' : ''}" data-cardtext ${done ? 'readonly' : ''} placeholder="${a.action === 'send_file' ? 'زیرنویس (اختیاری، تا ۱۰۲۴ نویسه)' : ''}">${esc(a.action === 'send_file' ? a.caption ?? '' : a.text ?? '')}</textarea>` : ''}
      ${(a.action === 'send' || a.action === 'send_file') && !done ? `<div class="row tg-row"><label class="auto-toggle" style="margin:0"><input type="checkbox" data-cardsilent ${a.silent ? 'checked' : ''}/> بی‌صدا</label><label class="auto-toggle" style="margin:0"><input type="checkbox" data-cardpin ${a.pin ? 'checked' : ''}/> پین بعد از ارسال</label></div>` : ''}
      ${done && typeof done === 'object' && (done.text || done.invite_link || done.url) ? `<div class="tg-out" dir="auto">${esc(done.text ?? done.invite_link ?? done.url)}</div>` : ''}
      ${done ? '' : `<div class="row tg-row"><span class="grow"></span><button type="button" class="btn ${a.action === 'delete' ? 'danger' : 'primary'} sm" data-cardgo="${key}">${a.action === 'send' || a.action === 'send_file' ? `${I('send', 13)}ارسال به کانال` : 'اجرا'}</button></div>`}
    </div>`
  }
  function renderTg() {
    if (!T.ov && !T.loading && !T.err) loadTg(false)
    const box = $('#msgs')
    box.innerHTML = T.chat.length
      ? T.chat.map((m, mi) => m.role === 'user'
        ? `<div class="msg user"><div class="who">تو</div>${m.text ? `<div class="md">${md(m.text)}</div>` : ''}${fileChips(m.files)}</div>`
        : `<div class="msg assistant tg-msg"><div class="who">دستیار تلگرام</div>${splitAnswer(m.text).map((p, bi) => p.action ? card(p.action, mi, bi, m.done?.[bi]) : p.text.trim() ? `<div class="md">${md(p.text)}</div>` : '').join('')}</div>`).join('')
      : '<div class="empty">از دستیار بخواه پستی بنویسد یا کاری با ربات انجام دهد؛ مثلاً «یک پست کوتاه برای معرفی کانال بنویس» یا «پست ریل K12 را پین کن». هر کار فقط با زدن «اجرا» انجام می‌شود.</div>'
    if (T.pending) box.insertAdjacentHTML('beforeend', typing('دستیار تلگرام'))
    box.scrollTop = box.scrollHeight
    $('#chat-send').disabled = !!T.pending
    box.querySelectorAll('[data-cardgo]').forEach(b => b.addEventListener('click', async () => {
      const [mi, bi] = b.dataset.cardgo.split(':').map(Number)
      const m = T.chat[mi]
      const a = { ...splitAnswer(m.text)[bi].action }
      const el = b.closest('.tg-card')
      const ta = el.querySelector('[data-cardtext]')
      if (ta) a[a.action === 'send_file' ? 'caption' : 'text'] = ta.value
      if (a.action === 'send' || a.action === 'send_file') { a.silent = el.querySelector('[data-cardsilent]')?.checked; a.pin = el.querySelector('[data-cardpin]')?.checked }
      const r = await tgDo(a, b)
      if (!r) return
      m.done = { ...(m.done ?? {}), [bi]: r.text || r.invite_link || r.url ? { text: r.text, invite_link: r.invite_link, url: r.url } : true }
      saveTg(); renderTg()
    }))
  }
  async function sendTg() {
    const input = $('#chat-input')
    const text = input.value.trim()
    if ((!text && !T.files.length) || T.pending) return
    if (T.files.some(f => !f.id)) return toast('صبر کن پیوست‌ها بارگذاری شوند')
    const files = T.files.map(({ id, name, kind, size, chars, url }) => ({ id, name, kind, size, chars, url }))
    const btn = $('#chat-send'), was = btn.innerHTML
    const links = [...new Set(text.match(/https?:\/\/[^\s<>"'«»)]+/g) ?? [])].map(u => u.replace(/[.,،؛!?]+$/, '')).filter(u => !/t\.me\/(s\/)?your_channel\/\d+/i.test(u)).slice(0, 3)
    if (links.length) {
      btn.disabled = true; btn.innerHTML = '<span class="spin"></span> خواندن لینک…'
      for (const url of links) {
        try {
          const r = await fetch('/api/telegram/link', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ url }) })
          const b = await r.json()
          if (!r.ok) throw new Error(b.error)
          files.push({ id: b.id, name: b.name, kind: b.kind, size: b.size, chars: b.chars, url: b.url })
        } catch (err) { toast('لینک خوانده نشد', `${url} · ${err.message ?? err}`, 'err') }
      }
      btn.disabled = false; btn.innerHTML = was
    }
    T.chat.push({ role: 'user', text, files }); T.files = []; renderTgFiles(); saveTg(); input.value = ''
    try { await ask(T, 'telegram', {}, renderTg) } catch (err) { T.chat.push({ role: 'assistant', text: `خطا: ${err.message ?? err}` }); renderTg() }
  }

  // ——— attachments ———
  const KIND_IC = { pdf: 'file', text: 'file', image: 'image', video: 'video', audio: 'headphones', link: 'link', file: 'paperclip' }
  const KIND_FA = { pdf: 'PDF', text: 'متن', image: 'تصویر', video: 'ویدیو', audio: 'صدا', link: 'لینک', file: 'فایل' }
  function fileById(id) {
    if (!id) return null
    for (let i = T.chat.length - 1; i >= 0; i--) { const f = (T.chat[i].files ?? []).find(x => x.id === id); if (f) return f }
    return null
  }
  const fileChips = list => list?.length ? `<div class="tg-chips">${list.map(f => `<span class="tg-chip" title="${esc(f.url ?? f.name)}">${I(KIND_IC[f.kind] ?? 'paperclip', 13)}${f.url ? `<a href="${esc(f.url)}" target="_blank" rel="noopener" dir="auto">${esc(f.name)}</a>` : `<span dir="auto">${esc(f.name)}</span>`}<span class="t3">${KIND_FA[f.kind] ?? ''}${f.chars ? ` · ${fa(f.chars)} نویسه خوانده شد` : f.kind === 'image' || f.kind === 'video' ? '' : ' · متنی خوانده نشد'}</span></span>`).join('')}</div>` : ''

  function renderTgFiles() {
    const el = $('#tg-files')
    if (!el) return
    el.innerHTML = T.files.map((f, i) => `<div class="ifile${f.id ? '' : ' up'}" title="${esc(f.name)}">
      <span class="ic">${I(KIND_IC[f.kind] ?? 'paperclip', 15)}</span><span class="nm">${esc(f.name)}</span>
      <span class="t3 sz">${f.id ? `${sizeOf(f.size)}${f.chars ? ` · ${fa(f.chars)} نویسه` : ''}` : `${Math.round((f.progress ?? 0) * 100)}٪`}</span>
      ${f.id ? `<button type="button" data-tgfile="${i}" aria-label="حذف">${I('x', 13)}</button>` : `<i style="width:${Math.round((f.progress ?? 0) * 100)}%"></i>`}</div>`).join('')
    el.querySelectorAll('[data-tgfile]').forEach(b => b.addEventListener('click', () => { T.files.splice(Number(b.dataset.tgfile), 1); renderTgFiles() }))
  }
  function addTgFiles(list) {
    for (const file of list) {
      if (file.size > 200e6) { toast('فایل خیلی بزرگ است', `${file.name}: بیشتر از ۲۰۰ مگابایت`, 'err'); continue }
      const item = { name: file.name, size: file.size, kind: 'file', progress: 0, id: null }
      T.files.push(item)
      const xhr = new XMLHttpRequest()
      xhr.open('POST', `/api/telegram/upload?name=${encodeURIComponent(file.name)}`)
      xhr.upload.onprogress = e => { if (e.lengthComputable) { item.progress = e.loaded / e.total; renderTgFiles() } }
      xhr.onload = () => {
        if (xhr.status === 200) Object.assign(item, JSON.parse(xhr.responseText))
        else { T.files.splice(T.files.indexOf(item), 1); toast('فایل بارگذاری نشد', file.name, 'err') }
        renderTgFiles()
      }
      xhr.onerror = () => { T.files.splice(T.files.indexOf(item), 1); renderTgFiles(); toast('آپلود قطع شد', file.name, 'err') }
      xhr.send(file)
    }
    renderTgFiles()
  }
  $('#tg-pick')?.addEventListener('click', () => $('#tg-input').click())
  $('#tg-input')?.addEventListener('change', e => { addTgFiles([...e.target.files]); e.target.value = '' })

  document.addEventListener('click', e => {
    const q = e.target.closest('[data-tgq]')
    if (q) { e.preventDefault(); e.stopPropagation(); tgDo(JSON.parse(q.dataset.tgq), q) }
  }, true)

  window.Assist = {
    showExpand,
    onChatResult: r => take(X, r, saveEx, renderExChat, 'مدل') || take(T, r, saveTg, () => { if (chatMode() === 'telegram') renderTg() }, 'دستیار تلگرام'),
    tgMount: () => loadTg(false),
    renderTg,
    sendTg,
    addTgFiles,
    clearTg: () => { T.chat = []; T.pending = null; saveTg(); renderTg() },
  }
})()
