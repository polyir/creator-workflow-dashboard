/* In-page image viewer. Any element with [data-zoom="<url>"] opens it; images that share the same
   closest [data-zoom-group] can be browsed with the arrow keys or the side buttons.
   Cmd/Ctrl/Shift/middle-click on a link still opens the image in a new tab. */
;(function () {
  let box, img, cap, list = [], at = 0, lastFocus = null

  const ico = d => `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`

  function build() {
    box = document.createElement('div')
    box.className = 'lb'
    box.hidden = true
    box.setAttribute('role', 'dialog')
    box.setAttribute('aria-modal', 'true')
    box.setAttribute('aria-label', 'نمایش تصویر')
    box.innerHTML = `
      <button type="button" class="lb-btn lb-close" data-lb="close" aria-label="بستن (Esc)">${ico('<path d="M18 6 6 18M6 6l12 12"/>')}</button>
      <a class="lb-btn lb-open" target="_blank" rel="noopener" aria-label="باز کردن در تب تازه" title="باز کردن در تب تازه">${ico('<path d="M15 3h6v6M10 14 21 3M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/>')}</a>
      <button type="button" class="lb-btn lb-nav lb-prev" data-lb="prev" aria-label="تصویر قبلی">${ico('<path d="m9 6 6 6-6 6"/>')}</button>
      <figure class="lb-fig"><img alt="" /><figcaption></figcaption></figure>
      <button type="button" class="lb-btn lb-nav lb-next" data-lb="next" aria-label="تصویر بعدی">${ico('<path d="m15 6-6 6 6 6"/>')}</button>`
    document.body.appendChild(box)
    img = box.querySelector('img')
    cap = box.querySelector('figcaption')
    box.addEventListener('click', e => {
      const a = e.target.closest('[data-lb]')?.dataset.lb
      if (a === 'close' || e.target === box || e.target.classList.contains('lb-fig')) close()
      else if (a === 'prev') step(-1)
      else if (a === 'next') step(1)
    })
  }

  function show() {
    const src = list[at]
    img.src = src
    box.querySelector('.lb-open').href = src
    const many = list.length > 1
    box.querySelectorAll('.lb-nav').forEach(b => { b.hidden = !many })
    cap.textContent = many ? `${(at + 1).toLocaleString(LOC)} از ${list.length.toLocaleString(LOC)}` : ''
  }

  function step(d) {
    if (list.length < 2) return
    at = (at + d + list.length) % list.length
    show()
  }

  function open(src, group) {
    if (!box) build()
    list = group?.length ? group : [src]
    at = Math.max(0, list.indexOf(src))
    lastFocus = document.activeElement
    show()
    box.hidden = false
    document.documentElement.classList.add('lb-on')
    box.querySelector('.lb-close').focus()
  }

  function close() {
    if (!box || box.hidden) return
    box.hidden = true
    img.removeAttribute('src')
    document.documentElement.classList.remove('lb-on')
    lastFocus?.focus?.()
  }

  // Capture phase so the app's own Escape handler (which closes the drawer underneath) never sees it.
  document.addEventListener('keydown', e => {
    if (!box || box.hidden) return
    if (e.key === 'Escape') { e.preventDefault(); e.stopImmediatePropagation(); close() }
    // RTL: the left arrow moves forward, the right arrow back.
    else if (e.key === (LANG === 'en' ? 'ArrowRight' : 'ArrowLeft')) { e.preventDefault(); e.stopImmediatePropagation(); step(1) }
    else if (e.key === (LANG === 'en' ? 'ArrowLeft' : 'ArrowRight')) { e.preventDefault(); e.stopImmediatePropagation(); step(-1) }
    else if (e.key === 'Tab') { // keep focus inside the viewer
      const f = [...box.querySelectorAll('button:not([hidden]),a')]
      const i = f.indexOf(document.activeElement)
      e.preventDefault()
      f[(i + (e.shiftKey ? -1 : 1) + f.length) % f.length].focus()
    } else if (!e.metaKey && !e.ctrlKey) e.stopImmediatePropagation()
  }, true)

  document.addEventListener('click', e => {
    const t = e.target.closest('[data-zoom]')
    if (!t || e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return
    e.preventDefault()
    e.stopPropagation()
    const g = t.closest('[data-zoom-group]')
    open(t.dataset.zoom, g ? [...g.querySelectorAll('[data-zoom]')].map(x => x.dataset.zoom) : null)
  }, true)

  window.Lightbox = { open, close, isOpen: () => !!box && !box.hidden }
})()
