// Interface language. The interface is written in Persian (right to left); in English mode this layer
// translates what the page shows, using public/en.js, and mirrors the layout. Your own data (calendar
// topics, scripts, chat messages) is never rewritten unless it is exactly an interface phrase.
(() => {
  const saved = (() => { try { return localStorage.getItem('studio:lang') } catch { return null } })()
  const lang = saved === 'fa' || saved === 'en' ? saved : (navigator.language || '').toLowerCase().startsWith('fa') ? 'fa' : 'en'
  const en = lang === 'en'
  window.LANG = lang
  window.LOC = en ? 'en-US' : 'fa-IR'
  window.LOC_G = en ? 'en-GB' : 'fa-IR-u-ca-gregory'
  window.LOC_P = en ? 'en-GB' : 'fa-IR-u-ca-persian'
  // The server asks agents to answer in this language.
  document.cookie = `studio_lang=${lang}; path=/; max-age=31536000; SameSite=Strict`

  const root = document.documentElement
  root.lang = lang
  root.dir = en ? 'ltr' : 'rtl'

  const button = () => {
    const b = document.createElement('button')
    b.type = 'button'
    b.className = 'lang-switch'
    b.textContent = en ? 'فارسی' : 'English'
    b.setAttribute('data-noi18n', '')
    b.setAttribute('aria-label', en ? 'نمایش فارسی' : 'Switch to English')
    b.onclick = () => { try { localStorage.setItem('studio:lang', en ? 'fa' : 'en') } catch {} ; location.reload() }
    document.body.append(b)
  }
  addEventListener('DOMContentLoaded', button)
  if (!en) return

  const FA = /[\u0600-\u06FF]/
  const squash = s => s.replace(/\s+/g, ' ').trim()
  const latin = s => s.replace(/[۰-۹]/g, d => '۰۱۲۳۴۵۶۷۸۹'.indexOf(d)).replace(/٪/g, '%').replace(/٫/g, '.').replace(/٬/g, ',')
  const esc = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const exact = new Map()
  const patterns = []
  let ready = false

  const build = () => {
    ready = true
    const entries = Object.entries(window.EN ?? {})
    for (const [fa, out] of entries) exact.set(fa, out)
    for (const [fa, out] of entries) {
      // «{}text» is usually an icon followed by text: the text node then holds only the text.
      // A value at either end may be empty on screen (no icon, no suffix): keep the bare phrase too.
      const bare = x => squash(x.replace(/^\{\}|\{\}$/g, ''))
      if ((fa.startsWith('{}') || fa.endsWith('{}')) && bare(fa) && !bare(fa).includes('{}') && !exact.has(bare(fa))) exact.set(bare(fa), bare(out))
      // Labels stored with a leading symbol («▶ …») are sometimes shown without it.
      const marked = /^[^\u0600-\u06FFA-Za-z0-9{}«(@\[*|]+\s+(.+)$/u.exec(fa)
      if (marked) exact.set(marked[1], out.replace(/^[^A-Za-z0-9{}“(@]+\s+/u, ''))
      if (!fa.includes('{}')) continue
      const literal = fa.replace(/\{\}/g, '').replace(/[^\u0600-\u06FFa-zA-Z]/g, '')
      if (!literal) continue
      patterns.push({ re: new RegExp(`^${fa.split('{}').map(esc).join('(.*?)')}$`), out, weight: literal.length })
    }
    patterns.sort((a, b) => b.weight - a.weight)
  }

  // A short pattern may only capture numbers and codes, so it cannot chew up a sentence of yours.
  const PLAIN = /^[\s\d۰-۹A-Za-z.,:٫٬٪%+\-−–—$×≈()#/]*$/
  const punct = s => s.replace(/؛/g, ';').replace(/،/g, ',').replace(/«/g, '“').replace(/»/g, '”')
  const phrase = (s, depth = 0) => {
    if (!FA.test(s)) return latin(s)
    const hit = exact.get(s)
    if (hit !== undefined) return hit
    if (depth > 3) return null
    for (const p of patterns) {
      const m = p.re.exec(s)
      if (!m || (p.weight < 6 && !m.slice(1).every(x => PLAIN.test(x) || exact.has(squash(x))))) continue
      let next = 0
      return p.out.replace(/\{(\d*)\}/g, (_, n) => {
        const got = squash(m[n ? Number(n) : ++next] ?? '')
        const pad = m[n ? Number(n) : next] ?? ''
        return `${/^\s/.test(pad) ? ' ' : ''}${got ? phrase(got, depth + 1) ?? got : ''}${/\s$/.test(pad) ? ' ' : ''}`
      })
    }
    const trimmed = /^([·:؛،;.,(«]*\s*)(.*?)(\s*[:؛،;.,)»…]*)$/.exec(s)
    if (trimmed && trimmed[2] && trimmed[2] !== s) {
      const core = phrase(trimmed[2], depth + 1)
      if (core !== null) return `${punct(trimmed[1])}${core}${punct(trimmed[3])}`
    }
    for (const sep of [' · ', '؛ ', '، ', ': ', ' — ']) {
      if (!s.includes(sep)) continue
      const parts = s.split(sep)
      const done = parts.map(x => phrase(x, depth + 1))
      if (done.every(x => x === null)) continue
      return done.map((x, i) => x ?? parts[i]).join(sep === '؛ ' ? '; ' : sep === '، ' ? ', ' : sep)
    }
    return null
  }

  /** The English form of an interface string, or the string itself when there is none. */
  window.T = s => {
    if (!ready) build()
    const text = String(s ?? '')
    if (!FA.test(text) && !/[۰-۹٪٫٬]/.test(text)) return text
    const whole = phrase(squash(text))
    if (whole === null) {
      // Multi-line messages (confirm dialogs, tooltips) translate line by line.
      return text.includes('\n') ? text.split('\n').map(line => (line.trim() ? window.T(line) : line)).join('\n') : text
    }
    return `${text.match(/^\s*/)[0]}${whole}${text.match(/\s*$/)[0]}`
  }

  const ATTRS = ['title', 'placeholder', 'aria-label', 'alt', 'data-tip', 'label']
  const SKIP = 'script, style, textarea, [contenteditable="true"], [data-noi18n]'
  const text = node => {
    if (node.parentElement?.closest(SKIP)) return
    const out = window.T(node.nodeValue)
    if (out !== node.nodeValue) node.nodeValue = out
  }
  const attrs = el => {
    if (el.closest('[data-noi18n]')) return
    for (const a of ATTRS) {
      const v = el.getAttribute(a)
      if (!v) continue
      const out = window.T(v)
      if (out !== v) el.setAttribute(a, out)
    }
  }
  const walk = node => {
    if (node.nodeType === 3) return text(node)
    if (node.nodeType !== 1) return
    attrs(node)
    const w = document.createTreeWalker(node, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT)
    for (let n = w.nextNode(); n; n = w.nextNode()) n.nodeType === 3 ? text(n) : attrs(n)
  }
  new MutationObserver(list => {
    for (const m of list) {
      if (m.type === 'childList') m.addedNodes.forEach(walk)
      else if (m.type === 'characterData') text(m.target)
      else attrs(m.target)
    }
  }).observe(root, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ATTRS })
  addEventListener('DOMContentLoaded', () => { walk(document.body); document.title = window.T(document.title) })

  for (const name of ['confirm', 'alert', 'prompt']) {
    const native = window[name].bind(window)
    window[name] = (message, ...rest) => native(window.T(message), ...rest)
  }
})()
