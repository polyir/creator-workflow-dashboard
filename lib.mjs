// Parsers over the project's own files: markdown tables, CSVs, notes, dates.
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { WORKSPACE, config } from './config.mjs'

export const ROOT = WORKSPACE

export const FILES = {
  calS3: 'Series 2/CONTENT_CALENDAR.md',
  calS2: 'Series 1/CONTENT_CALENDAR.md',
  sources: 'Series 2/SOURCES.md',
  collaborators: 'Series 1/COLLABORATORS.md',
  posts: 'Series 1/analytics/posts.csv',
  account: 'Series 1/analytics/account.csv',
  yt: 'Series 1/analytics/youtube/videos.csv',
  ytChannel: 'Series 1/analytics/youtube/channel.csv',
  reports: 'Series 1/analytics/reports',
  ytReports: 'Series 1/analytics/youtube/reports',
}

const FA = '۰۱۲۳۴۵۶۷۸۹'
export const toFa = s => String(s).replace(/[0-9]/g, d => FA[Number(d)])
export const fromFa = s => String(s).replace(/[۰-۹]/g, d => String(FA.indexOf(d)))

export const readText = rel => {
  try { return fs.readFileSync(path.join(ROOT, rel), 'utf8') } catch { return '' }
}

/** Resolves a project-relative path, refusing anything outside the project. */
export const safePath = rel => {
  const full = path.resolve(ROOT, rel)
  if (full !== ROOT && !full.startsWith(ROOT + path.sep)) throw new Error('outside the project')
  return full
}

export const splitRow = line => line.trim().replace(/^\|/, '').replace(/\|$/, '').split('|').map(c => c.trim())

export const findTable = (md, headerRe) => {
  const lines = md.split('\n')
  const start = lines.findIndex(l => headerRe.test(l.trim()))
  if (start < 0) return null
  let end = start + 2
  while (end < lines.length && lines[end].trim().startsWith('|')) end++
  return { headers: splitRow(lines[start]), rows: lines.slice(start + 2, end).map(splitRow), start, end, lines }
}

