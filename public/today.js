'use strict'
/* Header chrome (order ribbon, tab counts, freshness) and the «امروز» tab.
 * Shares app.js globals (S, $, esc, fa, I, …). Only real data from /api/data and /api/today. */

// ——— chrome ———
function renderChrome(d) {
  const order = d.order
  const nextAt = order.findIndex(o => o.status !== 'published')
  const sig = order.map(o => `${o.code}:${o.status}`).join(',')
  const changed = S.prevOrder && S.prevOrder !== sig ? new Set(order.filter(o => !S.prevOrder.split(',').includes(`${o.code}:${o.status}`)).map(o => o.code)) : new Set()
  S.prevOrder = sig
  const chip = (o, cls = '', extra = '') => `<button type="button" class="oc ${o.status}${cls}${changed.has(o.code) ? ' flash' : ''}" data-detail="${esc(o.code)}" data-series="${o.series ?? ''}" title="${esc(o.code)} · ${esc(o.topic)} · ${STATUS[o.status]?.label ?? ''}">${extra}<span class="dot"></span>${esc(o.code)}${cls.includes('next') ? '<span class="tag">بعدی</span>' : ''}</button>`
  const sep = (cls = '') => `<span class="sep${cls}" aria-hidden="true">${I('chevron-left', 12)}</span>`
  let html = ''
  if (!order.length) html = '<span class="t3" style="font-size:12px;padding:0 8px">ترتیبی در تقویم سری ۲ ثبت نشده</span>'
  else if (nextAt < 0) html = `<span class="t3" style="font-size:12px;padding:0 8px">همهٔ ${fa(order.length)} ویدیوی ترتیب منتشر شده</span>`
  else {
    const prev = order.slice(0, nextAt).reverse().find(o => o.status === 'published')
    const after = order.slice(nextAt + 1, nextAt + 3)
    if (prev) html += chip(prev, ' prev') + sep(' prev')
    html += chip(order[nextAt], ' next')
    after.forEach((o, i) => { html += sep(i ? ' far' : '') + chip(o, i ? ' far' : '') })
  }
  $('#order').innerHTML = html
  $('#order-n').textContent = fa(order.length)
  const n = st => order.filter(o => o.status === st).length
  $('#order-sum').textContent = `· ${fa(n('published'))} منتشر · ${fa(n('ready'))} آماده · ${fa(n('idea'))} ایده`
  $('#order-all').innerHTML = order.map((o, i) => `<button type="button" class="oc ${o.status}${i === nextAt ? ' next' : ''}" data-detail="${esc(o.code)}" data-series="${o.series ?? ''}" title="${esc(o.topic)}"><span class="n">${fa(i + 1)}</span><span class="dot"></span>${esc(o.code)}</button>`).join('')

  // tab counts
  const waiting = S.runs.filter(needsYou).length
  const alerts = S.today?.alerts?.length ?? 0
  const setCount = (tab, val, hot = false, title = '') => {
    const el = $(`[data-count="${tab}"]`)
    if (!el) return
    el.hidden = !val
    el.textContent = val ? fa(val) : ''
    el.classList.toggle('hot', hot)
    el.title = title
  }
  setCount('today', waiting + alerts, waiting > 0, `${fa(waiting)} منتظر تو · ${fa(alerts)} هشدار`)
  setCount('production', d.rows.filter(r => !r.isPublished && r.status === 'idea').length, false, 'منتظر تولید')
  setCount('publish', d.rows.filter(r => !r.isPublished && r.status === 'ready').length, false, 'آمادهٔ انتشار')
  setCount('sources', d.sources.length, false, 'منبع')
  $('#fresh').innerHTML = `${I('refresh', 13)}داده‌ها ${hhmm(d.loadedAt)}`
}

// ——— today ———
const ago = ts => {
  const m = Math.round((Date.now() - Date.parse(ts)) / 60000)
  if (!Number.isFinite(m)) return ''
  if (m < 1) return 'همین حالا'
  if (m < 60) return `${fa(m)} دقیقه پیش`
  const h = Math.round(m / 60)
  if (h < 24) return `${fa(h)} ساعت پیش`
  return `${fa(Math.round(h / 24))} روز پیش`
}

