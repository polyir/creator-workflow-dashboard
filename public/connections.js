// The Connections tab: add and test the services this install may use, and choose which one does each
// media job. Keys are sent to the local server once and never come back.
(() => {
  const el = () => document.getElementById('connections')
  const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c])
  const icon = (name, size) => (typeof I === 'function' ? I(name, size) : '')
  const note = (title, text, kind) => (typeof toast === 'function' ? toast(title, text, kind) : 0)
  const open = new Set()
  const picks = new Map() // connection id → Set of ticked models, kept across redraws
  let data = null

  const GROUPS = [
    ['agent', 'برنامه‌های روی این کامپیوتر', 'با حساب خودت کار می‌کنند و کلید API نمی‌خواهند.'],
    ['model', 'مدل‌های زبانی (API)', 'دستیار داخلی داشبورد با این‌ها تولید را اجرا می‌کند.'],
    ['media', 'صدا، تصویر و ویدیو', 'سرویس‌هایی که فایل رسانه می‌سازند.'],
    ['publish', 'انتشار و ذخیره', 'هر ارسال فقط بعد از کلیک تأیید تو انجام می‌شود.'],
    ['source', 'منابع و سیگنال‌ها', 'اختیاری.'],
  ]
  const STATUS = {
    connected: ['وصل است', 'ok'], saved: ['ذخیره شد', 'idea'], choose: ['مدل انتخاب کن', 'warn'], signin: ['ورود لازم است', 'warn'],
    missing: ['در دسترس نیست', 'idea'], error: ['خطا', 'danger'], off: ['خاموش', 'idea'], none: ['وصل نیست', 'idea'],
  }

  async function api(path, method = 'GET', body) {
    const res = await fetch(`/api/connections${path}`, { method, headers: body ? { 'content-type': 'application/json' } : {}, body: body ? JSON.stringify(body) : undefined })
    const out = await res.json().catch(() => ({}))
    if (!res.ok) throw new Error(out.error ?? `HTTP ${res.status}`)
    return out
  }

  function update(out) {
    if (out.connections) data = out
    render()
    window.reloadModels?.()
  }

  async function load() {
    try { data = await api('') } catch (err) { el().innerHTML = `<div class="empty">${esc(err.message)}</div>`; return }
    render()
  }

  // ——— drawing ———
  const field = (f, id) => {
    const name = `cx-${id}-${f.name}`
    const label = `<label class="cx-l" for="${name}">${esc(f.label)}${f.optional ? ' <span class="t3">(اختیاری)</span>' : ''}</label>`
    if (f.type === 'select') return `<div class="cx-f">${label}<select class="input" id="${name}" name="${f.name}">${f.options.map(o => `<option${o === f.value ? ' selected' : ''}>${esc(o)}</option>`).join('')}</select></div>`
    if (f.type === 'textarea') return `<div class="cx-f">${label}<textarea class="input" id="${name}" name="${f.name}" rows="3" dir="ltr" spellcheck="false">${esc(f.value)}</textarea></div>`
    const keep = f.secret && f.isSaved
    const hint = keep ? 'ذخیره شده؛ خالی بگذار تا بماند' : ''
    return `<div class="cx-f">${label}<input class="input" id="${name}" name="${f.name}" type="${f.secret ? 'password' : 'text'}" dir="ltr" autocomplete="off" spellcheck="false" value="${esc(f.value)}" placeholder="${hint}"/></div>`
  }

  function modelPicker(c) {
    const chosen = picks.get(c.id) ?? new Set(String(c.fields.find(f => f.name === 'models')?.value ?? '').split(',').map(s => s.trim()).filter(Boolean))
    picks.set(c.id, chosen)
    const all = [...new Set([...chosen, ...c.available])]
    const typed = c.fields.find(f => f.name === 'models')
    const text = `<input class="input" name="models" type="text" dir="ltr" autocomplete="off" spellcheck="false" value="${esc([...chosen].join(', '))}" aria-label="${esc(typed.label)}"/>`
    if (!all.length) return `<div class="cx-f"><span class="cx-l">${esc(typed.label)}</span>${text}</div>`
    return `<div class="cx-f"><span class="cx-l">${esc(typed.label)}</span>${text}
      <input class="input cx-filter" type="search" placeholder="جست‌وجو در مدل‌ها…" dir="ltr" aria-label="جست‌وجو در مدل‌ها…"/>
      <div class="cx-models">${all.slice(0, 600).map(m => `<label class="sk${chosen.has(m) ? ' on' : ''}" data-m="${esc(m.toLowerCase())}"><input type="checkbox" data-model="${esc(m)}"${chosen.has(m) ? ' checked' : ''}/><span dir="ltr">${esc(m)}</span></label>`).join('')}</div></div>`
  }

  function card(c) {
    const [label, tone] = STATUS[c.status] ?? STATUS.none
    const isSet = !['none', 'missing'].includes(c.status)
    const fields = c.fields.filter(f => f.name !== 'models').map(f => field(f, c.id)).join('')
    const models = c.fields.some(f => f.name === 'models') ? modelPicker(c) : ''
    const links = [c.console && `<a class="btn ghost sm" href="${esc(c.console)}" target="_blank" rel="noopener">${icon('external', 13)}گرفتن کلید</a>`, c.docs && `<a class="btn ghost sm" href="${esc(c.docs)}" target="_blank" rel="noopener">${icon('book', 13)}راهنما</a>`].filter(Boolean).join('')
    const hasForm = c.fields.length > 0
    return `<details class="cx-card" data-id="${c.id}"${open.has(c.id) ? ' open' : ''}>
      <summary><b>${esc(c.name)}</b><span class="pill ${tone} xs">${label}</span></summary>
      <div class="cx-body">
        ${c.help.length ? `<ol class="cx-help">${c.help.map(h => `<li>${esc(h)}</li>`).join('')}</ol>` : ''}
        ${c.message ? `<div class="cx-msg${c.status === 'error' ? ' bad' : ''}" dir="auto">${esc(c.message)}</div>` : ''}
        <form class="cx-form">${fields}${models}
          <div class="cx-acts">
            ${hasForm ? `<button type="submit" class="btn primary sm">ذخیره و آزمایش</button>` : `<button type="button" class="btn sm" data-cx="test">آزمایش</button>`}
            ${c.kind === 'cli' && c.status === 'signin' ? `<button type="button" class="btn sm" data-cx="login">ورود</button>` : ''}
            ${c.oauth ? `<button type="button" class="btn sm" data-cx="authorize">ورود با Google</button>` : ''}
            ${c.status === 'off' ? `<button type="button" class="btn sm" data-cx="enable">روشن کردن</button>` : isSet && c.id !== 'openverse' ? `<button type="button" class="btn ghost sm" data-cx="remove">${['cli', 'app'].includes(c.kind) ? 'خاموش کردن' : 'حذف'}</button>` : ''}
            <span class="grow"></span>${links}
          </div>
        </form>
      </div>
    </details>`
  }

  function routes() {
    return `<section class="card"><div class="sec-h">${icon('settings', 18)}<h2>کدام سرویس کدام کار را انجام دهد</h2><span class="sub">تولیدها همین‌ها را استفاده می‌کنند.</span></div>
      <div class="cx-routes">${data.capabilities.map(c => {
        const current = c.active?.provider ?? ''
        const chosen = c.chosen?.provider === current ? c.chosen : null
        return `<div class="cx-route" data-cap="${c.id}"><b>${esc(c.label)}</b>
          ${c.options.length ? `<select class="input" data-r="provider" aria-label="سرویس">${c.options.map(o => `<option value="${o.id}"${o.id === current ? ' selected' : ''}>${esc(o.name)}</option>`).join('')}</select>
          <input class="input" data-r="model" dir="ltr" value="${esc(chosen?.model ?? '')}" placeholder="${esc(c.options.find(o => o.id === current)?.defaultModel || 'شناسهٔ مدل')}" aria-label="شناسهٔ مدل"/>
          ${c.id === 'voice' ? `<input class="input" data-r="voice" dir="ltr" value="${esc(chosen?.voice ?? '')}" placeholder="شناسهٔ صدا (voice id)" aria-label="شناسهٔ صدا"/>` : '<span></span>'}`
          : '<span class="t3 cx-none">سرویسی وصل نیست؛ از فهرست پایین یکی را وصل کن.</span>'}
        </div>`
      }).join('')}</div></section>`
  }

  function customForm(type) {
    const form = data.customForms[type]
    const id = `new-${type}`
    return `<details class="cx-card cx-new" data-id="${id}" data-type="${type}"${open.has(id) ? ' open' : ''}>
      <summary>${icon('plus', 14)}<b>${type === 'llm' ? 'سرویس مدل دلخواه' : 'API رسانهٔ دلخواه'}</b></summary>
      <div class="cx-body"><ol class="cx-help">${form.help.map(h => `<li>${esc(h)}</li>`).join('')}</ol>
      <form class="cx-form">${form.fields.map(f => (f.name === 'models' ? `<div class="cx-f"><label class="cx-l">${esc(f.label)}</label><input class="input" name="models" dir="ltr" autocomplete="off"/></div>` : field({ ...f }, id))).join('')}
      <div class="cx-acts"><button type="submit" class="btn primary sm">افزودن و آزمایش</button></div></form></div></details>`
  }

  function render() {
    if (!data) return
    el().innerHTML = `<p class="cx-intro">هر سرویسی را که داری اینجا وصل کن؛ مدل‌ها و تولیدها فقط از همین‌ها استفاده می‌کنند. کلیدها فقط روی همین کامپیوتر ذخیره می‌شوند.</p>
      ${data.models ? '' : '<div class="banner"><b>برای شروع، دست‌کم یک مدل لازم است:</b> یکی از برنامه‌ها یا API مدل‌های زیر را وصل کن.</div>'}
      ${routes()}
      ${GROUPS.map(([group, title, hint]) => `<section class="card"><div class="sec-h"><h2 class="h-sm">${title}</h2><span class="sub">${hint}</span></div>
        <div class="cx-grid">${data.connections.filter(c => c.group === group).map(card).join('')}${group === 'model' ? customForm('llm') : group === 'media' ? customForm('media') : ''}</div></section>`).join('')}`
  }

  // ——— actions ———
  async function submit(form) {
    const box = form.closest('.cx-card')
    const fields = Object.fromEntries([...form.querySelectorAll('[name]')].map(i => [i.name, i.value]))
    const type = box.dataset.type
    const button = form.querySelector('[type="submit"]')
    button.disabled = true
    try {
      const saved = await api(type ? '/new' : `/${box.dataset.id}`, 'POST', { fields, type })
      const id = saved.id
      if (type) open.delete(box.dataset.id)
      open.add(id)
      picks.delete(id)
      const oauth = saved.connections.find(c => c.id === id)?.oauth
      if (oauth) { update(saved); return note('ذخیره شد', 'حالا «ورود با Google» را بزن', 'ok') }
      const tested = await api(`/${id}/test`, 'POST', {})
      picks.delete(id)
      update(tested)
      note(tested.ok ? 'وصل شد' : 'آزمایش موفق نبود', tested.message, tested.ok ? 'ok' : 'err')
    } catch (err) {
      note('ذخیره نشد', err.message, 'err')
      button.disabled = false
    }
  }

  async function act(button) {
    const id = button.closest('.cx-card').dataset.id
    const what = button.dataset.cx
    button.disabled = true
    try {
      if (what === 'test') { const out = await api(`/${id}/test`, 'POST', {}); update(out); note(out.ok ? 'وصل است' : 'آزمایش موفق نبود', out.message, out.ok ? 'ok' : 'err') }
      if (what === 'enable') update(await api(`/${id}/enable`, 'POST', {}))
      if (what === 'remove') { if (!confirm('این اتصال از داشبورد برداشته شود؟')) { button.disabled = false; return } picks.delete(id); update(await api(`/${id}`, 'DELETE')) }
      if (what === 'login') { await api(`/${id}/login`, 'POST', {}); note('مرورگر برای ورود باز می‌شود', 'بعد از ورود «ذخیره و آزمایش» را بزن', 'ok'); button.disabled = false }
      if (what === 'authorize') { const out = await api(`/${id}/authorize`, 'POST', {}); location.href = out.url }
    } catch (err) {
      note('انجام نشد', err.message, 'err')
      button.disabled = false
    }
  }

  function bind() {
    const root = el()
    root.addEventListener('submit', e => { e.preventDefault(); submit(e.target) })
    root.addEventListener('click', e => { const b = e.target.closest('[data-cx]'); if (b) act(b) })
    root.addEventListener('toggle', e => {
      const id = e.target.dataset?.id
      if (id) e.target.open ? open.add(id) : open.delete(id)
    }, true)
    root.addEventListener('input', e => {
      if (!e.target.classList.contains('cx-filter')) return
      const q = e.target.value.trim().toLowerCase()
      for (const label of e.target.parentElement.querySelectorAll('[data-m]')) label.hidden = !label.dataset.m.includes(q)
    })
    root.addEventListener('change', async e => {
      const box = e.target.closest('.cx-card'), route = e.target.closest('.cx-route')
      if (e.target.dataset.model !== undefined) {
        const set = picks.get(box.dataset.id)
        e.target.checked ? set.add(e.target.dataset.model) : set.delete(e.target.dataset.model)
        e.target.closest('.sk').classList.toggle('on', e.target.checked)
        box.querySelector('[name="models"]').value = [...set].join(', ')
      } else if (e.target.name === 'models' && box && !box.dataset.type) {
        picks.set(box.dataset.id, new Set(e.target.value.split(',').map(s => s.trim()).filter(Boolean)))
      } else if (route) {
        const value = k => route.querySelector(`[data-r="${k}"]`)?.value ?? ''
        const changed = e.target.dataset.r === 'provider'
        try { update(await api(`/routes/${route.dataset.cap}`, 'POST', { provider: value('provider'), model: changed ? '' : value('model'), voice: changed ? '' : value('voice') })) } catch (err) { note('ذخیره نشد', err.message, 'err') }
      }
    })
  }

  document.addEventListener('DOMContentLoaded', () => {
    bind()
    load()
    document.getElementById('tab-connections').addEventListener('click', load)
  })
})()