const col = (h, ...names) => h.findIndex(x => names.some(n => x.includes(n)))
const tick = s => (s ?? '').includes('✅')
const strip = s => s.replace(/\*\*/g, '').replace(/`/g, '')

export const parseCalendar = (md, series) => {
  const t = findTable(md, /^\|\s*#\s*\|\s*(?:کد|Code)\s*\|/)
  if (!t) return []
  const h = t.headers
  const ix = {
    n: col(h, '#'), code: col(h, 'کد', 'Code'), topic: col(h, 'موضوع', 'Topic'), source: col(h, 'منبع', 'Source'),
    angle: col(h, 'زاویه', 'فاز', 'Angle'), hook: col(h, 'هوک', 'Hook'), family: col(h, 'خانواده', 'Family'),
    producedAt: col(h, 'تاریخ تولید', 'Production date'), publishedAt: col(h, 'تاریخ انتشار', 'Publish date'),
    isProduced: col(h, 'تولید شد', 'Produced'), isPublished: col(h, 'منتشر شد', 'Published'), teaser: col(h, 'تیزر', 'Teaser'),
  }
  const at = (r, i) => (i >= 0 ? (r[i] ?? '') : '')
  // A «|» typed inside a cell («سری مزرعه | ۱ از ۵») shifts every column after it: an unpublished video was read
  // as published. The two tick cells show how far the row moved; the extra cells go back into the hook.
  const isTick = s => /^(✅|⬜)?$/u.test(s ?? '')
  const realign = r => {
    const extra = r.length - h.length
    if (extra <= 0 || ix.isProduced < 0 || ix.isPublished !== ix.isProduced + 1 || ix.hook < 0) return r
    let shift = 0
    while (shift <= extra && !(isTick(r[ix.isProduced + shift]) && isTick(r[ix.isPublished + shift]))) shift++
    if (!shift || shift > extra) return r
    return [...r.slice(0, ix.hook), r.slice(ix.hook, ix.hook + shift + 1).map(c => c.replace(/\\$/, '').trim()).join(' | '), ...r.slice(ix.hook + shift + 1)]
  }
  return t.rows
    .map(realign)
    .filter(r => at(r, ix.code))
    .map(r => {
      const producedAt = at(r, ix.producedAt)
      const publishedAt = at(r, ix.publishedAt)
      return {
        series,
        n: Number(fromFa(at(r, ix.n))) || 0,
        code: strip(at(r, ix.code)),
        topic: strip(at(r, ix.topic)),
        source: strip(at(r, ix.source)),
        angle: strip(at(r, ix.angle)),
        hook: strip(at(r, ix.hook)),
        family: strip(at(r, ix.family)),
        teaser: strip(at(r, ix.teaser)).replace(/^—$/, ''),
        producedAt,
        publishedAt,
        producedIso: faDateToIso(producedAt),
        publishedIso: faDateToIso(publishedAt),
        // A production date counts as produced even when the agent forgot the tick (P9, 2026-12-23), except while
        // the cell says the video still waits for review.
        isProduced: tick(at(r, ix.isProduced)) || (!!faDateToIso(producedAt) && !/منتظر بازبینی|awaiting review/i.test(producedAt)),
        isPublished: tick(at(r, ix.isPublished)),
      }
    })
}

const MONTHS = [
  ['ژان', 1], ['فور', 2], ['مار', 3], ['آور', 4], ['مه', 5], ['ژوئن', 6], ['ژوئی', 7], ['اوت', 8],
  ['سپ', 9], ['اکت', 10], ['نو', 11], ['دس', 12],
  ['Jan', 1], ['Feb', 2], ['Mar', 3], ['Apr', 4], ['May', 5], ['Jun', 6], ['Jul', 7], ['Aug', 8], ['Sep', 9], ['Oct', 10], ['Nov', 11], ['Dec', 12],
]

/** «۱۹ اکت ۲۰۲۶» (or «✔ ۲۶ سپ») → 2026-10-19; null when there is no date. */
export const faDateToIso = text => {
  const s = fromFa(text ?? '')
  const iso = s.match(/\b\d{4}-\d{2}-\d{2}\b/)
  if (iso) return iso[0]
  const m = s.match(/(\d{1,2})\s+([^\s\d]+)(?:\s+(\d{4}))?/)
  if (!m) return null
  const mon = MONTHS.find(([p]) => m[2].startsWith(p))?.[1]
  if (!mon) return null
  const year = m[3] ? Number(m[3]) : 2026
  return `${year}-${String(mon).padStart(2, '0')}-${String(Number(m[1])).padStart(2, '0')}`
}

/** Codes of the «ترتیب پیشنهادی انتشار» line, in order. */
export const parsePublishOrder = md => {
  const sec = md.split(/^## /m).find(s => /^(ترتیب پیشنهادی انتشار|Publish order)/i.test(s))
  if (!sec) return []
  const line = sec.split('\n').find(l => /^(ترتیب|Order):/i.test(l.trim()))
  if (!line) return []
  return [...line.trim().replace(/^(ترتیب|Order):/i, '').matchAll(/[A-Z]{1,5}\d{0,2}[A-Z]?\d{0,2}/g)].map(m => m[0])
}

const SRC_RE = /^\|\s*(?:کد|Code)\s*\|\s*(?:عنوان|Title)\s*\|/
/** One spelling per category name; «—» and empty both mean «no category». */
export const cleanCategory = s => {
  const c = String(s ?? '').replace(/[|\r\n]+/g, ' ').replace(/ي/g, 'ی').replace(/ك/g, 'ک').replace(/\s+/g, ' ').trim().slice(0, 40)
  return /^[—–-]*$/.test(c) ? '' : c
}

export const parseSources = md => {
  const t = findTable(md, /^\|\s*(?:کد|Code)\s*\|\s*(?:عنوان|Title)\s*\|/)
  if (!t) return []
  return t.rows.filter(r => r[0]).map(r => ({ code: r[0], title: r[1] ?? '', path: r[2] ?? '', kind: r[3] ?? '', note: r[4] ?? '', category: cleanCategory(r[5]) }))
}

const COLLAB_RE = /^\|\s*(?:نام مستعار|Nickname)\s*\|/
export const cleanUsername = u => String(u ?? '').trim().replace(/^@/, '').replace(/`/g, '').replace(/^https?:\/\/(www\.)?instagram\.com\//, '').replace(/\/.*$/, '')

export const parseCollaborators = md => {
  const t = findTable(md, COLLAB_RE)
  if (!t) return []
  return t.rows.filter(r => r[1]).map(r => ({ nick: r[0] ?? '', username: cleanUsername(r[1]) }))
}

export const insertCollaborator = (md, { nick, username }) => {
  const u = cleanUsername(username)
  if (!/^[A-Za-z0-9._]{1,30}$/.test(u)) throw new Error('نام کاربری اینستاگرام معتبر نیست')
  const n = String(nick ?? '').trim().replace(/\|/g, '/').replace(/\n/g, ' ')
  if (!n) throw new Error('نام مستعار لازم است')
  if (parseCollaborators(md).some(c => c.username.toLowerCase() === u.toLowerCase())) throw new Error(`@${u} از قبل در فهرست هست`)
  const line = `| ${n} | \`${u}\` |`
  const t = findTable(md, COLLAB_RE)
  if (!t) return `${md.trimEnd()}\n\n| نام مستعار | نام کاربری اینستاگرام |\n|---|---|\n${line}\n`
  return [...t.lines.slice(0, t.end), line, ...t.lines.slice(t.end)].join('\n')
}

export const insertSource = (md, s) => {
  const t = findTable(md, /^\|\s*(?:کد|Code)\s*\|\s*(?:عنوان|Title)\s*\|/)
  const clean = x => (String(x ?? '').trim() || '—').replace(/\|/g, '/').replace(/\n/g, ' ')
  const line = `| ${[s.code, s.title, s.path, s.kind, s.note, cleanCategory(s.category)].map(clean).join(' | ')} |`
  if (!t) return `${md.trimEnd()}\n\n| کد | عنوان | مسیر یا لینک | نوع | یادداشت | دسته |\n|---|---|---|---|---|---|\n${line}\n`
  return [...t.lines.slice(0, t.end), line, ...t.lines.slice(t.end)].join('\n')
}

/** Writes the «دسته» column (the sixth) of the given codes: Map(code → category). Adds the column to an older table. */
export const setCategories = (md, byCode) => {
  const t = findTable(md, SRC_RE)
  if (!t) throw new Error('جدول منابع پیدا نشد')
  const missing = [...byCode.keys()].filter(c => !t.rows.some(r => r[0] === c))
  if (missing.length) throw new Error(`منبع ${missing.join('، ')} در فهرست نیست`)
  const lines = [...t.lines]
  const row = cells => `| ${cells.join(' | ')} |`
  if (t.headers.length < 6) {
    lines[t.start] = row([...t.headers, 'دسته'])
    lines[t.start + 1] = `|${'---|'.repeat(t.headers.length + 1)}`
  }
  t.rows.forEach((r, i) => {
    if (!byCode.has(r[0])) return
    const cells = r.slice(0, 5)
    while (cells.length < 5) cells.push('—')
    lines[t.start + 2 + i] = row([...cells, cleanCategory(byCode.get(r[0])) || '—'])
  })
  return lines.join('\n')
}

/** Drops one row of the sources table, by exact code; the rest of the file stays byte for byte. */
export const removeSource = (md, code) => {
  const t = findTable(md, /^\|\s*(?:کد|Code)\s*\|\s*(?:عنوان|Title)\s*\|/)
  const at = t ? t.rows.findIndex(r => r[0] === code) : -1
  if (at < 0) throw new Error(`منبع ${code} در فهرست نیست`)
  const i = t.start + 2 + at
  return { md: [...t.lines.slice(0, i), ...t.lines.slice(i + 1)].join('\n'), line: t.lines[i] }
}

export const parseCsv = text => {
  const rows = []
  let row = [], cell = '', q = false
  for (let i = 0; i < text.length; i++) {
    const c = text[i]
    if (q) {
      if (c === '"' && text[i + 1] === '"') { cell += '"'; i++ } else if (c === '"') q = false
      else cell += c
    } else if (c === '"') q = true
    else if (c === ',') { row.push(cell); cell = '' }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++
      row.push(cell); cell = ''
      if (row.some(x => x !== '')) rows.push(row)
      row = []
    } else cell += c
  }
  row.push(cell)
  if (row.some(x => x !== '')) rows.push(row)
  const [head, ...body] = rows
  if (!head) return []
  return body.map(r => Object.fromEntries(head.map((h, i) => [h.trim(), (r[i] ?? '').trim()])))
}