/** sparkline: x by real time, oldest left → newest right (also in RTL) */
function spark(points, color) {
  if (points.length < 2) return ''
  const W = 200, H = 34
  const ts = points.map(p => p.t), vs = points.map(p => p.v)
  const t0 = Math.min(...ts), t1 = Math.max(...ts), lo = Math.min(...vs), hi = Math.max(...vs)
  const pts = points.map(p => [((p.t - t0) / (t1 - t0 || 1)) * W, H - 3 - ((p.v - lo) / (hi - lo || 1)) * (H - 6)])
  const d = pts.map((p, i) => `${i ? 'L' : 'M'}${p[0].toFixed(1)} ${p[1].toFixed(1)}`).join(' ')
  const id = `sp${Math.random().toString(36).slice(2, 7)}`
  const last = pts.at(-1)
  return `<svg class="spark" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" direction="ltr" aria-hidden="true"><defs><linearGradient id="${id}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${color}" stop-opacity=".22"/><stop offset="1" stop-color="${color}" stop-opacity="0"/></linearGradient></defs>
    <path d="${d} L${W} ${H} L0 ${H} Z" fill="url(#${id})"/><path d="${d}" fill="none" stroke="${color}" stroke-width="1.75" vector-effect="non-scaling-stroke" stroke-linejoin="round" stroke-linecap="round"/>
    <circle cx="${last[0]}" cy="${last[1]}" r="2.5" fill="${color}"/></svg>`
}

function kpiTiles(d) {
  const DAY = 864e5, now = Date.now()
  const k = d.kpi
  // 1. followers: value + server's 7-day delta + last 30 days of account.csv
  const acc = d.account.map(p => ({ t: Date.parse(`${p.date}T12:00:00`), v: p.followers })).filter(p => now - p.t <= 30 * DAY)
  const fd = k.followersDelta7
  // 2. reach of posts published in the last 7 days vs the 7 days before (latest snapshot of each post)
  const age = p => now - tsDate(p.publishedAt).getTime()
  const cur = d.posts.filter(p => typeof p.reach === 'number' && age(p) <= 7 * DAY)
  const prev = d.posts.filter(p => typeof p.reach === 'number' && age(p) > 7 * DAY && age(p) <= 14 * DAY)
  const sum = xs => xs.reduce((s, p) => s + p.reach, 0)
  const rNow = sum(cur), rPrev = sum(prev)
  const rDelta = prev.length && rPrev > 0 ? (rNow - rPrev) / rPrev : null
  const daily = []
  for (let i = 13; i >= 0; i--) {
    const end = new Date(); end.setHours(23, 59, 59, 999); end.setDate(end.getDate() - i)
    const startT = end.getTime() - DAY
    daily.push({ t: end.getTime(), v: d.posts.filter(p => { const t = tsDate(p.publishedAt).getTime(); return t > startT && t <= end.getTime() }).reduce((s, p) => s + (p.reach ?? 0), 0) })
  }
  // 3. YouTube: no history in the data → value only, stale marker when old
  const ytAge = k.lastYtSnap ? (now - Date.parse(`${k.lastYtSnap}T12:00:00`)) / DAY : null
  const ytStale = ytAge === null || ytAge > 7
  // 4. ready to publish, in publish order
  const orderIdx = new Map(d.order.map((o, i) => [o.code, i]))
  const ready = d.rows.filter(r => !r.isPublished && r.status === 'ready').sort((a, b) => (orderIdx.get(a.code) ?? 999) - (orderIdx.get(b.code) ?? 999))
  return `<section class="kpis a-kpis" aria-label="شاخص‌ها">
    <div class="kpi">
      <div class="kpi-h"><span class="ig" style="display:inline-flex">${I('instagram', 15)}</span>فالوور اینستاگرام</div>
      <div class="kpi-v num">${fa(k.followers)}</div>
      <div class="kpi-s">${fd === null || fd === undefined ? `<span>اسنپ‌شات ${faDate(k.lastIgSnap)}</span>` : `<span class="delta ${fd >= 0 ? 'up' : 'down'}">${fd >= 0 ? '+' : '−'}${fa(Math.abs(fd))}</span>در ۷ روز`}</div>
      ${spark(acc, '#3ccf91')}
    </div>
    <div class="kpi" title="جمع ریچ پست‌هایی که در ۷ روز اخیر منتشر شده‌اند (آخرین اسنپ‌شات هر پست). پست‌های تازه‌تر هنوز وقت کمتری برای ریچ گرفتن داشته‌اند.">
      <div class="kpi-h">${I('eye', 15)}ریچ پست‌های ۷ روز اخیر</div>
      <div class="kpi-v num">${compact(rNow)}</div>
      <div class="kpi-s">${rDelta !== null ? `<span class="delta ${rDelta >= 0 ? 'up' : 'down'}">${rDelta >= 0 ? '+' : '−'}${Math.round(Math.abs(rDelta) * 100).toLocaleString(LOC)}٪</span>نسبت به ۷ روز قبل` : ''}<span>${fa(cur.length)} پست</span></div>
      ${spark(daily, '#a4abb6')}
    </div>
    <div class="kpi${ytStale ? ' stale' : ''}">
      <div class="kpi-h"><span class="yt" style="display:inline-flex">${I('youtube', 15)}</span>مشترک یوتیوب</div>
      <div class="kpi-v num">${fa(k.ytSubs)}</div>
      ${ytStale ? `<div class="kpi-s"><span class="pill warn xs">${I('clock', 11)}داده از ${faDate(k.lastYtSnap)}</span></div>` : ''}
      <div class="kpi-s">${compact(k.ytViews)} ویوی کل</div>
    </div>
    <div class="kpi">
      <div class="kpi-h">${I('send', 15)}آمادهٔ انتشار</div>
      <div class="kpi-v num">${fa(ready.length)}</div>
      <div class="covers">${ready.slice(0, 6).map(r => r.thumb ? `<img src="${media(r.thumb)}" alt="${esc(r.code)}" title="${esc(r.code)} · ${esc(r.topic)}" loading="lazy" />` : '').join('')}</div>
    </div>
  </section>`
}

