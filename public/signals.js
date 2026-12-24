'use strict'
/* «سیگنال‌های بیرونی» — frontend for /api/signals/* (docs/treg-jev/CONTRACTS.md).
 * Rendered at the top of the insights tab: app.js puts <div id="signals-root"> there and calls Signals.mount().
 * Globals from app.js used at call time: esc, fa, compact, pct, I, toast, G, tsDate.
 * Mock for development: open the dashboard with ?mock=signals (also signals-empty, signals-error). See the block marked MOCK. */
;(function () {
  const q = (s, el = document) => el.querySelector(s)
  const qa = (s, el = document) => [...el.querySelectorAll(s)]

  const KIND = { comments: 'صدای مخاطب', peers: 'همتایان', trends: 'رادار موضوع', all: 'همه' }
  const CM_KIND = { reaction: 'واکنش', slogan: 'شعار', praise: 'تشویق', opinion: 'نظر', grievance: 'گلایهٔ معیشتی', question: 'پرسش', topic_request: 'درخواست موضوع', feedback: 'بازخورد ویدیو', hostile: 'خصمانه', other: 'سایر' }
  const CM_COLOR = { reaction: 'var(--text-2)', slogan: 'var(--yt)', praise: 'var(--ok)', opinion: 'var(--accent-hi)', grievance: 'var(--warn)', question: 'var(--accent)', topic_request: 'var(--warn)', feedback: 'var(--ig)', hostile: 'var(--danger)', other: 'var(--text-3)' }
  const SRC = {
    google_trends: ['گوگل ترندز', 'search'], x: ['X', 'chat'], telegram: ['تلگرام', 'send'], news: ['خبر', 'file'], yt_shorts: ['شورتز یوتیوب', 'youtube'],
  }
  const REL_MIN = 0.6
  const ECON_MIN = 0.7

  const SG = {
    status: null, config: null,
    cards: { comments: { s: 'loading' }, peers: { s: 'loading' }, trends: { s: 'loading' } }, // s: loading | ok | empty | error
    ui: { openPosts: new Set(), openPeers: new Set(), src: 'all', onlyRel: false, menu: false, more: { trends: 60 } },
    poll: null, watching: null, loaded: false,
  }

  // ——— helpers ———
  const usd = n => (n === null || n === undefined || Number.isNaN(Number(n)) ? '—' : `<bdi dir="ltr">$${Number(n) < 1 ? Number(n).toFixed(3) : Number(n).toFixed(2)}</bdi>`)
  const arr = v => (Array.isArray(v) ? v : [])
  const safeUrl = u => (/^https?:\/\//i.test(String(u ?? '')) ? esc(u) : '')
  const dayOf = iso => { const d = new Date(iso); return iso && !Number.isNaN(+d) ? d.toLocaleDateString(G, { day: 'numeric', month: 'short' }) : '' }
  const stampOf = iso => { const d = new Date(iso); return iso && !Number.isNaN(+d) ? `${dayOf(iso)} · ${d.toLocaleTimeString(LOC, { hour: '2-digit', minute: '2-digit', hour12: false })}` : 'هرگز' }
  const firstLine = s => String(s ?? '').split('\n').find(l => l.trim())?.trim() ?? ''
  const num = v => (typeof v === 'number' && Number.isFinite(v) ? v : null)
  const postUrl = (posts, sc) => posts.find(p => p.shortcode === sc)?.permalink || (sc ? `https://www.instagram.com/p/${sc}/` : '')

  async function api(path, opts = {}) {
    if (MOCK) return mockApi(opts.method ?? 'GET', path, opts.body ? JSON.parse(opts.body) : null)
    try {
      const res = await fetch(path, { cache: 'no-store', ...opts, headers: opts.body ? { 'content-type': 'application/json' } : undefined })
      let data = null
      try { data = await res.json() } catch {}
      return { ok: res.ok, status: res.status, data }
    } catch (err) {
      return { ok: false, status: 0, data: { error: String(err.message ?? err) } }
    }
  }
  const errMsg = r => r?.data?.error ?? r?.data?.message ?? (r?.status ? `خطای ${r.status}` : 'اتصال برقرار نشد')

  // ——— data ———
  async function loadStatus() {
    const r = await api('/api/signals/status')
    SG.status = r.ok && r.data ? r.data : SG.status
    SG.statusErr = r.ok ? null : errMsg(r)
    return r
  }
  async function loadCard(name) {
    SG.cards[name] = { s: 'loading' }
    renderCard(name)
    const r = await api(`/api/signals/${name}`)
    let d = r.data
    if (r.ok && d) {
      const empty = name === 'comments' ? !arr(d.posts).length : name === 'peers' ? !arr(d.peers).length : !arr(d.items).length
      SG.cards[name] = { s: empty ? 'empty' : 'ok', d }
    } else SG.cards[name] = r.status === 404 ? { s: 'empty' } : { s: 'error', msg: errMsg(r) }
    renderCard(name)
  }
  const loadCards = () => Promise.all(['comments', 'peers', 'trends'].map(loadCard))
  async function loadConfig() {
    const r = await api('/api/signals/config')
    if (r.ok && r.data) SG.config = r.data
    return r
  }
  async function loadAll() {
    SG.loaded = true
    await Promise.all([loadStatus().then(() => { renderHead(); watch() }), loadConfig(), loadCards()])
    renderCards()
  }

  // ——— refresh flow ———
  async function startRefresh(kind) {
    SG.ui.menu = false; renderHead()
    if (SG.status?.refreshing) return toast('تازه‌سازی در حال اجراست', 'صبر کن تمام شود، بعد دوباره بزن.', 'err')
    const r = await api(`/api/signals/estimate?kind=${encodeURIComponent(kind)}`)
    if (!r.ok || !r.data) return toast('برآورد هزینه نیامد', errMsg(r), 'err')
    const ok = await confirmDialog({
      title: `تازه‌سازی «${KIND[kind]}»`,
      body: `<dl class="kv"><dt>تعداد فراخوان</dt><dd class="num">${fa(r.data.calls)}</dd><dt>هزینهٔ برآوردی</dt><dd class="num">${usd(r.data.usd_est)}</dd></dl>
        <p class="t3 sg-note">این مبلغ از اعتبار treg و JEV کسر می‌شود. سقف روزانه را خود سرور نگه می‌دارد و اگر برسد، کار متوقف می‌شود.</p>`,
      ok: 'تأیید و اجرا',
    })
    if (!ok) return
    const t0 = Date.now()
    const res = await api('/api/signals/refresh', { method: 'POST', body: JSON.stringify({ kind }) })
    if (res.status === 409) { toast('تازه‌سازی در حال اجراست', 'یک تازه‌سازی دیگر هنوز تمام نشده؛ پیشرفتش را اینجا می‌بینی.', 'err'); await loadStatus(); renderHead(); return watch() }
    if (!res.ok) return toast('تازه‌سازی شروع نشد', errMsg(res), 'err')
    SG.started = { kind, t0 }
    SG.status = { ...(SG.status ?? {}), refreshing: { kind, done: 0, total: r.data.calls ?? 0, cost_usd: 0 } }
    renderHead(); watch()
  }

  function watch() {
    if (SG.poll || !SG.status?.refreshing) return
    SG.watching = SG.status.refreshing.kind
    SG.poll = setInterval(async () => {
      const before = SG.status?.refreshing
      await loadStatus()
      renderHead()
      if (SG.status?.refreshing) return
      clearInterval(SG.poll); SG.poll = null
      const err = SG.status?.last_error
      const failed = err && (!SG.started || Date.parse(err.at) >= SG.started.t0 - 2000)
      if (failed) toast('تازه‌سازی با خطا تمام شد', `${KIND[err.kind] ?? err.kind}: ${err.message}`, 'err')
      else toast('تازه‌سازی تمام شد', `${KIND[SG.watching] ?? ''}${before ? ` · هزینه ${(+before.cost_usd || 0).toFixed(3)}$` : ''}`, 'ok')
      SG.started = null
      loadCards()
    }, 2000)
  }

  // ——— header ———
  function renderHead() {
    const el = q('#sg-head'); if (!el) return
    const st = SG.status, rf = st?.refreshing, sp = st?.spend ?? {}
    const seg = (name, o) => `<span class="sg-sp"><b>${name}</b> امروز ${usd(o?.today)} · ماه ${usd(o?.month)}</span>`
    const upd = ['comments', 'peers', 'trends'].map(k => `<span>${KIND[k]}: <b class="num">${st ? stampOf(st.updated?.[k]) : '—'}</b></span>`).join('')
    const busy = !!rf
    el.innerHTML = `
      <div class="sg-top">
        <h2 id="sg-h">${I('compass', 18, 'acc')}سیگنال‌های بیرونی</h2>
        <span class="grow"></span>
        <button type="button" class="btn" data-sg="settings">${I('settings', 15)}تنظیمات سیگنال</button>
        <span class="anchor">
          <button type="button" class="btn primary" data-sg="menu" aria-haspopup="menu" aria-expanded="${SG.ui.menu}" ${busy ? 'disabled' : ''}>${busy ? '<span class="spin"></span>' : I('refresh', 15)}تازه‌سازی${I('chevron-down', 13)}</button>
          <div class="sg-menu" role="menu" ${SG.ui.menu ? '' : 'hidden'}>${['comments', 'peers', 'trends', 'all'].map(k => `<button type="button" role="menuitem" data-sg-refresh="${k}">${KIND[k]}</button>`).join('')}</div>
        </span>
      </div>
      <div class="sg-meta">
        <span class="sg-spend" title="هزینهٔ فراخوان‌ها از دفتر محلی">${I('wallet', 14)}${st ? `${seg('treg', sp.treg)}<i></i>${seg('JEV', sp.jev)}` : '<span class="t3">مصرف نامعلوم</span>'}</span>
        <span class="sg-upd">${upd}</span>
      </div>
      ${rf ? `<div class="sg-prog" role="status"><div class="row"><span class="spin"></span><b>${KIND[rf.kind] ?? rf.kind}</b><span class="num">${fa(rf.done)} از ${fa(rf.total)}</span><span class="grow"></span><span class="t3">تا الان ${usd(rf.cost_usd)}</span></div><div class="pbar"><i style="width:${rf.total ? Math.min(100, (rf.done / rf.total) * 100) : 4}%"></i></div></div>` : ''}
      ${st?.last_error ? `<div class="sg-err" role="alert">${I('alert', 14)}<span>آخرین خطا${st.last_error.kind ? ` (${esc(KIND[st.last_error.kind] ?? st.last_error.kind)})` : ''}: ${esc(st.last_error.message)} <span class="t3">· ${esc(stampOf(st.last_error.at))}</span></span></div>` : ''}
      ${SG.statusErr && !st ? `<div class="sg-err" role="alert">${I('alert', 14)}<span>وضعیت سیگنال‌ها نیامد: ${esc(SG.statusErr)}</span><button type="button" class="btn sm ghost" data-sg-retry="status">تلاش دوباره</button></div>` : ''}`
  }

  // ——— card shells ———
  const cardShell = (id, icon, title, sub, inner) => `<div class="sec-h">${I(icon, 18)}<h2 class="h-sm">${title}</h2>${sub ? `<span class="sub">${sub}</span>` : ''}</div>${inner}`
  const loading = '<div class="empty"><span class="spin"></span> در حال خواندن…</div>'
  const failed = (name, c) => `<div class="empty sg-fail">${I('alert', 15)} خواندن این بخش نشد${c.msg ? `: ${esc(c.msg)}` : ''}<br /><button type="button" class="btn sm" data-sg-retry="${name}">تلاش دوباره</button></div>`
  const cfg = () => SG.status?.configured ?? SG.config ?? {}
  const nCfg = k => arr(cfg()[k]).length

  // صدای مخاطب
  function commentsInner() {
    const c = SG.cards.comments
    if (c.s === 'loading') return loading
    if (c.s === 'error') return failed('comments', c)
    if (c.s === 'empty') return `<div class="empty">هنوز کامنتی خوانده نشده.<br />از «تنظیمات سیگنال» تعداد پست‌های اخیر را تعیین کن (پیش‌فرض ۱۰) و «تازه‌سازی ← صدای مخاطب» را بزن؛ کامنت‌های ریلزهای خودمان با برچسب پرسش، درخواست موضوع و انتقاد اینجا می‌آید.</div>`
    const d = c.d, posts = arr(d.posts), by = d.summary?.by_kind ?? {}
    const total = num(d.summary?.total) ?? posts.reduce((n, p) => n + arr(p.comments).length, 0)
    const tops = arr(d.summary?.topic_requests)
    const kinds = Object.keys(by).filter(k => by[k] > 0).sort((a, b) => by[b] - by[a])
    const maxv = Math.max(1, ...kinds.map(k => by[k]))
    const voices = arr(d.summary?.voices)
    const bars = kinds.map(k => {
      const n = by[k] ?? 0
      return `<div class="sg-bar"><span class="bl">${CM_KIND[k] ?? esc(k)}</span><span class="tr"><i style="width:${(n / maxv) * 100}%;background:${CM_COLOR[k]}"></i></span><span class="v num">${fa(n)}</span></div>`
    }).join('')
    const reqs = tops.length
      ? `<ul class="sg-list">${tops.map(t => { const u = safeUrl(postUrl(posts, t.shortcode)); return `<li><span dir="auto">${esc(t.text)}</span>${u ? `<a class="btn icon sm ghost" href="${u}" target="_blank" rel="noopener" aria-label="باز کردن پست" title="باز کردن پست">${I('external', 14)}</a>` : ''}</li>` }).join('')}</ul>`
      : '<div class="t3 sg-none">درخواست موضوعی بین کامنت‌ها پیدا نشد.</div>'
    const voiceList = voices.length
      ? `<ul class="sg-list voices">${voices.slice(0, 20).map(v => { const u = safeUrl(postUrl(posts, v.shortcode)); return `<li><span class="pill xs" style="color:${CM_COLOR[v.kind] ?? 'var(--text-3)'}">${CM_KIND[v.kind] ?? esc(v.kind ?? '')}</span><span class="tx" dir="auto">${esc(v.text)}</span>${u ? `<a class="btn icon sm ghost" href="${u}" target="_blank" rel="noopener" aria-label="باز کردن پست">${I('external', 14)}</a>` : ''}</li>` }).join('')}</ul>`
      : '<div class="t3 sg-none">هنوز نظر، گلایه، پرسش یا بازخوردی برای ایدهٔ موضوع نیست.</div>'
    const rows = posts.map(p => {
      const key = p.shortcode || p.code, open = SG.ui.openPosts.has(key), cs = arr(p.comments)
      const mini = Object.keys(CM_KIND).map(k => [k, cs.filter(x => x.labels?.kind === k).length]).filter(x => x[1]).sort((a, b) => b[1] - a[1]).slice(0, 4).map(([k, n]) => `<span class="pill xs" style="color:${CM_COLOR[k]}">${CM_KIND[k]} ${fa(n)}</span>`).join('')
      const u = safeUrl(p.permalink)
      return `<div class="sg-post ${open ? 'open' : ''}">
        <div class="hd"><button type="button" data-sg-post="${esc(key)}" aria-expanded="${open}"><span class="chev">${I('chevron-down', 14)}</span>${p.code ? `<bdi class="code" dir="ltr">${esc(p.code)}</bdi>` : `<bdi class="code t3" dir="ltr">${esc(p.shortcode ?? '')}</bdi>`}<span class="t3">${dayOf(p.published_at)}</span><span class="t3">${compact(num(p.views))} ویو</span><span class="t3">${fa(cs.length)} کامنت</span><span class="mini">${mini}</span></button>${u ? `<a class="btn icon sm ghost" href="${u}" target="_blank" rel="noopener" aria-label="باز کردن پست">${I('external', 14)}</a>` : ''}</div>
        ${open ? `<div class="cms">${cs.length ? cs.slice(0, 80).map(cm => {
          const L = cm.labels, k = L?.kind
          return `<div class="cm"><div class="b">${k ? `<span class="pill xs" style="color:${CM_COLOR[k] ?? 'var(--text-3)'}">${CM_KIND[k] ?? esc(k)}</span>` : '<span class="pill xs idea">بدون برچسب</span>'}${num(L?.economic) >= ECON_MIN ? '<span class="pill xs accent">اقتصادی</span>' : ''}</div><div class="tx" dir="auto">${esc(cm.text)}</div>${cm.likes ? `<span class="lk t3 num">${fa(cm.likes)} لایک</span>` : ''}</div>`
        }).join('') + (cs.length > 80 ? `<div class="t3 sg-none">${fa(cs.length - 80)} کامنت دیگر نمایش داده نشد.</div>` : '') : '<div class="t3 sg-none">این پست کامنتی ندارد.</div>'}</div>` : ''}
      </div>`
    }).join('')
    return `<div class="sg-cm">
      <div class="sg-voices"><h3 class="big">${I('bulb', 15, 'acc')}صداهای قابل‌استفاده <span class="t3">برای ایدهٔ موضوع</span></h3>${voiceList}<h3>درخواست موضوع</h3>${reqs}</div>
      <div><h3>خلاصه · ${fa(total)} کامنت <span class="t3">(شمارش تقریبی است)</span></h3><div class="sg-bars">${bars}</div><h3>کامنت‌ها به تفکیک پست</h3><div class="sg-posts">${rows}</div></div></div>`
  }

  // همتایان
  function peersInner() {
    const c = SG.cards.peers
    if (c.s === 'loading') return loading
    if (c.s === 'error') return failed('peers', c)
    if (c.s === 'empty') return nCfg('peers')
      ? '<div class="empty">هنوز داده‌ای از همتایان خوانده نشده. «تازه‌سازی ← همتایان» را بزن.</div>'
      : '<div class="empty">همتایی ثبت نشده. در «تنظیمات سیگنال» نام کاربری اینستاگرام حساب‌های همتا یا کولب را اضافه کن تا میانهٔ بازدیدشان با ما مقایسه شود.</div>'
    const d = c.d, own = num(d.own?.median_views_30d), space = num(d.space?.median_views_30d)
    const peers = arr(d.peers).slice().sort((a, b) => (num(b.median_views_30d) ?? -1) - (num(a.median_views_30d) ?? -1))
    const mx = Math.max(1, own ?? 0, space ?? 0, ...peers.map(p => num(p.median_views_30d) ?? 0))
    let verdict = '<span class="t3">برای مقایسه داده کافی نیست.</span>'
    if (own !== null && space) {
      const r = own / space
      verdict = r < 0.8 ? '<b class="vd lo">فضا بالاتر از ماست</b>' : r > 1.2 ? '<b class="vd hi">بالاتر از فضا</b>' : '<b class="vd">هم‌سطح فضا</b>'
      verdict += ` <span class="t3 num">${(r).toLocaleString(LOC, { maximumFractionDigits: 2, minimumFractionDigits: 2 })}× میانهٔ فضا</span>`
    }
    const basis = d.peers && arr(d.peers).some(p => p.basis === 'last_n_reels') ? 'میانهٔ ۱۲ ریل اخیر' : 'میانهٔ بازدید ۳۰ روزه'
    const bar = (label, v, cls = '') => `<div class="sg-bar ${cls}"><span class="bl">${label}</span><span class="tr"><i style="width:${v === null ? 0 : (v / mx) * 100}%"></i></span><span class="v num">${compact(v)}</span></div>`
    const list = peers.map(p => {
      const open = SG.ui.openPeers.has(p.username), reels = arr(p.reels)
      return `<div class="sg-post ${open ? 'open' : ''}">
        ${bar(`<button type="button" class="lnk" data-sg-peer="${esc(p.username)}" aria-expanded="${open}" title="ریلزهای اخیر"><span class="chev">${I('chevron-down', 13)}</span><bdi dir="ltr">@${esc(p.username)}</bdi></button>`, num(p.median_views_30d), 'peer')}
        ${open ? `<div class="cms">${p.followers ? `<div class="t3 sg-none">${compact(p.followers)} فالوور · به‌روز ${dayOf(p.fetched_at)}</div>` : ''}${reels.length ? reels.map(r => `<div class="cm reel"><div class="tx" dir="auto">${esc(firstLine(r.caption)) || `<bdi class="code t3" dir="ltr">${esc(r.shortcode ?? '')}</bdi>`}</div><span class="t3 num">${compact(num(r.views))} ویو</span>${safeUrl(r.url) ? `<a class="btn icon sm ghost" href="${safeUrl(r.url)}" target="_blank" rel="noopener" aria-label="باز کردن ریل">${I('external', 14)}</a>` : ''}</div>`).join('') : '<div class="t3 sg-none">ریلزی در این بازه نیست.</div>'}</div>` : ''}
      </div>`
    }).join('')
    return `<div class="sg-verdict">${verdict}</div>
      <div class="sg-bars">${bar(d.own?.basis === 'last_12_reels' ? 'ما · ۱۲ ریل اخیر' : 'ما · ۳۰ روز', own, 'own')}${bar('میانهٔ فضا', space, 'space')}</div>
      <h3>همتایان (${basis})</h3><div class="sg-posts">${list}</div>`
  }

  // رادار موضوع
  function trendsInner() {
    const c = SG.cards.trends
    if (c.s === 'loading') return loading
    if (c.s === 'error') return failed('trends', c)
    if (c.s === 'empty') return (nCfg('keywords') || nCfg('telegram_channels'))
      ? '<div class="empty">رادار هنوز تازه نشده. «تازه‌سازی ← رادار موضوع» را بزن.</div>'
      : '<div class="empty">کلمهٔ کلیدی یا کانال تلگرامی ثبت نشده. در «تنظیمات سیگنال» کلمه‌های مرتبط با پروژه و کشورهای هدف و کانال‌ها را اضافه کن تا ترندها و خبرها اینجا بیاید.</div>'
    const all = arr(c.d.items), ui = SG.ui
    const counts = {}; all.forEach(i => { counts[i.source] = (counts[i.source] ?? 0) + 1 })
    const items = all.filter(i => (ui.src === 'all' || i.source === ui.src) && (!ui.onlyRel || (num(i.relevance) ?? -1) >= REL_MIN))
    const shown = items.slice(0, ui.more.trends)
    const chips = [['all', 'همه', all.length], ...Object.keys(counts).map(s => [s, SRC[s]?.[0] ?? s, counts[s]])]
    const list = shown.map(i => {
      const [lbl, ic] = SRC[i.source] ?? [i.source, 'link'], u = safeUrl(i.url), r = num(i.relevance)
      const sp = arr(i.spark).filter(x => typeof x === 'number')
      return `<li class="sg-tr"><span class="sgsrc" title="${esc(lbl)}">${I(ic, 14)}<span>${esc(lbl)}</span></span>
        <div class="bd"><div class="tt" dir="auto">${u ? `<a href="${u}" target="_blank" rel="noopener">${esc(i.title)}</a>` : esc(i.title)}</div>
        <div class="mt t3">${i.ts ? `<span>${dayOf(i.ts)}</span>` : ''}${num(i.metric) !== null ? `<span class="num">${compact(i.metric)} ${esc(i.metric_label ?? '')}</span>` : ''}${i.keyword ? `<bdi class="pill xs" dir="auto">${esc(i.keyword)}</bdi>` : ''}${sp.length > 1 ? spark(sp) : ''}</div></div>
        ${r !== null ? `<span class="rel" title="ارتباط با موضوع کانال: ${pct(r, 0)}"><span class="mt2"><i style="width:${r * 100}%"></i></span><span class="num">${fa(Math.round(r * 100))}</span></span>` : ''}</li>`
    }).join('')
    return `<div class="sg-tools"><div class="chips" role="group" aria-label="منبع">${chips.map(([v, l, n]) => `<button type="button" data-sg-src="${esc(v)}" aria-pressed="${ui.src === v}">${esc(l)}<span class="n">${fa(n)}</span></button>`).join('')}</div>
      <button type="button" class="btn sm ${ui.onlyRel ? 'primary' : ''}" data-sg="rel" aria-pressed="${ui.onlyRel}">${I('filter', 14)}فقط مرتبط</button></div>
      ${list ? `<ul class="sg-trs">${list}</ul>` : '<div class="empty">با این فیلتر موردی نیست.</div>'}
      ${items.length > shown.length ? `<button type="button" class="btn sm" data-sg="more">${fa(items.length - shown.length)} مورد دیگر</button>` : ''}`
  }

  function spark(v) {
    const lo = Math.min(...v), hi = Math.max(...v), W = 64, H = 16, sp = hi - lo || 1
    const pts = v.map((x, i) => `${((i / (v.length - 1)) * W).toFixed(1)},${(H - 2 - ((x - lo) / sp) * (H - 4)).toFixed(1)}`).join(' ')
    return `<svg class="spark" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" direction="ltr" role="img" aria-label="علاقهٔ جست‌وجو در یک سال"><polyline points="${pts}" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round" vector-effect="non-scaling-stroke"/></svg>`
  }
  const CARDS = {
    comments: () => cardShell('c', 'headphones', 'صدای مخاطب', SG.cards.comments.d?.fetched_at ? `به‌روز ${dayOf(SG.cards.comments.d.fetched_at)}` : '', commentsInner()),
    peers: () => cardShell('p', 'users', 'همتایان', SG.cards.peers.d?.fetched_at ? `به‌روز ${dayOf(SG.cards.peers.d.fetched_at)}` : '', peersInner()),
    trends: () => cardShell('t', 'trend', 'رادار موضوع', SG.cards.trends.d?.fetched_at ? `به‌روز ${dayOf(SG.cards.trends.d.fetched_at)}` : '', trendsInner()),
  }
  function renderCard(name) { const el = q(`#sg-c-${name}`); if (el) el.innerHTML = CARDS[name]() }
  const renderCards = () => Object.keys(CARDS).forEach(renderCard)

  function mount() {
    const root = q('#signals-root'); if (!root) return
    root.innerHTML = `<section class="sg" aria-labelledby="sg-h">
      <div class="card sg-headcard" id="sg-head"></div>
      <div class="sg-grid"><section class="card sg-wide" id="sg-c-comments"></section><section class="card" id="sg-c-peers"></section><section class="card" id="sg-c-trends"></section></div></section>`
    renderHead(); renderCards()
    if (!SG.loaded) loadAll()
  }

  // ——— dialogs ———
  function dlg(html, cls = '') {
    const d = document.createElement('dialog')
    d.className = `sg-dlg ${cls}`; d.innerHTML = html
    d.addEventListener('click', e => { if (e.target === d) d.close() })
    d.addEventListener('close', () => d.remove())
    document.body.append(d); d.showModal()
    return d
  }
  function confirmDialog({ title, body, ok }) {
    return new Promise(resolve => {
      const d = dlg(`<form method="dialog"><header><h3>${I('wallet', 17)}${esc(title)}</h3></header><div class="bd">${body}</div><footer><button type="submit" class="btn primary" value="ok" autofocus>${esc(ok)}</button><button type="submit" class="btn" value="no">انصراف</button></footer></form>`)
      d.addEventListener('close', () => resolve(d.returnValue === 'ok'))
    })
  }

  // settings
  const FIELDS = [
    ['peers', 'همتایان', 'نام کاربری اینستاگرام', 'ltr', 'مثل name یا لینک پروفایل؛ بدون @'],
    ['keywords', 'کلمه‌های کلیدی', 'عبارت', 'auto', 'عبارت‌هایی که رادار موضوع دنبال می‌کند'],
    ['countries', 'کشورها', 'کد دو حرفی', 'ltr', 'کد ISO دو حرفی، مثل DE'],
    ['telegram_channels', 'کانال‌های تلگرام', 'نام کانال', 'ltr', 'نام کانال عمومی؛ بدون @'],
  ]
  const NORM = {
    peers: s => s.replace(/^https?:\/\/(www\.)?instagram\.com\//i, '').replace(/^@/, '').replace(/[/?#].*$/, '').toLowerCase(),
    keywords: s => s.replace(/\s+/g, ' ').trim(),
    countries: s => s.toUpperCase(),
    telegram_channels: s => s.replace(/^https?:\/\/(t\.me|telegram\.me)\/(s\/)?/i, '').replace(/^@/, '').replace(/[/?#].*$/, ''),
  }
  const VALID = { peers: /^[a-z0-9._]{1,30}$/, keywords: /^.{2,80}$/u, countries: /^[A-Z]{2}$/, telegram_channels: /^[A-Za-z0-9_]{3,64}$/ }
  const SPLIT = { keywords: /[,،\n]+/, default: /[\s,،]+/ }

  async function openSettings() {
    const r = await loadConfig()
    const c = SG.config ?? {}
    const draft = { peers: [...arr(c.peers)], keywords: [...arr(c.keywords)], countries: [...arr(c.countries)], telegram_channels: [...arr(c.telegram_channels)], comments_posts: num(c.comments_posts) ?? 10 }
    const chipsHtml = f => draft[f].map((v, i) => `<span class="chip"><bdi dir="auto">${esc(v)}</bdi><button type="button" data-rm="${f}:${i}" aria-label="حذف ${esc(v)}">${I('x', 12)}</button></span>`).join('')
    const d = dlg(`<form method="dialog" novalidate><header><h3>${I('settings', 17)}تنظیمات سیگنال</h3><button type="button" class="btn icon sm ghost" data-close aria-label="بستن">${I('x', 15)}</button></header>
      <div class="bd">${r.ok ? '' : `<div class="sg-err" role="alert">${I('alert', 14)}<span>تنظیمات فعلی خوانده نشد (${esc(errMsg(r))}). با ذخیره کردن، مقدارهای پایین جایگزین می‌شود.</span></div>`}
        <p class="t3 sg-note">هیچ مقداری از پیش پر نشده؛ فقط چیزی که خودت اضافه کنی ذخیره می‌شود. با Enter یا ویرگول اضافه می‌شود.</p>
        ${FIELDS.map(([f, label, ph, dir, hint]) => `<div class="sg-field" data-f="${f}"><label for="sgf-${f}">${label}</label><div class="sg-chipin"><span class="chs">${chipsHtml(f)}</span><input id="sgf-${f}" dir="${dir}" placeholder="${ph}" autocomplete="off" /></div><div class="sghint t3">${hint}</div></div>`).join('')}
        <div class="sg-field"><label for="sgf-posts">تعداد پست‌های اخیر برای کامنت</label><input class="sg-num" id="sgf-posts" type="number" min="1" max="50" value="${draft.comments_posts}" dir="ltr" /></div>
      </div>
      <footer><button type="button" class="btn primary" data-save>ذخیره</button><button type="button" class="btn" data-close>انصراف</button></footer></form>`, 'wide')
    const hint = (f, msg) => { const h = q(`[data-f="${f}"] .sghint`, d); h.textContent = msg || FIELDS.find(x => x[0] === f)[4]; h.classList.toggle('bad', !!msg) }
    const redraw = f => { q(`[data-f="${f}"] .chs`, d).innerHTML = chipsHtml(f) }
    const add = (f, raw) => {
      const bad = []
      for (const part of String(raw).split(SPLIT[f] ?? SPLIT.default)) {
        const v = NORM[f](part.trim()); if (!v) continue
        if (!VALID[f].test(v)) { bad.push(part.trim()); continue }
        if (!draft[f].some(x => x.toLowerCase() === v.toLowerCase())) draft[f].push(v)
      }
      redraw(f); hint(f, bad.length ? `نامعتبر: ${bad.join('، ')}` : '')
    }
    d.addEventListener('keydown', e => {
      const inp = e.target.closest?.('.sg-chipin input'); if (!inp) return
      const f = inp.closest('[data-f]').dataset.f
      if (e.key === 'Enter' || e.key === ',' || e.key === '،') { e.preventDefault(); if (inp.value.trim()) { add(f, inp.value); inp.value = '' } }
      else if (e.key === 'Backspace' && !inp.value && draft[f].length) { draft[f].pop(); redraw(f) }
    })
    d.addEventListener('focusout', e => { const inp = e.target.closest?.('.sg-chipin input'); if (inp?.value.trim()) { add(inp.closest('[data-f]').dataset.f, inp.value); inp.value = '' } })
    d.addEventListener('click', async e => {
      const rm = e.target.closest('[data-rm]')
      if (rm) { const [f, i] = rm.dataset.rm.split(':'); draft[f].splice(+i, 1); return redraw(f) }
      if (e.target.closest('[data-close]')) return d.close()
      const save = e.target.closest('[data-save]'); if (!save) return
      FIELDS.forEach(([f]) => { const inp = q(`#sgf-${f}`, d); if (inp.value.trim()) { add(f, inp.value); inp.value = '' } })
      const n = Math.round(Number(q('#sgf-posts', d).value))
      if (!(n >= 1 && n <= 50)) return toast('تعداد پست نامعتبر است', 'عددی بین ۱ تا ۵۰ بنویس.', 'err')
      save.disabled = true
      const res = await api('/api/signals/config', { method: 'PUT', body: JSON.stringify({ ...draft, comments_posts: n }) })
      save.disabled = false
      if (!res.ok) return toast('تنظیمات ذخیره نشد', errMsg(res), 'err')
      SG.config = res.data ?? { ...draft, comments_posts: n }
      if (SG.status) SG.status.configured = { peers: SG.config.peers, keywords: SG.config.keywords, telegram_channels: SG.config.telegram_channels, countries: SG.config.countries }
      d.close(); toast('تنظیمات سیگنال ذخیره شد', '', 'ok'); renderCards()
    })
  }

  // ——— events ———
  document.addEventListener('click', e => {
    const t = e.target
    if (!t.closest?.('#signals-root')) return
    const g = a => t.closest(`[${a}]`)
    let b
    if ((b = g('data-sg-refresh'))) return startRefresh(b.dataset.sgRefresh)
    if ((b = g('data-sg-post'))) { const k = b.dataset.sgPost; SG.ui.openPosts.has(k) ? SG.ui.openPosts.delete(k) : SG.ui.openPosts.add(k); return renderCard('comments') }
    if ((b = g('data-sg-peer'))) { const k = b.dataset.sgPeer; SG.ui.openPeers.has(k) ? SG.ui.openPeers.delete(k) : SG.ui.openPeers.add(k); return renderCard('peers') }
    if ((b = g('data-sg-src'))) { SG.ui.src = b.dataset.sgSrc; return renderCard('trends') }
    if ((b = g('data-sg-retry'))) { return b.dataset.sgRetry === 'status' ? loadStatus().then(renderHead) : loadCard(b.dataset.sgRetry) }
    if ((b = g('data-sg'))) {
      const a = b.dataset.sg
      if (a === 'menu') { SG.ui.menu = !SG.ui.menu; return renderHead() }
      if (a === 'settings') return openSettings()
      if (a === 'rel') { SG.ui.onlyRel = !SG.ui.onlyRel; return renderCard('trends') }
      if (a === 'more') { SG.ui.more.trends += 60; return renderCard('trends') }
    }
  })
  document.addEventListener('click', e => { if (SG.ui.menu && !e.target.closest?.('#sg-head .anchor')) { SG.ui.menu = false; renderHead() } }, true)
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && SG.ui.menu) { SG.ui.menu = false; renderHead(); q('#sg-head [data-sg="menu"]')?.focus() } })

  // ——— MOCK (dev only): active with ?mock=signals | signals-empty | signals-error. Delete this block and the `MOCK` lines to remove. ———
  const MODE = new URLSearchParams(location.search).get('mock') ?? ''
  const MOCK = MODE.startsWith('signals') ? MODE : ''
  const M = { cfg: MODE === 'signals' ? { peers: ['peer_alpha', 'peer_beta', 'peer_gamma'], keywords: ['اقتصاد', 'تورم'], countries: ['DE'], telegram_channels: ['demo_channel'], comments_posts: 10 } : { peers: [], keywords: [], countries: [], telegram_channels: [], comments_posts: 10 }, rf: null, upd: { comments: '2026-11-11T14:30:00Z', peers: '2026-11-10T09:00:00Z', trends: null } }
  async function mockApi(method, path, body) {
    await new Promise(r => setTimeout(r, 120))
    const res = (data, status = 200) => ({ ok: status < 400, status, data })
    if (MOCK === 'signals-error') return res({ error: 'mock failure' }, 500)
    const empty = MOCK === 'signals-empty'
    const now = Date.now(), iso = d => new Date(now - d * 864e5).toISOString()
    const p = path.split('?')[0]
    if (p.endsWith('/status')) {
      if (M.rf) { M.rf.done++; M.rf.cost_usd += 0.0014; if (M.rf.done >= M.rf.total) { M.upd[M.rf.kind === 'all' ? 'comments' : M.rf.kind] = new Date().toISOString(); M.rf = null } }
      return res({ configured: { peers: M.cfg.peers, keywords: M.cfg.keywords, telegram_channels: M.cfg.telegram_channels, countries: M.cfg.countries }, spend: { treg: { today: 0.0121, month: 0.2342, calls_today: 9 }, jev: { today: 0.0345, month: 0.4 } }, caps: {}, updated: M.upd, refreshing: M.rf ? { ...M.rf } : null, last_error: MODE === 'signals' ? { kind: 'trends', message: 'سقف روزانهٔ treg رسید', at: iso(1) } : null })
    }
    if (p.endsWith('/config')) { if (method === 'PUT') M.cfg = body; return res(M.cfg) }
    if (p.endsWith('/estimate')) return res({ kind: path.split('kind=')[1], calls: 6, usd_est: 0.0187 })
    if (p.endsWith('/refresh')) { if (M.rf) return res({ error: 'busy' }, 409); M.rf = { kind: body.kind, done: 0, total: 6, cost_usd: 0 }; return res({ started: true }, 202) }
    if (empty) return res(p.endsWith('/comments') ? { fetched_at: null, posts: [], summary: { total: 0, by_kind: {}, topic_requests: [] } } : p.endsWith('/peers') ? { fetched_at: null, own: { median_views_30d: null }, peers: [], space: { median_views_30d: null } } : { fetched_at: null, items: [] })
    if (p.endsWith('/comments')) {
      const lab = (kind, economic = 0.1) => ({ kind, kind_conf: 0.9, economic })
      const posts = [
        { code: 'K3', shortcode: 'AAA111', permalink: 'https://www.instagram.com/reel/AAA111/', published_at: iso(3), views: 48200, fetched_at: iso(1), comments: [
          { text: 'ممنون، خیلی روشن بود. دربارهٔ یارانهٔ نقدی هم می‌سازید؟', ts: iso(2), likes: 12, author_hash: 'a1', labels: lab('topic_request', 0.92) },
          { text: 'نرخ دلار تا سال بعد چه می‌شود؟', ts: iso(2), likes: 3, author_hash: 'a2', labels: lab('question', 0.88) },
          { text: 'Great video, thanks!', ts: iso(2), likes: 1, author_hash: 'a3', labels: lab('praise') },
          { text: 'آمار منبع ندارد، گمراه‌کننده است.', ts: iso(1), likes: 7, author_hash: 'a4', labels: lab('feedback', 0.4) },
          { text: 'کامنت هنوز برچسب نخورده', ts: iso(1), likes: 0, author_hash: 'a5', labels: null }] },
        { code: null, shortcode: 'BBB222', permalink: 'https://www.instagram.com/reel/BBB222/', published_at: iso(8), views: 9100, fetched_at: iso(1), comments: [
          { text: 'یک ویدیو دربارهٔ بازنشستگی بسازید لطفاً', ts: iso(6), likes: 4, author_hash: 'b1', labels: lab('topic_request', 0.75) },
          { text: 'عالی', ts: iso(6), likes: 0, author_hash: 'b2', labels: lab('other') }] },
        { code: 'K2', shortcode: 'CCC333', permalink: 'https://www.instagram.com/reel/CCC333/', published_at: iso(12), views: 0, fetched_at: iso(1), comments: [] },
      ]
      return res({ fetched_at: iso(1), posts, summary: { total: 7, by_kind: { question: 1, topic_request: 2, praise: 1, feedback: 1, grievance: 1, opinion: 0, other: 1 }, topic_requests: [{ text: posts[0].comments[0].text, shortcode: 'AAA111' }, { text: posts[1].comments[0].text, shortcode: 'BBB222' }], voices: [{ text: 'بیمه و اجارهٔ خانه کمر ما را شکسته، حقوق به تورم نمی‌رسد.', shortcode: 'AAA111', kind: 'grievance' }, { text: 'نرخ دلار تا سال بعد چه می‌شود؟', shortcode: 'AAA111', kind: 'question' }, { text: 'آمار منبع ندارد، گمراه‌کننده است.', shortcode: 'AAA111', kind: 'feedback' }] } })
    }
    if (p.endsWith('/peers')) {
      const reels = n => Array.from({ length: n }, (_, i) => ({ shortcode: `R${i}`, url: `https://www.instagram.com/reel/R${i}/`, caption: i % 2 ? `خط اول کپشن شمارهٔ ${i}\nخط دوم` : `Caption line ${i} in English`, views: 20000 - i * 3100, likes: 100, comments: 5, taken_at: iso(i + 1) })).map((r, i) => (i % 2 ? { ...r, caption: null } : r))
      return res({ fetched_at: iso(2), own: { median_views_30d: 14000 }, space: { median_views_30d: 21000 }, peers: [
        { username: 'peer_alpha', followers: 120000, fetched_at: iso(2), median_views_30d: 33000, basis: 'last_n_reels', reels: reels(4) },
        { username: 'peer_beta', followers: 8100, fetched_at: iso(2), median_views_30d: 21000, reels: reels(2) },
        { username: 'peer_gamma', followers: 560, fetched_at: iso(2), median_views_30d: 9000, reels: [] }] })
    }
    if (p.endsWith('/trends')) {
      const S2 = ['google_trends', 'x', 'telegram', 'news', 'yt_shorts']
      const items = Array.from({ length: 14 }, (_, i) => ({ source: S2[i % 5], title: i % 3 ? `عنوان نمونهٔ شمارهٔ ${i + 1} دربارهٔ اقتصاد` : `Sample headline ${i + 1} about inflation`, url: `https://example.com/${i}`, ts: iso(i / 2), metric: i % 5 === 0 ? 5000 * (i + 1) : null, metric_label: 'جست‌وجو', keyword: i % 2 ? 'تورم' : 'اقتصاد', spark: S2[i % 5] === 'google_trends' ? Array.from({ length: 52 }, (_, k) => 40 + 30 * Math.sin(k / 6 + i) + k / 3) : undefined, relevance: i % 4 === 3 ? null : Math.max(0.1, 0.95 - i * 0.065) }))
      return res({ fetched_at: iso(1), items })
    }
    return res({ error: 'not found' }, 404)
  }

  window.Signals = { mount }
})()