const num = s => {
  if (s === undefined || s === '' || s === '-') return null
  const n = Number(s)
  return Number.isFinite(n) ? n : null
}

export const toPost = r => ({
  mediaId: r.media_id, publishedAt: r.published_at, analysisDate: r.analysis_date, ageDays: num(r.age_days),
  checkpoint: r.checkpoint, type: r.type, shortId: r.short_id || '-', hookVariant: r.hook_variant || '-',
  phase: r.phase, anchor: r.anchor, hookFormat: r.hook_format, hookText: r.hook_text ?? '',
  reach: num(r.reach), views: num(r.views), likes: num(r.likes), comments: num(r.comments),
  shares: num(r.shares), saves: num(r.saves), avgWatch: num(r.avg_watch_s), skipRate: num(r.skip_rate),
  sharePerReach: num(r.share_per_reach), savePerReach: num(r.save_per_reach), permalink: r.permalink ?? '',
  collabCsv: r.collab === 'yes' ? true : r.collab === 'no' ? false : null,
})

export const latestBy = (rows, key, dateKey = 'analysisDate') => {
  const by = new Map()
  for (const r of rows) {
    const had = by.get(r[key])
    if (!had || r[dateKey] >= had[dateKey]) by.set(r[key], r)
  }
  return [...by.values()]
}