function heroHtml(d, t) {
  const n = t?.next
  if (!n) return `<article class="hero a-hero"><div class="hero-body" style="grid-column:1/-1"><span class="now">ترتیب انتشار</span><h1 style="font-size:20px">ویدیوی بعدی‌ای در ترتیب انتشار نیست</h1><p class="t2">خط «ترتیب: …» در <bdi dir="ltr">Series 2/CONTENT_CALENDAR.md</bdi> را به‌روز کن.</p></div></article>`
  const row = d.rows.find(r => r.code === n.code && r.series === n.series) ?? rowOfCode(n.code)
  const r = row ?? { code: n.code, series: n.series, topic: n.topic, status: n.status, stage: 'idea' }
  const pos = d.order.findIndex(o => o.code === n.code)
  const run = liveRun(n.code)
  const hook = String(n.hook ?? '')
  const hookKind = (hook.match(/\(([^)]+)\)\s*$/) ?? [])[1]
  const hookText = hook.replace(/\s*\([^)]*\)\s*$/, '')
  const tm = String(n.teaser ?? '').match(/^\s*([A-Za-z]+\d*[A-Za-z]?)\s*[:：]\s*(.+)$/)
  const teaserTxt = tm ? tm[2] : n.teaser
  const st = n.status === 'ready' ? ['ok', 'آمادهٔ انتشار'] : n.status === 'published' ? ['', 'منتشر شد'] : ['idea', 'منتظر تولید']
  const main = run
    ? `<button type="button" class="btn primary lg" data-run="${esc(run.id)}">${I('clock', 17)}فرایند در حال اجرا (${fa(run.progress?.percent ?? 0)}٪)</button>`
    : n.status === 'ready'
      ? split(`<button type="button" class="btn primary lg" data-act="publish" data-code="${esc(n.code)}" data-series="${n.series}">${I('send', 17)}انتشار در اینستاگرام</button>`, 'publish')
      : split(`<button type="button" class="btn primary lg" data-act="produce" data-code="${esc(n.code)}" data-series="${n.series}">${I('play', 17)}شروع تولید</button>`, 'produce')
  const titleHtml = `${code(n.code)} ${esc(n.topic)}`
  const preview = n.video ? `<button type="button" class="btn lg" data-preview="${esc(n.video)}" data-title="${esc(titleHtml)}" ${n.thumb ? `data-poster="${esc(n.thumb)}"` : ''}>${I('eye', 17)}پیش‌نمایش</button>` : ''
  // hero foot: the next videos in the order that are still ideas (real order data, no dates)
  const ideas = (t.upcoming ?? []).filter(u => u.status === 'idea')
  const firstIdea = ideas[0] ? rowOfCode(ideas[0].code) : null
  const ideaRun = firstIdea ? liveRun(firstIdea.code) : null
  const foot = ideas.length
    ? `<div class="hero-foot">${I('alert', 17)}<span>${LANG === 'en' ? ideas.length === 1 ? `Video ${code(ideas[0].code)} after ${code(n.code)} is still an idea.` : `${ideas.map(u => `<b>${code(u.code)}</b>`).join(' and ')}, among the three videos after ${code(n.code)}, are still ideas.` : ideas.length === 1 ? `ویدیوی ${code(ideas[0].code)} بعد از ${code(n.code)} هنوز ایده است.` : `${ideas.map(u => `<b>${code(u.code)}</b>`).join(' و ')} از سه ویدیوی بعد از ${code(n.code)} هنوز ایده‌اند.`}${firstIdea ? (LANG === 'en' ? ` To keep the publish line moving, start producing ${code(firstIdea.code)}.` : ` برای اینکه خط انتشار نخوابد، تولید ${code(firstIdea.code)} را شروع کن.`) : ''}</span>
        ${firstIdea ? (ideaRun ? runMini(ideaRun) : split(`<button type="button" class="btn sm" data-act="produce" data-code="${esc(firstIdea.code)}" data-series="${firstIdea.series}">${I('play', 14)}تولید ${esc(firstIdea.code)}</button>`, 'produce')) : ''}</div>`
    : ''
  return `<article class="hero a-hero" aria-labelledby="hero-t">
    <div class="hero-cover">
      ${n.thumb ? `<img src="${media(n.thumb)}" alt="کاور ${esc(n.code)}" />` : `<div class="ph">${esc(n.code)}</div>`}
      ${n.status !== 'idea' ? cloudDot(n) : ''}
      ${n.video ? `<button type="button" class="play" aria-label="پیش‌نمایش ویدیو" data-preview="${esc(n.video)}" data-title="${esc(titleHtml)}" ${n.thumb ? `data-poster="${esc(n.thumb)}"` : ''}>${I('play', 18)}</button>` : ''}
    </div>
    <div class="hero-body">
      <div class="hero-eyebrow">
        <span class="now">بعدی در خط انتشار</span>
        <span class="t3" style="font-size:11.5px">جایگاه <span class="num">${fa(pos + 1)}</span> از <span class="num">${fa(t.orderTotal)}</span> · <span class="num">${fa(t.orderDone)}</span> منتشر شده</span>
        <span class="grow"></span>
        <span class="pill ${st[0]}"><span class="dot"></span>${st[1]}</span>
      </div>
      <div class="hero-title">${code(n.code)}<h1 id="hero-t">${esc(n.topic)}</h1></div>
      ${hookText ? `<p class="hook"><small>هوک${hookKind ? ` · ${esc(hookKind)}` : ''}</small>${esc(hookText)}</p>` : ''}
      <div class="facts">
        ${row?.family ? `<span>${I('clapperboard', 15)}${esc(row.family)}</span>` : ''}
        ${row?.producedIso ? `<span>${I('clock', 15)}${LANG === 'en' ? 'Produced' : 'تولید'} ${faDate(row.producedIso)}</span>` : ''}
        ${n.status !== 'idea' ? `<span>${I(n.cloud?.state === 'ok' ? 'cloud' : 'cloud-off', 15)}${n.cloud?.state === 'ok' ? 'روی سرور رسانه' : n.cloud?.state === 'checking' ? 'در حال بررسی سرور رسانه' : 'روی سرور رسانه نیست'}</span>` : ''}
      </div>
      ${n.teaser ? `<div class="teaser" title="${esc(n.teaser)}"><span class="lbl">تیزر پایان</span>${I('chevron-left', 14)}${tm ? code(tm[1]) : ''}<span class="txt">${esc(teaserTxt)}</span></div>` : ''}
      ${stepper(r)}
      <div class="hero-actions">
        ${main}
        ${preview}
        <button type="button" class="btn ghost lg details" data-detail="${esc(n.code)}" data-series="${n.series}">جزئیات</button>
      </div>
    </div>
    ${foot}
  </article>`
}

const ALERT_ICON = a => (a.id.startsWith('yt') ? 'youtube' : a.id.startsWith('ig') ? 'instagram' : a.id.startsWith('cloud') ? 'cloud-off' : a.id.startsWith('fal') ? 'wallet' : a.id === 'claude-auth' ? 'lock' : 'alert')
const TAB_NAME = { today: 'امروز', production: 'تولید', publish: 'انتشار', insights: 'تحلیل', sources: 'منابع' }

function inboxHtml(t) {
  const waiting = S.runs.filter(needsYou).sort((a, b) => String(b.lastTurnAt ?? b.startedAt).localeCompare(String(a.lastTurnAt ?? a.startedAt)))
  const alerts = t?.alerts ?? []
  const wItem = r => {
    const stage = r.progress?.stage
    const since = r.lastTurnAt ?? r.endedAt ?? r.startedAt
    return `<div class="li click" data-run="${esc(r.id)}" tabindex="0" role="button">
      <span class="ico accent">${I(stage === 'review' ? 'eye' : 'chat', 17)}</span>
      <div class="body"><div class="ttl">${r.code ? `${code(r.code)} · ` : ''}${esc(r.title)}</div>
        <div class="meta"><span>${esc(kindLabel(r.kind))}</span>·<span>${esc(ago(since))}</span>${stage === 'review' ? '<span class="pill warn xs">بازبینی ویدیو</span>' : r.capHit ? '<span class="pill warn xs">سقف هزینه</span>' : stage === 'question' ? '<span class="pill accent xs">سؤال</span>' : ''}</div></div>
      <button type="button" class="btn sm act" data-run="${esc(r.id)}">${r.capHit ? 'سقف و ادامه' : stage === 'review' ? 'بازبینی' : 'پاسخ و تأیید'}</button></div>`
  }
  const aItem = a => `<div class="li click" data-goto="${esc(a.target)}" tabindex="0" role="button" title="رفتن به ${esc(TAB_NAME[a.target] ?? a.target)}">
      <span class="ico ${a.level === 'danger' ? 'danger' : 'warn'}">${I(ALERT_ICON(a), 17)}</span>
      <div class="body"><div class="ttl">${esc(a.title)}</div><div class="meta">${esc(a.detail)}</div></div>
      <span class="act t3">${I('chevron-left', 15)}</span></div>`
  return `<div class="stack a-inbox">
    <section class="card tight" aria-labelledby="inbox-h">
      <div class="sec-h">${I('inbox', 18)}<h2 id="inbox-h" class="h-sm">منتظر تو</h2><span class="count num${waiting.length ? ' hot' : ''}">${waiting.length ? fa(waiting.length) : ''}</span></div>
      <div class="list">${waiting.length ? waiting.map(wItem).join('') : `<div class="li"><span class="ico">${I('check', 17)}</span><div class="body"><div class="ttl t2">فرایندی منتظر پاسخ تو نیست</div><div class="meta">وقتی فرایندی سؤال یا ویدیو برای بازبینی داشته باشد، اینجا می‌آید.</div></div></div>`}</div>
    </section>
    <section class="card tight" aria-labelledby="alert-h">
      <div class="sec-h">${I('alert', 18)}<h2 id="alert-h" class="h-sm">هشدارها</h2><span class="count num">${alerts.length ? fa(alerts.length) : ''}</span></div>
      <div class="list">${alerts.length ? alerts.map(aItem).join('') : `<div class="li"><span class="ico">${I('check', 17)}</span><div class="body"><div class="ttl t2">هشداری نیست</div></div></div>`}</div>
    </section>
  </div>`
}