export const toYt = r => ({
  videoId: r.video_id, title: r.title ?? '', publishedAt: r.published_at, publishAt: r.publish_at,
  privacy: r.privacy, analysisDate: r.analysis_date, format: r.format, lang: r.lang,
  durationS: num(r.duration_s), views: num(r.views), likes: num(r.likes), comments: num(r.comments),
  viewsPerDay: num(r.views_per_day),
})

const esc = c => c.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
const codeRe = code => new RegExp(`(?<![A-Za-z0-9])${esc(code)}(?![A-Za-z0-9])`)
export const isOwnNote = (line, code) => new RegExp(`^\\s*-\\s*\\*\\*[^*]*?(?<![A-Za-z0-9])${esc(code)}(?![A-Za-z0-9])`).test(line)

export const notesFor = (md, code) => {
  const re = codeRe(code)
  const lines = md.split('\n').filter(l => /^\s*-\s/.test(l) && re.test(l))
  const own = lines.filter(l => isOwnNote(l, code))
  return [...own, ...lines.filter(l => !own.includes(l))].join('\n')
}

export const shortcodeIn = text =>
  text.match(/instagram\.com\/reel\/([A-Za-z0-9_-]+)/)?.[1] ?? text.match(/`IG ([A-Za-z0-9_-]{8,})`/)?.[1] ?? null

export const ownShortcode = (notes, code) => shortcodeIn(notes.split('\n').filter(l => isOwnNote(l, code)).join('\n'))

const MEDIA_LINK = new RegExp(`${config.publicMediaPrefix.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}[^\\s\`)»،|]+`, 'g')
export const contaboLinks = text => (config.publicMediaPrefix ? [...new Set(text.match(MEDIA_LINK) ?? [])] : [])

// Codes whose folder is not <series>/<code>: set "folders" in studio.config.json.
const SPECIAL = config.folders

export const folderFor = (code, series) => {
  const lc = code.toLowerCase()
  const own = series === 's3' ? 'Series 2' : 'Series 1'
  const other = series === 's3' ? 'Series 1' : 'Series 2'
  for (const c of [SPECIAL[code.toUpperCase()], `${own}/${lc}`, `${other}/${lc}`]) {
    if (c && fs.existsSync(path.join(ROOT, c))) return c
  }
  return null
}

export const fileKind = name => {
  const ext = name.toLowerCase().split('.').pop()
  if (['mp4', 'mov', 'webm'].includes(ext)) return 'video'
  if (['jpg', 'jpeg', 'png', 'webp'].includes(ext)) return 'image'
  if (['md', 'txt'].includes(ext)) return 'doc'
  if (['mp3', 'wav', 'm4a'].includes(ext)) return 'audio'
  return 'other'
}

const ls = rel => {
  try {
    return fs.readdirSync(path.join(ROOT, rel), { withFileTypes: true }).filter(d => !d.name.startsWith('.'))
  } catch { return [] }
}

/** The publishable version first: a v2/ folder wins over the first cut. */
export const mediaOf = folder => {
  if (!folder) return { cover: null, video: null, slides: [] }
  const pick = dir => {
    const items = ls(dir)
    const names = items.filter(d => d.isFile()).map(d => d.name)
    const cover = ['cover.jpg', 'cover.png', 'cover_4x5.jpg'].find(n => names.includes(n))
    const video = names.find(n => /-instagram\.mp4$/i.test(n)) ?? names.find(n => fileKind(n) === 'video')
    return { cover: cover ? `${dir}/${cover}` : null, video: video ? `${dir}/${video}` : null }
  }
  const top = pick(folder)
  const v2 = ls(folder).some(d => d.isDirectory() && d.name === 'v2') ? pick(`${folder}/v2`) : { cover: null, video: null }
  const slides = ls(`${folder}/slides`).filter(d => d.isFile() && fileKind(d.name) === 'image').map(d => `${folder}/slides/${d.name}`).sort()
  return { cover: v2.cover ?? top.cover ?? slides[0] ?? null, video: v2.video ?? top.video, slides }
}

export const filesOf = folder =>
  folder
    ? ls(folder).map(d => ({ name: d.name, kind: d.isDirectory() ? 'dir' : fileKind(d.name), path: `${folder}/${d.name}` }))
    : []

// ——— recording sheets: scripts a human reads on camera ———
// Any `<folder>/recording/<person>.md` or `qa_sheet*.md` under Series 2 shows up in the dashboard by itself.
const SHEET_SKIP = new Set(['node_modules', 'remotion', 'public', 'out', 'stt', 'assets', 'audio', 'frames', 'build', 'recordings', 'refs', 'tv', 'youtube', '_incoming', '_pre_sol'])
const QA_NAMES = {}

/** Text ready to send to a speaker: no markdown marks and no production notes. */
export const sheetPlain = body => body
  .split('\n')
  .filter(l => !/^\s*`?کارت:/.test(l) && !/^#\s/.test(l))
  .join('\n')
  .replace(/\*\*/g, '')
  .replace(/`/g, '')
  .replace(/\n{3,}/g, '\n\n')
  .trim()

const frontmatter = text => {
  const m = text.match(/^---\n([\s\S]*?)\n---\n?/)
  if (!m) return { meta: {}, body: text }
  const meta = {}
  for (const line of m[1].split('\n')) {
    const kv = line.match(/^\s*([\w-]+)\s*:\s*(.*)$/)
    if (kv) meta[kv[1]] = kv[2].trim()
  }
  return { meta, body: text.slice(m[0].length) }
}

const makeSheet = (rel, part, fields, body) => {
  const text = sheetPlain(body)
  // Spoken length only: recording notes and the other speaker's cues are not read aloud.
  const spoken = text.split('\n').filter(l => !/^ضبط:/.test(l) && !/^\(.*\)$/.test(l.trim())).join(' ')
  const words = spoken.split(/\s+/).filter(Boolean).length
  return { id: part ? `${rel}#${part}` : rel, path: rel, ...fields, text, words, seconds: Math.round(words / 2) }
}

/** A Q&A sheet holds both speakers; split it so each person gets their own part. */
const splitQa = (rel, video, text) => {
  const lines = text.split('\n')
  const heads = lines.flatMap((l, i) => {
    const m = l.trim().match(/^\*\*(پرسش[‌ ]?ها|پاسخ[‌ ]?ها) \((.+?)\):\*\*$/)
    return m ? [{ i, role: m[1].replace(' ', '‌'), who: m[2] }] : []
  })
  if (!heads.length) return [makeSheet(rel, '', { video, person: 'همهٔ گوینده‌ها', role: '', status: '' }, text)]
  return heads.map((h, n) => makeSheet(rel, String(n + 1), { video, person: QA_NAMES[h.who] ?? h.who, role: h.role, status: '' }, lines.slice(h.i + 1, heads[n + 1]?.i).join('\n')))
}

/** Reads a series' cast.json: { role: { name, label } }. */
const readCast = rel => {
  try { return JSON.parse(readText(rel)) } catch { return {} }
}