function pendingRecHtml(d, t) {
  const pend = t?.pendingRecordings ?? []
  if (!pend.length) return `<section class="card a-rec"><div class="sec-h">${I('mic', 18)}<h2>ضبط‌نشده</h2></div><div class="empty">اسکریپت ضبط‌نشده‌ای نیست</div></section>`
  const byVideo = new Map()
  for (const p of pend) { if (!byVideo.has(p.video)) byVideo.set(p.video, []); byVideo.get(p.video).push(p) }
  const people = [...new Set(pend.map(p => p.person))]
  const words = s => String(s ?? '').trim().split(/\s+/).filter(Boolean).length
  const group = ([v, list]) => {
    const row = rowOfCode(v)
    return `<div class="rec-group">
      <header>${code(v)}<span class="t" title="${esc(row?.topic ?? '')}">${esc(row?.topic ?? '')}</span><span class="pill idea xs">${fa(list.length)} نفر</span></header>
      ${list.map(p => {
        const s = (d.recordings ?? []).find(x => x.path === p.path && x.person === p.person)
        const av = ['', 'b', 'c'][people.indexOf(p.person) % 3]
        return `<div class="rec"><span class="avatar ${av}" aria-hidden="true">${esc([...p.person][0] ?? '')}</span>
          <div class="who"><b>${esc(p.person)}</b><span>${esc(p.role ?? '')}${s ? ` · <span class="num">${fa(words(s.text))}</span> کلمه · حدود <span class="num">${fa(s.seconds)}</span> ثانیه` : ''}</span></div>
          ${s ? `<button type="button" class="btn sm copy" data-copysheet="${esc(s.id)}" aria-label="کپی اسکریپت ${esc(p.person)} برای ${esc(v)}">${I('copy', 14)}<span>کپی</span></button>` : `<button type="button" class="btn sm ghost" data-open="${esc(p.path)}">${I('folder', 14)}فایل</button>`}</div>`
      }).join('')}
    </div>`
  }
  return `<section class="card a-rec" aria-labelledby="rec-today-h">
    <div class="sec-h">${I('mic', 18)}<h2 id="rec-today-h">ضبط‌نشده</h2><span class="count num">${fa(pend.length)}</span><span class="sub">${fa(byVideo.size)} ویدیو</span><span class="grow"></span>
      <button type="button" class="btn ghost sm" data-goto="production" data-anchor="#rec-h">همهٔ اسکریپت‌ها</button></div>
    <div class="rec-groups">${[...byVideo.entries()].map(group).join('')}</div>
  </section>`
}