/** Names for one sheet: the series cast, except roles pinned by `as-<role>: name` once they have recorded. */
const castFor = meta => {
  const cast = meta.cast ? readCast(meta.cast) : {}
  const names = Object.fromEntries(Object.entries(cast).map(([id, c]) => [id, c.name]))
  const labels = Object.fromEntries(Object.entries(cast).map(([id, c]) => [id, c.label]))
  const locked = new Set()
  for (const [k, v] of Object.entries(meta)) {
    if (k.startsWith('as-') && v) { names[k.slice(3)] = v; locked.add(k.slice(3)) }
  }
  return { names, labels, locked }
}

export const listCasts = (base = 'Series 2') => {
  const out = []
  const walk = (rel, depth) => {
    let entries = []
    try { entries = fs.readdirSync(path.join(ROOT, rel), { withFileTypes: true }) } catch { return }
    for (const e of entries) {
      if (e.name.startsWith('.')) continue
      const child = `${rel}/${e.name}`
      if (e.isDirectory()) { if (depth < 3 && !SHEET_SKIP.has(e.name)) walk(child, depth + 1) } else if (e.name === 'cast.json') {
        const cast = readCast(child)
        out.push({ path: child, series: path.basename(rel).toUpperCase(), roles: Object.entries(cast).map(([id, c]) => ({ id, name: c.name, label: c.label ?? '' })) })
      }
    }
  }
  walk(base, 1)
  return out
}

export const setCastName = (rel, role, name) => {
  if (!/^Series 2\/[^/]+(\/[^/]+)*\/cast\.json$/.test(rel)) throw new Error('not a cast file')
  const clean = String(name ?? '').replace(/\s+/g, ' ').trim()
  if (!clean || clean.length > 60) throw new Error('نام معتبر نیست')
  const cast = readCast(rel)
  if (!cast[role]) throw new Error('این نقش در فهرست نیست')
  cast[role].name = clean
  fs.writeFileSync(safePath(rel), `${JSON.stringify(cast, null, 2)}\n`)
}

// ——— archived recording videos: hidden from the main list, kept on disk and in the archive view ———
const ARCHIVE = path.join(path.dirname(fileURLToPath(import.meta.url)), 'archive.json')
export const readArchive = () => {
  try { return JSON.parse(fs.readFileSync(ARCHIVE, 'utf8')).recordings ?? {} } catch { return {} }
}
export const setArchived = (video, on) => {
  const v = String(video ?? '').trim().toUpperCase()
  if (!/^[A-Z0-9_-]{1,24}$/.test(v)) throw new Error('کد ویدیو معتبر نیست')
  const recordings = readArchive()
  if (on) recordings[v] = new Date().toISOString().slice(0, 10); else delete recordings[v]
  fs.writeFileSync(ARCHIVE, `${JSON.stringify({ recordings }, null, 2)}\n`)
}

export const listRecordingSheets = (base = 'Series 2') => {
  const archive = readArchive()
  const out = []
  const walk = (rel, depth) => {
    let entries = []
    try { entries = fs.readdirSync(path.join(ROOT, rel), { withFileTypes: true }) } catch { return }
    for (const e of entries) {
      if (e.name.startsWith('.')) continue
      const child = `${rel}/${e.name}`
      if (e.isDirectory()) {
        if (e.name === 'recording') {
          let files = []
          try { files = fs.readdirSync(path.join(ROOT, child)) } catch {}
          for (const f of files.filter(n => n.endsWith('.md') && !n.startsWith('.')).sort()) {
            const { meta, body } = frontmatter(readText(`${child}/${f}`))
            const { names, labels, locked } = castFor(meta)
            const who = meta.speaker
            out.push(makeSheet(`${child}/${f}`, '', {
              video: (meta.video || path.basename(rel)).toUpperCase(),
              person: names[who] || meta.person || f.replace(/\.md$/, ''),
              role: meta.role || labels[who] || '',
              status: meta.status || 'پیش‌نویس',
              locked: locked.has(who),
            }, body.replace(/\{([\w-]+)\}/g, (all, id) => names[id] ?? all)))
          }
        } else if (depth < 4 && !SHEET_SKIP.has(e.name)) walk(child, depth + 1)
      } else if (/^qa_sheet.*\.md$/.test(e.name)) {
        out.push(...splitQa(child, path.basename(rel).toUpperCase(), readText(child)))
      }
    }
  }
  walk(base, 1)
  return out.map(s => (archive[s.video] ? { ...s, archived: archive[s.video] } : s))
}