function recentHtml(d) {
  const posts = [...d.posts].sort((a, b) => String(b.publishedAt).localeCompare(String(a.publishedAt))).slice(0, 5)
  return `<section class="card tight a-recent" aria-labelledby="recent-h">
    <div class="sec-h">${I('trend', 18)}<h2 id="recent-h" class="h-sm">تازه منتشرشده</h2><span class="grow"></span><span class="t3" style="font-size:11.5px">ریچ · × میانه</span></div>
    <div class="list">${posts.length ? posts.map(p => {
      const r = rowOfCode(p.code)
      const title = r?.topic ?? (p.hookText && p.hookText !== '-' ? p.hookText : 'پست')
      const attrs = r ? `data-detail="${esc(r.code)}" data-series="${r.series}" tabindex="0" role="button"` : ''
      return `<div class="li${r ? ' click' : ''}" ${attrs}>
        ${r?.thumb ? `<img class="thumb" src="${media(r.thumb)}" alt="" loading="lazy" />` : `<span class="thumb ph">${esc(p.code ?? '')}</span>`}
        <div class="body"><div class="ttl">${p.code ? `${code(p.code)} ` : ''}${esc(title)}</div>
          <div class="meta"><span>${tsDate(p.publishedAt).toLocaleDateString(G, { day: 'numeric', month: 'short' })}</span>${p.type === 'CAROUSEL_ALBUM' ? '<span class="pill xs">کاروسل</span>' : ''}${p.collab === true ? '<span class="pill xs">کولب</span>' : ''}${postFlag(p)}</div></div>
        <div class="act" style="text-align:end"><div class="num" style="font-weight:600">${compact(p.reach)}</div><span class="ratio ${ratioCls(p)}" title="${p.baseline ? `میانهٔ گروه: ${fa(p.baseline)} · ${esc(p.baselineGroup ?? '')}` : 'هم‌گروه کافی نیست'}">${ratioTxt(p.ratio)}</span></div></div>`
    }).join('') : '<div class="empty">هنوز پستی ثبت نشده</div>'}</div>
  </section>`
}

function renderToday() {
  const el = $('#today')
  if (!el || !S.data) return
  const d = S.data, t = S.today ?? {}
  // keep a playing preview video untouched? previews live in the drawer, so a full re-render is safe
  el.innerHTML = heroHtml(d, t) + inboxHtml(t) + kpiTiles(d) + pendingRecHtml(d, t) + recentHtml(d)
}
