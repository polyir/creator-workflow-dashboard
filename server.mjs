// Creator Studio dashboard: a local server over the project's files.
// Reads calendars, CSVs and folders; answers chat with the connected model; starts runs; pushes
// changes over SSE.
import fs from 'node:fs'
import http from 'node:http'
import path from 'node:path'
import { execFile } from 'node:child_process'
import { createHash, randomUUID } from 'node:crypto'
import { fileURLToPath } from 'node:url'
import { RUNS, antigravityReady, authStatus, getRun, listRuns, replyRun, resumeExternal, resumeLimited, signalRun, startRun, updateRun } from './runner.mjs'
import * as signals from './signals.mjs'
import * as telegram from './telegram.mjs'
import { pickSkills } from './skillbook.mjs'
import { falBalance, usageSnapshot } from './usage.mjs'
import { spendOf } from './meter.mjs'
import { getModels, isModel, resetModels, resolveModel, setModel } from './models.mjs'
import { decide, flushGateNotes, labelOf, listRequests } from './gate.mjs'
import { approveArchive, archiveStatus, skipArchive, startArchive } from './archive.mjs'
import { APP, config, getUiLang, setUiLang } from './config.mjs'
import { duration } from './assemble.mjs'
import * as connections from './connections.mjs'
import { install, makeSample, setupStatus } from './setup.mjs'
import { voices } from './media.mjs'
import { answerChat } from './assistant.mjs'
import { openPath } from './platform.mjs'
import os from 'node:os'
// Changes whenever the server restarts with new code: open pages compare it on reconnect and reload.
const BUILD = String(Date.now())
import { fromFa, faDateToIso, listCasts, listRecordingSheets, setArchived, setCastName } from './lib.mjs'
import {
  FILES, ROOT, contaboLinks, filesOf, folderFor, insertSource, isOwnNote, parseCollaborators, insertCollaborator, latestBy, mediaOf, notesFor, ownShortcode,
  parseCalendar, parseCsv, parsePublishOrder, parseSources, readText, safePath, toPost, toYt,
} from './lib.mjs'
import { autoCategorize, moveToCategory } from './categories.mjs'
import { baselines, collabByMedia, cleanupRuns, runHistory, stageOf, todayView } from './extras.mjs'
import { deleteSource, fileSource, intakePrompt, parseAnswer, pickFiles, saveUpload, sourceImpact } from './intake.mjs'

const PORT = Number(process.env.PORT ?? config.port)
const HERE = path.dirname(fileURLToPath(import.meta.url))
const PUBLIC = path.join(HERE, 'public')
const QUEUE = path.join(HERE, '.queue')
for (const d of ['pending', 'claimed', 'results', 'intake']) fs.mkdirSync(path.join(QUEUE, d), { recursive: true })

// ——— data ———

// ——— Contabo: is the row's final media on the server? ———
const cloud = new Map() // code → { state: 'ok' | 'missing' | 'none', url, at }
const CLOUD_TTL = 10 * 60_000
let cloudBusy = false

function cloudLinksFor(r, md, folder) {
  const own = notesFor(md, r.code).split('\n').filter(l => isOwnNote(l, r.code)).join('\n')
  const meta = folder ? ['v2/UPLOAD_METADATA.md', 'UPLOAD_METADATA.md'].map(f => readText(`${folder}/${f}`)).join('\n') : ''
  const all = contaboLinks(`${meta}\n${own}`)
  // Notes often mention a sibling post's links: keep the ones named after this code, else the folder's own metadata.
  const named = all.filter(u => new RegExp(`[-/]${r.code.toLowerCase()}[-_.]`).test(u.split('/').pop().replace(/^[0-9a-f]+/, '-')))
  const links = named.length ? named : contaboLinks(meta)
  const videos = links.filter(u => /\.(mp4|mov|webm)$/i.test(u))
  return videos.length ? videos : links.filter(u => /\.(jpe?g|png)$/i.test(u) && !/cover/i.test(u))
}

function cloudOf(r, md, folder) {
  const links = cloudLinksFor(r, md, folder)
  const c = cloud.get(r.code)
  if (!links.length) return { state: 'none', url: null }
  if (!c || !links.includes(c.url) && c.state !== 'ok') return { state: 'checking', url: links[0], links }
  return { state: c.state, url: c.url, links }
}

async function refreshCloud(rows) {
  if (cloudBusy) return
  cloudBusy = true
  let changedAny = false
  try {
    for (const r of rows) {
      const c = r.cloud
      if (!c?.links?.length) continue
      const had = cloud.get(r.code)
      if (had && Date.now() - had.at < CLOUD_TTL && c.links.includes(had.url)) continue
      let found = null
      for (const url of [...c.links].reverse()) {
        try {
          const res = await fetch(url, { method: 'HEAD', signal: AbortSignal.timeout(8000) })
          if (res.ok) { found = url; break }
        } catch {}
      }
      const next = { state: found ? 'ok' : 'missing', url: found ?? c.links.at(-1), at: Date.now() }
      if (had?.state !== next.state) changedAny = true
      cloud.set(r.code, next)
    }
  } finally {
    cloudBusy = false
  }
  if (changedAny) changed()
}

const YT_SCHEDULE_FILES = ['Series 1/tv/DELIVERY.md']

// ——— landscape (16:9) versions: TV cuts and YouTube cuts, and where each one went ———
const durations = new Map() // path → { mtime, seconds }
const probing = new Set()
// Durations are probed in the background: a file iCloud has offloaded can take half a minute to read.
function durationOf(rel) {
  let st
  try { st = fs.statSync(path.join(ROOT, rel)) } catch { return null }
  const had = durations.get(rel)
  if (had && had.mtime === st.mtimeMs) return had.seconds
  if (!probing.has(rel)) {
    probing.add(rel)
    duration(path.join(ROOT, rel)).then(seconds => {
      probing.delete(rel)
      if (seconds) { durations.set(rel, { mtime: st.mtimeMs, seconds: Math.round(seconds) }); changed() }
    })
  }
  return had?.seconds ?? null
}

/** «| G5 (YouTube) | `id` | date |» rows of the delivery file: label → { id, when }; a bare code is the TV cut. */
function parseLandscapeRegistry() {
  const md = readText('Series 1/tv/DELIVERY.md')
  const yt = new Map(), cloudLinks = new Map()
  for (const line of md.split('\n')) {
    const cells = line.split('|').map(c => c.trim())
    if (cells.length < 4) continue
    const label = cells[1] ?? ''
    const m = label.match(/^([A-Z]{1,5}\d{0,2}[A-Z]?\d{0,2})(?:\s*\((tv|youtube|یوتیوب|تلویزیون)\))?$/i)
    if (!m) continue
    const kind = /youtube|یوتیوب/i.test(m[2] ?? '') ? 'youtube' : 'tv'
    const key = `${m[1].toUpperCase()}:${kind}`
    const id = cells[2]?.match(/`([A-Za-z0-9_-]{11})`/)?.[1]
    if (id) yt.set(key, { id, when: cells[3] ?? '' })
    const link = line.match(/https:\/\/[^\s|)]+\.(?:mp4|mov|webm)/)?.[0]
    if (link) cloudLinks.set(key, link)
  }
  return { yt, cloudLinks }
}

function buildLandscape(rows, ytAll) {
  const found = new Map() // code:kind → path (a code's own folder wins over tv/out)
  const scan = (dir, kindOf) => {
    let names = []
    try { names = fs.readdirSync(path.join(ROOT, dir)) } catch { return }
    for (const n of names) {
      const m = n.match(/^([A-Za-z]{1,5}\d{0,2}[A-Za-z]?\d{0,2})-(TV|YT|YouTube)\.mp4$/i)
      if (!m) continue
      const kind = kindOf ?? (/^tv$/i.test(m[2]) ? 'tv' : 'youtube')
      found.set(`${m[1].toUpperCase()}:${kind}`, `${dir}/${n}`)
    }
  }
  scan('Series 1/tv/out')
  for (const r of rows) {
    if (!r.folder) continue
    scan(`${r.folder}/tv`, 'tv')
    scan(`${r.folder}/youtube`, 'youtube')
  }
  const { yt, cloudLinks } = parseLandscapeRegistry()
  const videos = new Map(ytAll.map(v => [v.videoId, v]))
  return [...found.entries()].map(([key, file]) => {
    const [c, kind] = key.split(':')
    const row = rows.find(r => r.code.toUpperCase() === c)
    const reg = yt.get(key)
    const v = reg ? videos.get(reg.id) : null
    const mediaDir = path.dirname(file)
    const cover = ['cover.jpg', 'cover_16x9.jpg', 'thumbnail.jpg'].map(n => `${mediaDir}/${n}`).find(p => fs.existsSync(path.join(ROOT, p)))
    return {
      key, code: row?.code ?? c, series: row?.series ?? null, topic: row?.topic ?? '', kind, file,
      seconds: durationOf(file), cloud: cloudLinks.get(key) ?? null, thumb: cover ?? row?.thumb ?? null,
      youtube: reg ? { id: reg.id, when: reg.when, privacy: v?.privacy ?? null, views: v?.views ?? null } : null,
    }
  }).sort((a, b) => (a.series ?? '').localeCompare(b.series ?? '') || a.code.localeCompare(b.code) || a.kind.localeCompare(b.kind))
}

function buildData() {
  const s3md = readText(FILES.calS3)
  const s2md = readText(FILES.calS2)
  const history = parseCsv(readText(FILES.posts)).map(toPost)
  const posts = latestBy(history, 'mediaId').sort((a, b) => b.publishedAt.localeCompare(a.publishedAt))
  const byCode = new Map(posts.filter(p => p.shortId !== '-').map(p => [p.shortId.toUpperCase(), p]))
  const byShortcode = new Map(posts.map(p => [p.permalink.match(/\/(?:reel|p)\/([^/]+)/)?.[1], p]))

  const rows = [...parseCalendar(s3md, 's3'), ...parseCalendar(s2md, 's2')].map(r => {
    const md = r.series === 's3' ? s3md : s2md
    const sc = r.isPublished ? ownShortcode(notesFor(md, r.code), r.code) : null
    const post = byCode.get(r.code.toUpperCase()) ?? (sc ? byShortcode.get(sc) : undefined)
    const folder = folderFor(r.code, r.series)
    const media = mediaOf(folder)
    return {
      ...r,
      status: r.isPublished ? 'published' : r.isProduced ? 'ready' : 'idea',
      folder,
      thumb: media.cover,
      video: media.video,
      mediaId: post?.mediaId ?? null,
      reach: post?.reach ?? null,
      views: post?.views ?? null,
      permalink: post?.permalink || (sc ? `https://www.instagram.com/reel/${sc}/` : null),
      publishedTs: post?.publishedAt ?? null,
      cloud: cloudOf(r, md, folder),
    }
  }).map(r => ({ ...r, ...stageOf(r) }))
  queueMicrotask(() => refreshCloud(rows))
  const base = baselines(posts, collabByMedia(s3md, s2md))
  const rowByMedia = new Map(rows.filter(r => r.mediaId).map(r => [r.mediaId, r]))

  const events = []
  for (const p of posts) {
    const row = rowByMedia.get(p.mediaId)
    events.push({
      platform: 'ig', kind: 'published', ts: p.publishedAt, code: row?.code ?? (p.shortId !== '-' ? p.shortId : null),
      series: row?.series ?? null, title: row?.topic ?? p.hookText, type: p.type, metric: p.reach, metricLabel: 'ریچ',
      url: p.permalink, thumb: row?.thumb ?? null,
    })
  }
  for (const r of rows) {
    if (r.isPublished && !r.mediaId && r.publishedIso) {
      events.push({
        platform: 'ig', kind: 'published', ts: `${r.publishedIso}T12:00:00+0000`, code: r.code, series: r.series,
        title: r.topic, type: 'OTHER', metric: null, metricLabel: '', url: r.permalink, thumb: r.thumb, note: r.publishedAt,
      })
    }
  }
  const ytAll = latestBy(parseCsv(readText(FILES.yt)).map(toYt), 'videoId')
  const now = new Date().toISOString()
  for (const v of ytAll) {
    const isScheduled = v.privacy === 'private' && v.publishAt && v.publishAt > now
    if (v.privacy !== 'public' && !isScheduled) continue
    events.push({
      platform: 'yt', kind: isScheduled ? 'scheduled' : 'published', ts: isScheduled ? v.publishAt : v.publishedAt,
      code: null, series: null, title: v.title.replace(/#\S+/g, '').trim(), type: v.format, metric: v.views,
      metricLabel: 'ویو', url: `https://youtu.be/${v.videoId}`, thumb: null,
    })
  }

  // Uploads scheduled after the last snapshot live only in delivery notes: rows like
  // «| G1 | `84awZ9mv4Xc` | ۲۰ اکتبر ۱۷:۰۰ |» (time in UTC, as the YouTube cadence rule sets it).
  const known = new Set(ytAll.map(v => v.videoId))
  for (const rel of YT_SCHEDULE_FILES) {
    for (const line of readText(rel).split('\n')) {
      const m = line.match(/^\|\s*([A-Z]{1,5}\d{0,2})\s*\|\s*`([A-Za-z0-9_-]{11})`\s*\|\s*([^|]+)\|/)
      if (!m || known.has(m[2])) continue
      const day = faDateToIso(m[3])
      if (!day) continue
      const hm = fromFa(m[3]).match(/(\d{1,2}):(\d{2})/)
      const ts = `${day}T${hm ? `${hm[1].padStart(2, '0')}:${hm[2]}` : '17:00'}:00Z`
      known.add(m[2])
      events.push({
        platform: 'yt', kind: ts > now ? 'scheduled' : 'published', ts, code: null, series: null,
        title: `TV ${m[1]}`, type: 'long', metric: null, metricLabel: 'ویو', url: `https://youtu.be/${m[2]}`, thumb: null,
      })
    }
  }

  const account = parseCsv(readText(FILES.account))
    .map(r => ({ date: r.analysis_date, followers: Number(r.followers) }))
    .filter(p => p.date && Number.isFinite(p.followers))
  const accountByDate = [...new Map(account.map(p => [p.date, p])).values()].sort((a, b) => a.date.localeCompare(b.date))
  const last = accountByDate.at(-1)
  const weekAgoDate = last ? new Date(Date.parse(`${last.date}T00:00:00Z`) - 7 * 864e5).toISOString().slice(0, 10) : ''
  const weekAgo = [...accountByDate].reverse().find(p => p.date <= weekAgoDate)
  const channel = parseCsv(readText(FILES.ytChannel))
  const ch = channel.at(-1)
  const lastChWithViews = [...channel].reverse().find(c => Number(c.total_views))

  const statusOf = code => rows.find(r => r.code.toUpperCase() === code.toUpperCase())
  const order = parsePublishOrder(s3md).map(code => {
    const r = statusOf(code)
    return { code, status: r?.status ?? 'unknown', topic: r?.topic ?? '', series: r?.series ?? 's3' }
  })

  const listMd = rel => {
    try {
      return fs.readdirSync(path.join(ROOT, rel)).filter(f => f.endsWith('.md')).map(f => f.replace(/\.md$/, '')).sort().reverse()
    } catch { return [] }
  }

  return {
    loadedAt: new Date().toISOString(),
    order,
    rows,
    events: events.filter(e => e.ts),
    kpi: {
      followers: last?.followers ?? null,
      followersDelta7: last && weekAgo ? last.followers - weekAgo.followers : null,
      lastIgSnap: history.reduce((m, p) => (p.analysisDate > m ? p.analysisDate : m), ''),
      ytSubs: ch ? Number(ch.subscribers) : null,
      ytViews: lastChWithViews ? Number(lastChWithViews.total_views) : null,
      lastYtSnap: ch?.analysis_date ?? '',
    },
    account: accountByDate,
    posts: posts.slice(0, 40).map(p => ({ ...p, ...base.get(p.mediaId), code: rowByMedia.get(p.mediaId)?.code ?? (p.shortId !== '-' ? p.shortId : null) })),
    yt: ytAll.filter(v => v.privacy === 'public').sort((a, b) => b.publishedAt.localeCompare(a.publishedAt)).slice(0, 30),
    sources: parseSources(readText(FILES.sources)),
    reports: [...listMd(FILES.reports).map(n => ({ name: n, kind: 'ig' })), ...listMd(FILES.ytReports).map(n => ({ name: n, kind: 'yt' }))],
    landscape: buildLandscape(rows, ytAll),
    recordings: listRecordingSheets(),
    casts: listCasts(),
  }
}

function buildDetail(code, series) {
  const data = buildData()
  const row = data.rows.find(r => r.code === code && (!series || r.series === series))
  if (!row) return null
  const md = readText(row.series === 's3' ? FILES.calS3 : FILES.calS2)
  const notes = notesFor(md, code)
  const media = mediaOf(row.folder)
  const metaPath = [`${row.folder}/v2/UPLOAD_METADATA.md`, `${row.folder}/UPLOAD_METADATA.md`].find(p => row.folder && fs.existsSync(path.join(ROOT, p)))
  const caption = metaPath ? readText(metaPath) : ''
  const history = parseCsv(readText(FILES.posts)).map(toPost)
  const byCode = history.filter(p => p.shortId.toUpperCase() === code.toUpperCase())
  const metrics = (byCode.length ? byCode : row.mediaId ? history.filter(p => p.mediaId === row.mediaId) : [])
    .sort((a, b) => a.analysisDate.localeCompare(b.analysisDate))
  return {
    row, notes, caption, metaPath, metrics, media, files: filesOf(row.folder),
    links: contaboLinks(`${notes.split('\n').filter(l => isOwnNote(l, code)).join('\n')}\n${caption}`),
  }
}

// ——— prompts for new sessions ———

const BACKGROUND = `پروژهٔ «Creator Studio» در ${ROOT}: تولید و انتشار ریل‌ها و کاروسل‌های اینستاگرام و ویدیوهای یوتیوب. این جلسه با دکمه‌ای در داشبورد پروژه (${APP}) شروع شده است. قاعده‌های پروژه در حافظه و فایل‌های PRODUCTION_WORKFLOW.md و CONTENT_CALENDAR.md هر سری هست؛ مهم‌ترین‌ها: تاریخ تولید و انتشار را فقط کاربر تعیین می‌کند؛ هر کار بیرونی (انتشار، آپلود) پیش از اجرا با کاربر تأیید می‌شود؛ بعد از هر تولید و انتشار، تقویم محتوا به‌روز می‌شود. قاعدهٔ اسکریپت ضبط: هر متنی که انسان باید جلوی دوربین یا میکروفن بخواند، برای هر نفر جدا در \`<پوشهٔ کد>/recording/<نام>.md\` طبق \`Series 2/templates/RECORDING_SHEET_TEMPLATE.md\` نوشته می‌شود و خودکار در بخش «اسکریپت‌های ضبط» داشبورد می‌آید؛ طرح کامل توالی و تدوین در \`script_fa.md\` می‌ماند. قاعدهٔ OpenMontage: اگر نصب است، در کارهای تولیدی (ویدیو، ریل، نسخهٔ یوتیوب یا تلویزیون، پرسش و پاسخ) اسکیل \`openmontage\` را بار کن، پایپ‌لاین مناسبش را از \`~/Developer/OpenMontage/pipeline_defs/\` انتخاب کن و در استوری‌بورد بنویس کدام مرحله با کدام ابزار OpenMontage انجام می‌شود؛ دستورها را فقط با \`~/.claude/skills/openmontage/scripts/om-env.sh\` اجرا کن. قواعد پروژه و حافظه بر AGENT_GUIDE آن مقدم‌اند و هر تولید پولی برآورد هزینه و تأیید من را لازم دارد: \`Series 2/PRODUCTION_WORKFLOW.md\` → «OpenMontage».`

function collabLine(list) {
  const all = parseCollaborators(readText(FILES.collaborators))
  const picked = (Array.isArray(list) ? list : []).map(u => all.find(c => c.username === u)).filter(Boolean)
  if (picked.length > 5) throw new Error('حداکثر ۵ کولب (سقف API)')
  return picked.length
    ? `کولب‌ها (انتخاب من در داشبورد، در \`collaborators\` انتشار): ${picked.map(c => `${c.nick} (\`${c.username}\`)`).join('، ')}.`
    : 'کولب: هیچ (انتخاب من در داشبورد).'
}

// ——— logos ———
const LOGOS = config.logos.items
const LOGO_DEFAULTS = config.logos.defaults
const logosLine = ids => {
  const picked = LOGOS.filter(l => (ids ?? []).includes(l.id))
  return picked.length
    ? `لوگوها (انتخاب من در داشبورد؛ فقط همین‌ها، در کاور، کارت پایانی و هر جا قاعدهٔ لوگو می‌گوید): ${picked.map(l => `${l.label} (\`${l.path}\`)`).join('، ')}.`
    : 'لوگو: هیچ (انتخاب من در داشبورد).'
}

const SLUG = s => String(s).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 30)
const IDEA_INBOX = path.join(ROOT, 'Series 2', 'ideas', '_incoming')
const kindOfFile = f => {
  const e = path.extname(f).toLowerCase()
  if (['.mp4', '.mov', '.m4v', '.webm', '.mkv', '.avi'].includes(e)) return 'ویدیو'
  if (['.mp3', '.wav', '.m4a', '.aac', '.flac', '.ogg'].includes(e)) return 'صدا'
  if (['.srt', '.vtt'].includes(e)) return 'زیرنویس'
  if (['.jpg', '.jpeg', '.png', '.webp', '.gif', '.heic'].includes(e)) return 'تصویر'
  if (['.txt', '.md', '.pdf', '.docx', '.doc', '.rtf', '.json', '.csv'].includes(e)) return 'متن/سند'
  return 'فایل'
}
/** The files the owner attached in the advisor drawer: uploaded copies under ideas/_incoming, or originals picked in Finder. */
const filesLine = (files, picked) => {
  const ok = (Array.isArray(files) ? files : []).map(f => path.resolve(String(f)))
    .filter(f => (f.startsWith(IDEA_INBOX + path.sep) || picked.has(f)) && fs.existsSync(f))
  if (!ok.length) return ''
  return `\n\nفایل‌هایی که پیوست کردم (به‌عنوان فوتیج یا رفرنس):\n${ok.map(f => `- [${kindOfFile(f)}] ${f}`).join('\n')}
همه را بررسی کن پیش از پیشنهاد: تصویر و متن و SRT را با Read بخوان (PDF و Word را با ابزار مناسب)؛ ویدیو و صدا را با ElevenLabs STT رونویسی کن و از ویدیو چند فریم نمونه با ffmpeg بگیر و ببین. در پیشنهادت برای هر فایل بگو کجا و چطور استفاده می‌شود (فوتیج مستقیم، کلیپ، رفرنس سبک، منبع متن) یا چرا نه. وقتی پوشهٔ ایده را ساختی، همه را در \`refs/\` آن کپی کن (فایل‌های انتخاب‌شده از Finder فقط کپی شوند، اصلشان دست نخورد؛ نسخه‌های _incoming را پس از کپی پاک کن).`
}

/** Where a code's recordings go: its folder, or the folder it will get. */
function recordingsDir(code, series) {
  const row = buildData().rows.find(r => r.code === code && (!series || r.series === series))
  const folder = row?.folder ?? `${(row?.series ?? series) === 's2' ? 'Series 1' : 'Series 2'}/${String(code).toLowerCase().replace(/[^a-z0-9_-]/g, '')}`
  return path.join(ROOT, folder, 'recordings')
}

const recordingsLine = (recs, code, series) => {
  const dir = recordingsDir(code, series)
  const ok = (Array.isArray(recs) ? recs : [])
    .map(r => ({ path: path.resolve(String(r.path ?? '')), note: String(r.note ?? '').trim().slice(0, 200) }))
    .filter(r => (r.path.startsWith(dir + path.sep) || picked.has(r.path)) && fs.existsSync(r.path))
  if (!ok.length) return ''
  return `ضبط‌های واقعی که من و همکارانم گرفته‌ایم (فوتیج اصلی این ویدیو؛ از داشبورد):
${ok.map(r => `- [${kindOfFile(r.path)}] ${r.path}${r.note ? ` — ${r.note}` : ''}`).join('\n')}
اول همه را بررسی کن (مدت، کیفیت تصویر و صدا، رونویسی با ElevenLabs STT و تطبیق با اسکریپت تأییدشده) و پیش از تدوین، گزارش کوتاه بده که کدام بخش هر ضبط استفاده می‌شود و چه چیزی کم است یا باید دوباره ضبط شود. با گوینده‌ها هیچ ویرایش مولد/لیپ‌سینک انجام نده؛ صدای ضبط‌شده طبق قاعدهٔ بهبود صدا (VEED Clean Audio ← Lava-SR) و رنگ طبق LUTهای برند. فایل‌های انتخاب‌شده از Finder را در \`recordings/\` پوشهٔ همین کد کپی کن و اصلشان را دست نزن.
`
}

const storyboardLine = on => on
  ? `\nاستوری‌بورد مصور هم بساز (تیک من در داشبورد): هر صحنه یک قاب (تصویرها با سرویس تصویر وصل‌شده، طبق قاعدهٔ ابزارها)، و یک برگهٔ جمع‌بندی PNG. مسیر برگه و قاب‌ها را در progress.json زیر "images" بگذار تا در داشبورد دیده شوند.`
  : ''

/** A project may ship its own second-reader script; without it the draft is simply reread once. */
const SOL_SCRIPT = 'Series 2/tools/sol_polish.sh'
const hasSol = () => fs.existsSync(path.join(ROOT, SOL_SCRIPT))
const solLine = what => hasSol()
  ? `\n**بهبود متن (قاعدهٔ ثابت):** وقتی ${what} را نوشتی، پیش از نشان دادن به من \`zsh "${SOL_SCRIPT}" <پوشه>\` را اجرا کن و تغییرها را با قواعد پروژه چک کن.`
  : `\n**بازخوانی متن:** وقتی ${what} را نوشتی، پیش از نشان دادن به من یک بار با چشم ویراستار از نو بخوان و بهترش کن (بدون تغییر واقعیت‌ها).`

// ——— production skills (checkboxes in the production window; dashboard/production-skills.json) ———
const SKILL_ROOTS = [path.join(os.homedir(), '.claude', 'skills'), path.join(os.homedir(), '.claude', 'plugins'), path.join(APP, 'skills')]
const skillPathCache = new Map()
function skillPath(dirName) {
  if (skillPathCache.has(dirName)) return skillPathCache.get(dirName)
  let found = null
  // An installed copy wins; otherwise the one bundled with the dashboard.
  const direct = [SKILL_ROOTS[0], SKILL_ROOTS[2]].map(root => path.join(root, dirName, 'SKILL.md')).find(p => fs.existsSync(p)) ?? path.join(SKILL_ROOTS[0], dirName, 'SKILL.md')
  if (fs.existsSync(direct)) found = direct
  else {
    // Plugin skills live at …/plugins/**/skills/<dir>/SKILL.md; walk a few levels only.
    const walk = (d, depth) => {
      if (found || depth > 7) return
      let ents = []; try { ents = fs.readdirSync(d, { withFileTypes: true }) } catch { return }
      for (const e of ents) {
        if (!e.isDirectory() || e.name === 'node_modules' || e.name.startsWith('.')) continue
        const p = path.join(d, e.name)
        if (e.name === dirName && path.basename(d) === 'skills' && fs.existsSync(path.join(p, 'SKILL.md'))) { found = path.join(p, 'SKILL.md'); return }
        walk(p, depth + 1)
      }
    }
    walk(SKILL_ROOTS[1], 0)
  }
  skillPathCache.set(dirName, found)
  return found
}
function productionSkills() {
  let cfg = { groups: [] }
  try { cfg = JSON.parse(fs.readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), 'production-skills.json'), 'utf8')) } catch {}
  return { groups: cfg.groups.map(g => ({ label: g.label, skills: g.skills.map(s => ({ ...s, path: skillPath(s.dir ?? s.id.split(':').pop()) })).filter(s => s.path) })).filter(g => g.skills.length) }
}

/** Which tools may make this production's still images (checkboxes in the production window; none = project default). */
const IMAGE_TOOLS = {
  connected: { name: 'سرویس تصویر وصل‌شده', how: `با \`node "${path.join(APP, 'bin', 'media.mjs')}" image\` (پیش از تولید پولی برآورد هزینه)` },
  codex: { name: 'Codex', how: 'با ابزار تصویر خود Codex، یا اگر خودت Codex نیستی با `codex exec`' },
  antigravity: { name: 'Antigravity', how: 'فقط با ابزار تصویر داخلی خود Antigravity یعنی `generate_image` (بدون سرویس پولی)' },
}
function imageToolsLine(ids) {
  const on = Object.keys(IMAGE_TOOLS).filter(k => Array.isArray(ids) && ids.includes(k))
  if (!on.length) return ''
  const off = Object.keys(IMAGE_TOOLS).filter(k => !on.includes(k)).map(k => IMAGE_TOOLS[k].name)
  return `**ابزار ساخت عکس‌های این تولید (تیک من در داشبورد؛ بر قاعدهٔ پیش‌فرض تصویر در PRODUCTION_WORKFLOW.md و GEMINI.md مقدم است):**
${on.map(k => `- ${IMAGE_TOOLS[k].name}: ${IMAGE_TOOLS[k].how}`).join('\n')}
${on.length > 1 ? 'فقط از میان همین‌ها استفاده کن و برای هر عکس مناسب‌ترین را بردار.' : 'همهٔ عکس‌های مولد (فریم‌ها، پس‌زمینه‌ها، کاور و تامبنیل) فقط با همین ساخته شوند.'}${off.length ? ` با ${off.join(' و ')} عکس نساز.` : ''} اگر ابزار تیک‌خورده کار نکرد، خودت سراغ ابزار دیگر نرو؛ بگو و بپرس. در \`IMAGES.md\` کنار هر عکس بنویس با کدام ابزار ساخته شد. این فقط دربارهٔ عکس است؛ ویدیو و صدا طبق قواعد همیشگی.
`
}

/** the owner's own request and his required skills for one production (both optional). */
function productionExtras(body) {
  const lines = []
  const req = String(body.request ?? '').trim().slice(0, 4000)
  if (req) lines.push(`**درخواست‌های خود من برای همین تولید** (نوشته‌شده در داشبورد؛ بر سلیقهٔ پیش‌فرض مقدم است، ولی خط قرمزهای پروژه، قواعد حافظه و تأیید پیش از کار پولی یا بیرونی پابرجاست؛ اگر درخواستی با قاعده‌ای در تضاد بود، پیش از اجرا بپرس):\n${req.split('\n').map(l => `> ${l}`).join('\n')}`)
  const all = productionSkills().groups.flatMap(g => g.skills)
  const picked = (Array.isArray(body.skills) ? body.skills : []).map(id => all.find(s => s.id === id)).filter(s => s && !s.always)
  const INDEX = '`Series 2/SKILLS.md`'
  const guide = `فهرست ${INDEX} (نام، کاربرد کوتاه و مسیر SKILL.md هر اسکیل) را بخوان، اسکیل‌هایی را که به این ویدیو می‌خورند خودت انتخاب و بار کن، و در استوری‌بورد یک خط بنویس کدام را برای کدام بخش به کار بردی. قاعدهٔ «اسکیل‌های ساخت تصویر» و OpenMontage در \`PRODUCTION_WORKFLOW.md\` سر جایش است.`
  const jev = Array.isArray(body.jevSkills) ? body.jevSkills.filter(id => all.some(s => s.id === id)) : null
  if (jev) {
    const added = picked.filter(s => !jev.includes(s.id)).map(s => `\`${s.id}\``), removed = jev.filter(id => !picked.some(s => s.id === id)).map(id => `\`${id}\``)
    lines.push(`**انتخاب اسکیل با Jev:** تیک‌ها را Jev از روی \`Series 2/SKILLBOOK.md\` و اسکریپت این ویدیو پیشنهاد داد${added.length || removed.length ? ` و من ویرایششان کردم (${added.length ? `افزودم: ${added.join('، ')}` : ''}${added.length && removed.length ? '؛ ' : ''}${removed.length ? `برداشتم: ${removed.join('، ')}` : ''})` : ' و من همان را پذیرفتم'}. برای هر اسکیل، بخش همان اسکیل در اسکیل‌بوک را هم بخوان.`)
  }
  if (picked.length) {
    lines.push(`**اسکیل‌های اجباری این تولید (تیک من):** ${picked.map(s => `\`${s.id}\``).join('، ')}. هر کدام را حتماً بارگذاری کن (Skill tool؛ اگر نشناخت، SKILL.md را بخوان: ${picked.map(s => `\`${s.path}\``).join('، ')}) و در تولید واقعاً به کار ببر؛ در استوری‌بورد و progress.json بنویس هر کدام کجای ویدیو به کار رفت. اگر یکی با قاعده‌ای از پروژه (مثلاً تقسیم ابزارها یا هزینه) برخورد داشت، پیش از کنار گذاشتنش از من بپرس.`)
    lines.push(`**بقیهٔ اسکیل‌ها اختیاری‌اند:** ${guide}`)
  } else {
    lines.push(`**اسکیل‌ها:** هیچ اسکیلی را اجباری نکرده‌ام، پس همه اختیاری‌اند: ${guide}`)
  }
  return lines.join('\n') + '\n'
}

/** The last turns of a dashboard chat, quoted for a run brief. */
function chatTail(messages, other) {
  return (Array.isArray(messages) ? messages : []).slice(-12).map(m => `**${m.role === 'user' ? 'صاحب پروژه' : other}:** ${String(m.text ?? '').replace(/^\[زمینهٔ این گفتگو[\s\S]*?\[پایان زمینه\]\s*/, '').slice(0, 3000)}`).join('\n\n')
}

/** Short label for a Telegram post code: IG-<shortcode> or a calendar code. */
function tgLabel() {
  const d = buildData()
  return code => {
    const sc = /^IG-(.+)$/.exec(code)?.[1]
    const row = sc ? d.rows.find(r => r.permalink?.includes(`/${sc}/`)) : d.rows.find(r => r.code === code)
    if (row) return `${row.code} · ${row.topic}`
    const p = sc ? d.posts.find(x => x.permalink?.includes(`/${sc}/`)) : null
    return p?.hookText ? String(p.hookText).slice(0, 100) : ''
  }
}

/** Context the chat model gets for the new-rows dialog. */
function expandContext(codes) {
  const all = buildData().sources
  const picks = (Array.isArray(codes) ? codes : []).map(c => all.find(x => x.code === c)).filter(Boolean)
  return `[زمینهٔ این گفتگو]
صاحب پروژه می‌خواهد با دکمهٔ «ردیف تازه با مدل» چند ردیف تازه به تقویم سری ۲ اضافه کند و پیش از شروع کار با تو هماهنگ می‌کند. تو فقط گفتگو می‌کنی: دربارهٔ زاویه، موضوع، تعداد ردیف، هوک و منبع‌ها پیشنهاد و پرسش بده. کار واقعی را بعداً فرایندی جدا با همین گفتگو انجام می‌دهد؛ چیزی اضافه یا تولید نکن.
${picks.length ? `منبع‌هایی که صاحب پروژه تیک زده:\n${picks.map(x => `- ${x.code} «${x.title}» · ${x.kind || '—'}${x.note && x.note !== '—' ? ` · ${x.note}` : ''} (\`${x.path}\`)`).join('\n')}` : `صاحب پروژه هنوز منبعی تیک نزده؛ یعنی همهٔ منابع \`Series 2/SOURCES.md\`:\n${all.map(x => `- ${x.code} «${x.title}»`).join('\n')}`}
[پایان زمینه]

`
}

function sessionFor(body) {
  const row = body.code ? buildData().rows.find(r => r.code === body.code && (!body.series || r.series === body.series)) : null
  const seriesDir = row?.series === 's2' ? 'Series 1' : 'Series 2'
  switch (body.kind) {
    case 'produce':
      if (!row) throw new Error('ردیف پیدا نشد')
      return {
        title: `تولید ${row.code}: ${row.topic}`.slice(0, 58),
        prompt: `تولید ${row.code} («${row.topic}») را از تقویم ${row.series === 's3' ? 'سری ۲' : 'سری ۱'} شروع کن.
ردیف تقویم — منبع: ${row.source} · زاویه: ${row.angle} · هوک پیشنهادی: ${row.hook} · خانواده: ${row.family || '—'}${row.teaser ? ` · تیزر پایان: ${row.teaser}` : ''}.
در پایان ویدیو، جملهٔ فالو باید به موضوع ویدیوی بعدیِ خط «ترتیب پیشنهادی انتشار» اشاره کند؛ پیش از تأیید متن، ستون تیزر را با همان خط تطبیق بده.
${body.caps ? `سقف هزینهٔ این تولید (تعیین‌شده در داشبورد): fal حداکثر ${body.caps.fal} دلار و Hedra حداکثر ${body.caps.hedra} دلار.\n` : ''}${body.logos ? `${logosLine(body.logos)}\n` : ''}${recordingsLine(body.recordings, row.code, row.series)}${imageToolsLine(body.imageTools)}${productionExtras(body)}طبق \`${seriesDir}/PRODUCTION_WORKFLOW.md\` و قواعد \`${seriesDir}/CONTENT_CALENDAR.md\` پیش برو.${row.series === 's3' && !row.sol ? solLine('اسکریپت (یا اگر پیش‌نویس هست، همان script_fa.md)') : ''} **قاعدهٔ یک تأیید:** در کل این کار فقط یک بار از من تأیید بگیر: همهٔ تصمیم‌ها را در یک پیام تجمیع کن (متن نهایی و هوک، برآورد هزینهٔ پولی، طرح تولید و اسکیل‌ها، لوگوها، و هر کار بیرونی که بعداً لازم است مثل آپلود سرور رسانه) و stage را question بگذار. بعد از «تأیید» من بی‌توقف تا ساخت نسخهٔ نهایی پیش برو و QC کن. بعد stage را review بگذار و ویدیو را نشان بده: بازبینی نهایی ویدیو با خود من است و آپلود سرور رسانه فقط بعد از تأیید من در همین مرحله انجام می‌شود (این تنها توقف دوم است). فقط اگر چیزی بیرون از همان پیام پیش آمد (خرج بیش از برآورد یا سقف، تغییر متن، واقعیت تازه) دوباره بپرس. بعد از تولید، تقویم را به‌روز کن (تاریخ تولید همان روز واقعی).`,
      }
    case 'publish':
      if (!row) throw new Error('ردیف پیدا نشد')
      return {
        title: `انتشار ${row.code}: ${row.topic}`.slice(0, 58),
        prompt: `${row.code} («${row.topic}») را در اینستاگرام منتشر کن.
${collabLine(body.collaborators)}
فایل، کاور و کپشن در \`${row.folder ?? seriesDir}\` (UPLOAD_METADATA.md) و لینک‌های سرور رسانهی ردیف در یادداشت‌های تقویم است.
**قاعدهٔ یک تأیید:** در کل این کار فقط یک بار از من تأیید بگیر، و آن یک کلیک من روی کارت «انتشار ریل اینستاگرام + پست تلگرام» در «منتظر تأیید تو» است. در گفتگو «تأیید» نخواه: خلاصهٔ کامل (فایل، کاور، کپشن، کولب‌ها، برچسب AI، زمان) را در پیامت بنویس و در همان نوبت فراخوان انتشار را بزن تا کارت بیاید. آن کلیک پست تلگرام با همان video_url و caption را هم پوشش می‌دهد (کارت دوم نمی‌آید). بعد از انتشار: تقویم (تاریخ واقعی، شناسهٔ پست، تیک)، خط «ترتیب پیشنهادی انتشار» را طبق قواعد به‌روز کن. بلافاصله بعد از انتشار، بدون پرسیدن دوباره، همان ویدیو (لینک سرور رسانه) را با همان کپشنی که در اینستاگرام رفت و با \`ig_media_id\` همان پست، با MCP تلگرام پروژه (\`telegram_post\`) به کانال تلگرام بفرست؛ تأیید انتشار اینستاگرام همین را هم پوشش می‌دهد. (اگر جا بماند، سرور ۲۰ دقیقه بعد خودش نسخهٔ اینستاگرام را می‌فرستد.) اگر من زمان دیگری برای انتشار گفتم، با \`instagram_schedule_reel\` روی سرور زمان‌بندی کن؛ تلگرام خودش بعد از آن می‌رود.`,
      }
    case 'snapshot-ig':
      return {
        title: 'اسنپ‌شات تازهٔ اینستاگرام',
        prompt: 'یک اسنپ‌شات تازهٔ اینستاگرام بگیر و ثبت کن، دقیقاً طبق `Series 1/INSTAGRAM_ANALYSIS_RUNBOOK.md` (raw، posts.csv بدون ردیف تکراری، account.csv، گزارش در reports/، و تجربه‌های تازه در DECISIONS.md). در پایان خلاصهٔ کوتاه بده.',
      }
    case 'snapshot-yt':
      return {
        title: 'اسنپ‌شات تازهٔ یوتیوب',
        prompt: 'یک اسنپ‌شات تازهٔ یوتیوب بگیر و مثل اسنپ‌شات‌های قبلی در `Series 1/analytics/youtube/` ثبت کن (raw/<تاریخ>/، videos.csv، channel.csv و گزارش در reports/). در پایان خلاصهٔ کوتاه بده.',
      }
    case 'weekly':
      return {
        title: 'مرور هفتگی اینستاگرام و یوتیوب',
        prompt: 'مرور هفتگی اینستاگرام و یوتیوب را طبق بند ۳.ب `Series 1/INSTAGRAM_ANALYSIS_RUNBOOK.md` انجام بده: فقط الگوهایی که دست‌کم ۳ پست در عمر برابر نشانش می‌دهند. پیشنهاد تغییر قاعده فقط پیشنهاد است و با تأیید من اعمال می‌شود.',
      }
    case 'expand': {
      const all = buildData().sources
      const codes = Array.isArray(body.sources) ? body.sources.map(String) : body.source?.code ? [body.source.code] : []
      const picks = codes.map(c => all.find(x => x.code === c)).filter(Boolean)
      const talk = chatTail(body.messages, 'مدل')
      const EXPAND_DRAFT = `\nموضوع و زاویهٔ هر ردیف را خودت انتخاب می‌کنی. بعد از اضافه شدن ردیف‌ها، برای هر ردیف تازه پیش‌نویس \`script_fa.md\` را در پوشهٔ کد خودش (\`Series 2/<کد کوچک>/\`) بنویس، به سبک اسکریپت‌های موجود (جملهٔ اول با پیش‌آزمون، جدول متن، منبع و راستی‌آزمایی، تیزر پایان).${solLine('هر script_fa.md')} **تولید نکن.**`
      const srcLine = picks.length
        ? `فقط از این منبع‌ها (انتخاب من در داشبورد) چند ردیف تازه برای تقویم سری ۲ پیشنهاد بده:\n${picks.map(x => `- ${x.code} «${x.title}» (\`${x.path}\`)${x.kind ? ` · ${x.kind}` : ''}${x.note && x.note !== '—' ? ` · ${x.note}` : ''}`).join('\n')}\n`
        : 'با نگاه به همهٔ منابع `Series 2/SOURCES.md` و نتایج اسنپ‌شات‌ها، چند ردیف تازه برای تقویم سری ۲ پیشنهاد بده.\n'
      return {
        title: picks.length === 1 ? `ردیف تازه از «${picks[0].title}»`.slice(0, 58) : picks.length ? `ردیف تازه از ${picks.map(x => x.code).join('، ')}`.slice(0, 58) : 'ردیف‌های تازه برای تقویم',
        prompt: `${srcLine}قواعد همان تقویم: زاویهٔ غیرتکراری نسبت به ردیف‌های موجود، هوک، خانواده، سقف برداشت از هر منبع.${talk ? `\n\nپیش از شروع با مدل گفتگو کردم؛ خواسته‌ها و جمع‌بندی همین گفتگو بر انتخاب پیش‌فرض تو مقدم است (خط قرمزهای پروژه سر جایش):\n\n${talk}\n` : ''}
فقط پیشنهاد بده؛ بعد از تأیید من به جدول \`Series 2/CONTENT_CALENDAR.md\` اضافه کن و اگر لازم شد خط «ترتیب پیشنهادی انتشار» را هم به‌روز کن.${EXPAND_DRAFT}`,
      }
    }
    case 'yt-upload': {
      const item = buildData().landscape.find(x => x.key === body.key)
      if (!item) throw new Error('نسخهٔ افقی پیدا نشد')
      const label = item.kind === 'tv' ? item.code : `${item.code} (YouTube)`
      const when = body.privacy === 'scheduled' ? `خصوصی بارگذاری کن و برای ${body.publishAt} (UTC) زمان‌بندی کن` : body.privacy === 'unlisted' ? 'به صورت unlisted بارگذاری کن' : 'بلافاصله عمومی منتشر کن'
      return {
        title: `یوتیوب: ${item.kind === 'tv' ? 'نسخهٔ تلویزیون' : 'نسخهٔ یوتیوب'} ${item.code}`.slice(0, 58),
        prompt: `فایل \`${item.file}\` (${item.kind === 'tv' ? 'نسخهٔ تلویزیونی' : 'نسخهٔ یوتیوب'} ${item.code}، «${item.topic}») را **بدون هیچ تغییری** روی یوتیوب بگذار: ${when}.
عنوان، توضیحات و تگ‌ها را به همان سبک بارگذاری‌های قبلی نسخه‌های تلویزیونی بنویس (جدول یوتیوب در \`Series 1/tv/DELIVERY.md\` و \`UPLOAD_METADATA.md\` همان کد؛ دسته و زبان طبق قواعد پروژه). پیش از بارگذاری، عنوان و توضیحات را برای تأیید من بیاور (stage: question).
بعد از بارگذاری: شناسه را در جدول یوتیوب \`Series 1/tv/DELIVERY.md\` با برچسب «${label}» ثبت کن تا داشبورد نشانش دهد، و در UPLOAD_METADATA.md همان کد هم بنویس.`,
      }
    }
    case 'convert': {
      if (!row) throw new Error('ردیف پیدا نشد')
      const isTv = body.target === 'tv'
      const out = `${row.folder ?? seriesDir}/${isTv ? 'tv' : 'youtube'}`
      return {
        title: `نسخهٔ ${isTv ? 'تلویزیون' : 'یوتیوب'} ${row.code}: ${row.topic}`.slice(0, 58),
        prompt: `از نسخهٔ اینستاگرام ${row.code} («${row.topic}»، پوشهٔ \`${row.folder ?? '?'}\`) یک نسخهٔ افقی ۱۶:۹ (۱۹۲۰×۱۰۸۰) برای ${isTv ? 'برنامهٔ تلویزیونی' : 'یوتیوب'} بساز و در \`${out}/\` بگذار.
${logosLine(body.logos)}
${body.caps ? `سقف هزینهٔ fal: ${body.caps.fal} دلار؛ Hedra: ${body.caps.hedra} دلار.\n` : ''}روش: صحنه‌ها را برای قاب افقی دوباره بچین (نه فقط حاشیهٔ سیاه یا بزرگ‌نمایی)؛ از تجربه‌های \`Series 1/tv/DELIVERY.md\` استفاده کن. متن‌ها داخل حاشیهٔ امن ۵٪.
${isTv
  ? 'قواعد تلویزیون: زیر ۳ دقیقه، بدون هوک و تیزر، کارت پایانی فقط نوشتاری (دنبال کنید: حساب‌های پروژه، طبق قواعد پروژه)، بدون کاور، صدا EBU R128 −23 LUFS و اوج ≤ −1 dBTP (طبق قواعد مسترینگ پروژه).'
  : 'قواعد یوتیوب: هوک بماند، کارت پایانی با دعوت به سابسکرایب، صدا −14 LUFS، یک کاور ۱۶:۹ هم بساز. آپلود روی یوتیوب جزو این کار نیست؛ فقط اگر بعداً گفتم.'}
وقتی نسخه آماده شد، stage را review بگذار و ویدیو را نشان بده تا اصلاح بگویم؛ بعد از تأیید من روی سرور رسانه آپلود کن و لینک را ثبت کن.`,
      }
    }
    case 'qa-next':
      return {
        title: 'طراحی پرسش و پاسخ بعدی',
        prompt: `پرسش و پاسخ بعدی را طراحی کن (نتایج پرسش و پاسخ‌های قبلی را در \`Series 1/analytics/posts.csv\` ببین).
${body.text ? `راهنمای من: ${body.text}\n` : ''}پیشنهادت: موضوع و چرا الان (از تقویم، منابع \`Series 2/SOURCES.md\` و نتایج اسنپ‌شات‌ها)، چه کسی می‌پرسد و چه کسی جواب می‌دهد، هوک، و **اسکریپت کامل دیالوگ** (سؤال‌ها و جواب‌ها با ارجاع صفحه به سند)، و سناریوی صحنه‌به‌صحنه (کجا B-roll، کجا کارت متن). ضبط واقعی است، پس متن باید طبیعی و گفتاری باشد.${solLine('script_fa.md و qa_sheet_fa.md')}${storyboardLine(body.storyboard)}${filesLine(body.files, picked)}${signals.briefSection()}
پیش‌نویس را در \`Series 2/ideas/qa-next/\` بنویس: \`script_fa.md\` (طرح کامل) و **جدا از آن** \`qa_sheet_fa.md\`، برگهٔ ضبط پرسش‌ها و پاسخ‌ها دقیقاً به قالب \`Series 2/templates/QA_SHEET_TEMPLATE.md\`. بعد stage را question بگذار و برای تأیید من خلاصه کن. بعد از تأیید: یک ردیف تازه به جدول \`Series 2/CONTENT_CALENDAR.md\` اضافه کن (کد بعدی QA، تاریخ‌ها «—»، تیک‌ها خالی) و پوشه را به نام کد تغییر بده. **تولید نکن**؛ تولید را خودم هر وقت خواستم از داشبورد شروع می‌کنم.`,
      }
    case 'idea': {
      const fmt = { dialogue: 'دیالوگ (دو یا چند نفر)', monologue: 'مونولوگ (یک گوینده)' }[body.format] ?? 'قالب را خودت پیشنهاد بده (دیالوگ یا مونولوگ)'
      return {
        title: `ایدهٔ تازه: ${String(body.text ?? '').slice(0, 40)}`,
        prompt: `یک ایدهٔ موردی تازه دارم:
«${body.text ?? ''}»
قالب: ${fmt}.
برایش پیشنهاد بده: زاویه (و چرا با ردیف‌های موجود تقویم تکراری نیست)، منبع و ارجاع دقیق اگر به سندی برمی‌گردد، هوک (نوع هوک هم)، خانوادهٔ طراحی، **اسکریپت کامل** و سناریوی صحنه‌به‌صحنه.${solLine('script_fa.md')}${storyboardLine(body.storyboard)}${filesLine(body.files, picked)}${signals.briefSection()}
پیش‌نویس را در \`Series 2/ideas/${SLUG(body.text) || 'idea'}-${Date.now().toString(36)}/\` بنویس (script_fa.md). بعد stage را question بگذار و برای تأیید من خلاصه کن. بعد از تأیید: ردیف تازه به \`Series 2/CONTENT_CALENDAR.md\` اضافه کن (کد مناسب، تاریخ‌ها «—»، تیک‌ها خالی) و پوشه را به نام کد تغییر بده. **تولید نکن**؛ هر وقت خواستم از داشبورد شروعش می‌کنم.`,
      }
    }
    case 'polish': {
      if (!row?.folder) throw new Error('این ردیف هنوز پوشه و پیش‌نویس ندارد')
      return {
        title: `بهبود متن ${row.code}`.slice(0, 58),
        prompt: `متن ${row.code} («${row.topic}»، پوشهٔ \`${row.folder}\`) را بهتر کن.${solLine('متن')}
هر تغییری را که به فکت، عدد، نقل‌قول، صفحهٔ منبع یا مرز صادقانه می‌خورد برگردان، و در پایان خلاصهٔ تغییرها را به من نشان بده (stage را question بگذار). تولید نکن.`,
      }
    }
    case 'apply-chat': {
      const tail = (body.messages ?? []).slice(-8).map(m => `**${m.role === 'user' ? 'صاحب پروژه' : 'مشاور'}:** ${String(m.text).slice(0, 3000)}`).join('\n\n')
      return {
        title: 'اعمال جمع‌بندی گفتگو در استراتژی',
        prompt: `از گفتگوی داشبورد دربارهٔ استراتژی و دانش، این جمع‌بندی بیرون آمد:\n\n${tail}\n\nتغییرهای پیشنهادی را برای \`Series 1/INSTAGRAM_STRATEGY.md\` و/یا \`Series 1/INSTAGRAM_KNOWLEDGE.md\` (و در صورت لزوم DECISIONS.md) به شکل diff کوتاه پیشنهاد بده و فقط بعد از تأیید من اعمال کن.`,
      }
    }
    default:
      throw new Error(`نوع درخواست ناشناخته: ${body.kind}`)
  }
}

function enqueue(job) {
  const id = `${Date.now()}-${randomUUID().slice(0, 8)}`
  const record = { id, createdAt: new Date().toISOString(), ...job }
  const claimed = path.join(QUEUE, 'claimed', `${id}.json`)
  fs.writeFileSync(claimed, JSON.stringify(record))
  // The result file is watched: writing it pushes the answer to the page.
  answerChat(record).then(out => {
    fs.writeFileSync(path.join(QUEUE, 'results', `${id}.json`), JSON.stringify({ id, at: new Date().toISOString(), type: record.type, ...out }))
    fs.rmSync(claimed, { force: true })
  })
  return id
}

// Questions left open by a restart are answered with an error instead of waiting for ever.
for (const f of fs.readdirSync(path.join(QUEUE, 'claimed'))) {
  const id = f.replace(/\.json$/, '')
  if (!fs.existsSync(path.join(QUEUE, 'results', f))) fs.writeFileSync(path.join(QUEUE, 'results', f), JSON.stringify({ id, at: new Date().toISOString(), type: 'chat', ok: false, error: 'the server restarted before the model answered; ask again' }))
  fs.rmSync(path.join(QUEUE, 'claimed', f), { force: true })
}

// ——— live updates ———

const clients = new Set()
const send = (event, data) => {
  for (const res of clients) res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`)
}
let timer = null
const changed = () => {
  clearTimeout(timer)
  timer = setTimeout(() => send('changed', { at: Date.now() }), 400)
}
for (const rel of [...YT_SCHEDULE_FILES, FILES.calS3, FILES.calS2, FILES.sources, FILES.collaborators, FILES.posts, FILES.account, FILES.yt, FILES.ytChannel]) {
  try { fs.watch(path.join(ROOT, rel), changed) } catch {}
}
for (const rel of [FILES.reports, FILES.ytReports]) {
  try { fs.watch(path.join(ROOT, rel), changed) } catch {}
}
try {
  fs.watch(path.join(ROOT, 'Series 2'), { recursive: true }, (_, file) => {
    if (file && /(^|\/)(recording\/[^/]+\.md|qa_sheet[^/]*\.md|cast\.json)$/.test(String(file).replaceAll('\\', '/'))) changed()
  })
} catch {}
fs.watch(path.join(QUEUE, 'results'), (_, file) => {
  if (!file?.endsWith('.json')) return
  setTimeout(() => {
    try {
      const r = JSON.parse(fs.readFileSync(path.join(QUEUE, 'results', file), 'utf8'))
      if (fs.existsSync(path.join(QUEUE, 'intake', `${r.id}.json`))) return finishIntake(r)
      send('result', r)
    } catch {}
  }, 80)
})

// ——— source intake ———

const picked = new Set()
const INBOX = path.join(ROOT, 'reference', '_inbox')

function finishIntake(r) {
  const recFile = path.join(QUEUE, 'intake', `${r.id}.json`)
  const doneFile = path.join(QUEUE, 'intake', `${r.id}.done.json`)
  if (fs.existsSync(doneFile)) return
  const rec = JSON.parse(fs.readFileSync(recFile, 'utf8'))
  let out
  try {
    if (!r.ok) throw new Error(r.error ?? 'مدل جواب نداد')
    const meta = parseAnswer(r.text)
    out = { id: r.id, ok: true, ...fileSource(meta, rec.files, rec.link), summary: meta.summary ?? '' }
  } catch (err) {
    out = { id: r.id, ok: false, error: String(err?.message ?? err), files: rec.files.map(f => path.basename(f)) }
  }
  fs.writeFileSync(doneFile, JSON.stringify(out))
  send('intake', out)
}

// Intakes answered while the server was down.
for (const f of fs.readdirSync(path.join(QUEUE, 'intake'))) {
  const id = f.replace(/\.json$/, '')
  if (f.endsWith('.done.json') || !fs.existsSync(path.join(QUEUE, 'results', f))) continue
  try { finishIntake(JSON.parse(fs.readFileSync(path.join(QUEUE, 'results', f), 'utf8'))) } catch {}
  void id
}

async function startIntake(body) {
  const files = (Array.isArray(body.files) ? body.files : []).map(String)
  for (const f of files) {
    const full = path.resolve(f)
    if (!(full.startsWith(INBOX + path.sep) || picked.has(full)) || !fs.existsSync(full)) throw new Error(`فایل پذیرفته نشد: ${path.basename(f)}`)
  }
  const link = /^https?:\/\//.test(String(body.link ?? '').trim()) ? String(body.link).trim() : ''
  if (!files.length && !link) throw new Error('فایل یا لینکی نیامد')
  const { text } = await intakePrompt(files, link, String(body.hint ?? '').slice(0, 500))
  const id = enqueue({ type: 'chat', purpose: 'source-intake', model: resolveModel('source-intake', body.model), messages: [{ role: 'user', text }] })
  fs.writeFileSync(path.join(QUEUE, 'intake', `${id}.json`), JSON.stringify({ id, files, link, at: new Date().toISOString() }))
  return id
}
// Safety net for what the watchers miss (editors that replace files, new media in code folders):
// once a minute rebuild the data here and tell the pages to reload only if it really differs.
// It used to reload every open tab every minute (~1 MB of JSON and a full re-render) for nothing.
let dataSig = null
const sigOf = d => { const { loadedAt, ...rest } = d; void loadedAt; return createHash('sha1').update(JSON.stringify(rest)).digest('hex') }
setInterval(() => {
  try {
    const d = buildData()
    const sig = sigOf(d) + sigOf(todayView(d))
    if (dataSig !== null && sig !== dataSig) changed()
    dataSig = sig
  } catch { changed() }
}, 60_000)
let runsSig = ''
function pushRuns() {
  const runs = listRuns()
  const sig = JSON.stringify(runs.map(r => [r.id, r.state, r.progress?.percent, r.progress?.step, r.progress?.stage, r.activity.length, r.lastText.length]))
  if (sig !== runsSig) { runsSig = sig; send('runs', runs) }
}
setInterval(pushRuns, 1500)
// Publish gate (gate.mjs): pending approvals from Antigravity runs, pushed live; queued notes delivered.
let gateSig = ''
const gateList = () => listRequests().map(r => ({ ...r, label: labelOf(r) }))
function pushGate() {
  const list = gateList()
  const sig = list.map(r => r.hash).join(',')
  if (sig !== gateSig) { gateSig = sig; send('gate', list) }
}
setInterval(() => { try { pushGate() } catch {} }, 2000)
setInterval(() => { try { flushGateNotes() } catch {} }, 10_000)
// Weekly archive (archive.mjs): hourly backup to Drive, Saturday delete list, delete only after the owner's yes.
startArchive(() => buildData().rows.filter(r => r.status === 'published').map(r => r.code))
let archiveSig = ''
setInterval(() => {
  try {
    const a = archiveStatus()
    const sig = JSON.stringify([a.proposal?.id, a.proposal?.state, a.running?.cmd, a.last?.backupAt])
    if (sig !== archiveSig) { archiveSig = sig; send('archive', a) }
  } catch {}
}, 3000)
setInterval(() => { try { resumeLimited() } catch {} }, 30_000)
setInterval(() => { try { resumeExternal() } catch {} }, 15_000)

// Real spend of capped runs, each charged only for its own jobs (meter.mjs). Crossing a cap pauses the run
// until the person raises it or stops.
let isMetering = false
setInterval(async () => {
  if (isMetering) return
  isMetering = true
  try {
    const runs = listRuns()
    const targets = runs.filter(r => r.caps && ['running', 'external'].includes(r.state) && !r.closed)
    const spent = targets.length ? await spendOf(targets, runs, RUNS) : new Map()
    for (const { id } of targets) {
      const run = getRun(id), now = spent.get(id)
      if (!run?.caps) continue
      const spend = { fal: now.fal ?? run.spend?.fal ?? null, hedra: now.hedra ?? run.spend?.hedra ?? null, at: new Date().toISOString() }
      const hit = spend.fal > run.caps.fal ? 'fal' : spend.hedra > run.caps.hedra ? 'hedra' : null
      const isStopping = hit && run.state === 'running'
      updateRun(id, { spend, ...(isStopping ? { capHit: hit } : {}) })
      if (isStopping) signalRun(id, 'pause')
    }
  } catch (err) {
    console.error('spend meter:', err)
  } finally {
    isMetering = false
    pushRuns()
  }
}, 40_000)

// ——— http ———

const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp',
  '.mp4': 'video/mp4', '.mov': 'video/quicktime', '.webm': 'video/webm', '.md': 'text/plain; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8', '.json': 'application/json', '.mp3': 'audio/mpeg', '.wav': 'audio/wav',
}

const json = (res, code, body) => {
  res.writeHead(code, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' })
  res.end(JSON.stringify(body))
}

const readBody = (req, max = 2e6) =>
  new Promise((ok, fail) => {
    let s = ''
    req.on('data', c => { s += c; if (s.length > max) req.destroy() })
    req.on('end', () => { try { ok(s ? JSON.parse(s) : {}) } catch (e) { fail(e) } })
  })

function serveFile(req, res, full) {
  const stat = fs.statSync(full)
  const type = MIME[path.extname(full).toLowerCase()] ?? 'application/octet-stream'
  const range = req.headers.range?.match(/bytes=(\d*)-(\d*)/)
  if (range && stat.size > 0) {
    const start = range[1] ? Number(range[1]) : 0
    const end = range[2] ? Math.min(Number(range[2]), stat.size - 1) : stat.size - 1
    res.writeHead(206, { 'content-type': type, 'content-range': `bytes ${start}-${end}/${stat.size}`, 'accept-ranges': 'bytes', 'content-length': end - start + 1 })
    pipeFile(fs.createReadStream(full, { start, end }), res, full)
    return
  }
  // Still revalidated every time (no-cache), but an unchanged file now answers 304 instead of resending it.
  const etag = `W/"${stat.size.toString(16)}-${Math.floor(stat.mtimeMs).toString(16)}"`
  if (req.headers['if-none-match'] === etag) {
    res.writeHead(304, { etag, 'cache-control': 'no-cache' })
    return res.end()
  }
  res.writeHead(200, { 'content-type': type, 'content-length': stat.size, 'accept-ranges': 'bytes', 'cache-control': 'no-cache', etag })
  pipeFile(fs.createReadStream(full), res, full)
}

// A file iCloud has offloaded can fail to read from this background agent (EDEADLK, errno 11).
// Without this handler the error crashed the whole server, and launchd restarted it in a loop.
function pipeFile(stream, res, full) {
  stream.on('error', err => {
    console.error(`read failed: ${full}: ${err.code ?? err.message}`)
    if (!res.headersSent) { res.writeHead(503, { 'content-type': 'text/plain; charset=utf-8' }); res.end('file not available locally (iCloud)') }
    else res.destroy()
  })
  stream.pipe(res)
}

// iPad over Tailscale: `tailscale serve` proxies here and sets Tailscale-User-Login itself (it strips a client's own copy).
// Exact hosts and logins only, from remote-access.json; no file = local only.
const REMOTE = (() => {
  try { return JSON.parse(fs.readFileSync(path.join(import.meta.dirname, 'remote-access.json'), 'utf8')) } catch { return { hosts: [], logins: [] } }
})()
const remoteAllowed = req => REMOTE.hosts.includes(req.headers.host) && REMOTE.logins.includes(req.headers['tailscale-user-login'])

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://localhost:${PORT}`)
  // Runs here have no permission prompts, so only this page may reach the API, not any site open in the browser.
  const { host, origin } = req.headers
  if ((host !== `localhost:${PORT}` && host !== `127.0.0.1:${PORT}` && !remoteAllowed(req)) || (origin !== undefined && origin !== `http://${host}`)) return json(res, 403, { error: 'refused' })
  if (req.method === 'HEAD') req.method = 'GET'
  setUiLang(/(?:^|;\s*)studio_lang=(en|fa)\b/.exec(req.headers.cookie ?? '')?.[1])
  try {
    if (url.pathname.startsWith('/api/signals/')) {
      const sub = url.pathname.slice('/api/signals/'.length)
      if (req.method === 'GET' && sub === 'status') return json(res, 200, signals.status())
      if (req.method === 'GET' && sub === 'comments') return json(res, 200, signals.readComments())
      if (req.method === 'GET' && sub === 'peers') return json(res, 200, signals.readPeers())
      if (req.method === 'GET' && sub === 'trends') return json(res, 200, signals.readTrends())
      if (req.method === 'GET' && sub === 'config') return json(res, 200, signals.loadConfig())
      if (req.method === 'PUT' && sub === 'config') {
        const body = await readBody(req)
        try { return json(res, 200, signals.saveConfig(body)) } catch (err) { return json(res, 400, { error: String(err.message ?? err) }) }
      }
      if (req.method === 'GET' && sub === 'estimate') {
        try { return json(res, 200, await signals.estimate(url.searchParams.get('kind') ?? 'all')) } catch (err) { return json(res, 400, { error: String(err.message ?? err) }) }
      }
      if (req.method === 'POST' && sub === 'refresh') {
        const body = await readBody(req)
        try { if (!signals.startRefresh(String(body.kind ?? 'all'))) return json(res, 409, { error: 'a refresh is already running' }) } catch (err) { return json(res, 400, { error: String(err.message ?? err) }) }
        return json(res, 202, { started: true })
      }
    }
    if (req.method === 'GET' && url.pathname === '/api/data') return json(res, 200, buildData())
    if (req.method === 'GET' && url.pathname === '/api/today') return json(res, 200, todayView(buildData()))
    if (req.method === 'GET' && url.pathname === '/api/runs/history') return json(res, 200, runHistory(url.searchParams.get('q') ?? '', url.searchParams.get('limit') ?? 200))
    if (req.method === 'POST' && url.pathname === '/api/runs/cleanup') {
      const body = await readBody(req)
      try {
        const out = await cleanupRuns({ olderThanDays: body.olderThanDays, dryRun: body.dryRun })
        if (out.removed) pushRuns()
        return json(res, 200, out)
      } catch (err) { return json(res, 400, { error: String(err.message ?? err) }) }
    }
    if (req.method === 'GET' && url.pathname === '/api/detail') {
      const d = buildDetail(url.searchParams.get('code') ?? '', url.searchParams.get('series'))
      return d ? json(res, 200, d) : json(res, 404, { error: 'not found' })
    }
    if (req.method === 'GET' && url.pathname === '/api/report') {
      const kind = url.searchParams.get('kind') === 'yt' ? FILES.ytReports : FILES.reports
      const name = path.basename(url.searchParams.get('name') ?? '')
      return json(res, 200, { name, text: readText(`${kind}/${name}.md`) })
    }
    if (req.method === 'GET' && url.pathname === '/api/media') {
      const full = safePath(url.searchParams.get('path') ?? '')
      return serveFile(req, res, full)
    }
    if (req.method === 'GET' && url.pathname === '/api/result') {
      const id = path.basename(url.searchParams.get('id') ?? '')
      const f = path.join(QUEUE, 'results', `${id}.json`)
      if (fs.existsSync(f)) return json(res, 200, JSON.parse(fs.readFileSync(f, 'utf8')))
      const isClaimed = fs.existsSync(path.join(QUEUE, 'claimed', `${id}.json`))
      return json(res, 202, { id, state: isClaimed ? 'running' : 'pending' })
    }
    if (req.method === 'GET' && url.pathname === '/api/events') {
      res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store', connection: 'keep-alive' })
      res.write(`event: hello\ndata: ${JSON.stringify({ build: BUILD })}\n\n`)
      clients.add(res)
      const ping = setInterval(() => res.write(': ping\n\n'), 20_000)
      req.on('close', () => { clearInterval(ping); clients.delete(res) })
      return
    }
    if (req.method === 'POST' && url.pathname === '/api/action') {
      const body = await readBody(req)
      // Spend caps only mean something for the services that are measured.
      if (!connections.secretOf('fal') && !connections.secretOf('hedra')) body.caps = null
      const s = sessionFor(body)
      try {
        const caps = body.caps && Number.isFinite(+body.caps.fal) && Number.isFinite(+body.caps.hedra) ? { fal: +body.caps.fal, hedra: +body.caps.hedra } : null
        const run = startRun({ kind: body.kind, code: body.code ?? null, series: body.series ?? null, title: s.title, prompt: s.prompt, caps, model: resolveModel(body.kind, body.model) })
        if (caps) falBalance().then(f => typeof f.balance === 'number' && updateRun(run.id, { baseline: { fal: f.balance, at: run.startedAt } }))
        pushRuns()
        return json(res, 200, { run })
      } catch (err) {
        return json(res, 409, { error: String(err.message ?? err) })
      }
    }
    if (url.pathname.startsWith('/api/setup')) return await setupRoutes(req, res, url)
    if (url.pathname.startsWith('/api/connections') || url.pathname === '/oauth/google') return await connectionRoutes(req, res, url)
    if (url.pathname === '/api/models') {
      if (req.method === 'GET') return json(res, 200, getModels())
      if (req.method === 'POST') {
        const body = await readBody(req)
        try { return json(res, 200, body.reset ? resetModels() : setModel(String(body.key ?? ''), String(body.model ?? ''))) }
        catch (err) { return json(res, 400, { error: String(err.message ?? err) }) }
      }
    }
    if (req.method === 'GET' && url.pathname === '/api/runner') return json(res, 200, { ...authStatus(), antigravity: antigravityReady() })
    if (req.method === 'GET' && url.pathname === '/api/gate') return json(res, 200, gateList())
    if (req.method === 'GET' && url.pathname === '/api/archive') return json(res, 200, archiveStatus())
    const am = url.pathname.match(/^\/api\/archive\/(approve|skip)$/)
    if (req.method === 'POST' && am) {
      const b = await readBody(req)
      try { const r = am[1] === 'approve' ? approveArchive(String(b.id ?? '')) : skipArchive(String(b.id ?? '')); archiveSig = ''; return json(res, 200, r) }
      catch (err) { return json(res, 409, { error: String(err.message ?? err) }) }
    }
    const gm = url.pathname.match(/^\/api\/gate\/([0-9a-f]{32})\/(approve|reject)$/)
    if (req.method === 'POST' && gm) {
      const b = await readBody(req)
      try { const r = decide(gm[1], gm[2] === 'approve', String(b.note ?? '').slice(0, 1000)); gateSig = ''; pushGate(); pushRuns(); return json(res, 200, r) }
      catch (err) { return json(res, 409, { error: String(err.message ?? err) }) }
    }
    if (req.method === 'GET' && url.pathname === '/api/logos') return json(res, 200, { logos: LOGOS, defaults: LOGO_DEFAULTS })
    if (req.method === 'GET' && url.pathname === '/api/production-skills') return json(res, 200, productionSkills())
    if (req.method === 'POST' && url.pathname === '/api/production-skills/jev') {
      const body = await readBody(req)
      const row = buildData().rows.find(r => r.code === body.code && (!body.series || r.series === body.series))
      if (!row) return json(res, 404, { error: 'ردیف پیدا نشد' })
      try { return json(res, 200, await pickSkills(row, productionSkills().groups.flatMap(g => g.skills))) }
      catch (err) { return json(res, err.code === 'daily_cap' ? 402 : 502, { error: String(err.message ?? err), code: err.code ?? null }) }
    }
    if (req.method === 'GET' && url.pathname === '/api/usage') return json(res, 200, await usageSnapshot(listRuns()))
    if (req.method === 'GET' && url.pathname === '/api/runs') return json(res, 200, listRuns())
    const rm = url.pathname.match(/^\/api\/runs\/([\w-]+)(?:\/(reply|pause|resume|stop|close|caps|attach|auto-on|auto-off))?$/)
    if (rm) {
      try {
        if (req.method === 'GET' && !rm[2]) { const r = getRun(rm[1]); return r ? json(res, 200, r) : json(res, 404, { error: 'not found' }) }
        if (req.method === 'POST' && rm[2] === 'attach') {
          const b = await readBody(req, 30e6)
          const ext = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp', 'image/gif': 'gif' }[b.type] ?? 'png'
          const adir = path.join(RUNS, path.basename(rm[1]), 'attachments')
          fs.mkdirSync(adir, { recursive: true })
          const file = path.join(adir, `${Date.now()}-${String(b.name ?? 'clip').replace(/\.\w+$/, '').replace(/[^\w.-]/g, '').slice(0, 40) || 'clip'}.${ext}`)
          fs.writeFileSync(file, Buffer.from(String(b.data ?? ''), 'base64'))
          return json(res, 200, { path: file, rel: path.relative(ROOT, file) })
        }
        if (req.method === 'POST' && rm[2] === 'reply') {
          const b = await readBody(req)
          const shots = (Array.isArray(b.attachments) ? b.attachments : []).map(f => path.resolve(String(f))).filter(f => (f.startsWith(RUNS + path.sep) || f.startsWith(IDEA_INBOX + path.sep) || picked.has(f)) && fs.existsSync(f))
          let text = String(b.text ?? '').trim() || (shots.length ? 'به این تصویر(ها) نگاه کن.' : 'ادامه بده')
          if (shots.length) text += `\n\nفایل‌هایی که پیوست کردم (تصویر و متن را با Read ببین؛ ویدیو و صدا را با STT و فریم نمونه؛ مربوط به پیام بالا هستند):\n${shots.map(f => `- ${f}`).join('\n')}`
          const r = replyRun(rm[1], text, isModel(b.model) ? b.model : null); pushRuns(); return json(res, 200, r)
        }
        if (req.method === 'POST' && rm[2] === 'caps') {
          const b = await readBody(req)
          const r = updateRun(rm[1], run => ({ caps: { fal: +b.fal, hedra: +b.hedra }, capHit: null }))
          pushRuns(); return json(res, 200, r)
        }
        if (req.method === 'POST' && rm[2]) { const r = signalRun(rm[1], rm[2]); pushRuns(); return json(res, 200, r) }
      } catch (err) {
        return json(res, 400, { error: String(err.message ?? err) })
      }
    }
    if (req.method === 'POST' && url.pathname === '/api/chat') {
      const body = await readBody(req)
      const raw = (body.messages ?? []).slice(-20)
      let messages = raw.map(m => ({ role: m.role === 'assistant' ? 'assistant' : 'user', text: String(m.text ?? '') }))
      if (body.purpose === 'telegram') {
        // Newest messages first get the attachment budget, so the file the owner just gave is never the one cut.
        const budget = { left: 80_000 }
        const out = []
        for (let i = raw.length - 1; i >= 0; i--) out[i] = { ...messages[i], text: await telegram.expandMessage({ ...raw[i], role: messages[i].role }, budget) }
        messages = out
      }
      if (messages[0] && (body.purpose === 'telegram' || body.purpose === 'expand')) {
        const ctx = body.purpose === 'telegram' ? telegram.chatContext(await telegram.overview(tgLabel())) : expandContext(body.sources)
        messages[0] = { ...messages[0], text: ctx + messages[0].text }
      }
      const id = enqueue({ type: 'chat', model: resolveModel('chat', body.model), messages })
      return json(res, 200, { id })
    }
    if (req.method === 'GET' && url.pathname === '/api/telegram') {
      try { return json(res, 200, await telegram.overview(tgLabel())) } catch (err) { return json(res, 500, { error: String(err.message ?? err) }) }
    }
    if (req.method === 'POST' && url.pathname === '/api/telegram/upload') {
      try { return json(res, 200, await telegram.saveUpload(req, url.searchParams.get('name'))) } catch (err) { return json(res, 400, { error: String(err.message ?? err) }) }
    }
    if (req.method === 'POST' && url.pathname === '/api/telegram/link') {
      const body = await readBody(req)
      try { return json(res, 200, await telegram.addLink(String(body.url ?? ''))) } catch (err) { return json(res, 400, { error: String(err.message ?? err) }) }
    }
    if (req.method === 'POST' && url.pathname === '/api/telegram/action') {
      const body = await readBody(req)
      try { return json(res, 200, await telegram.runAction(body)) } catch (err) { return json(res, 400, { error: String(err.message ?? err) }) }
    }
    if (req.method === 'POST' && url.pathname === '/api/cast') {
      const body = await readBody(req)
      try { setCastName(String(body.path ?? ''), String(body.role ?? ''), body.name) } catch (err) { return json(res, 400, { error: err.message }) }
      changed()
      return json(res, 200, { ok: true })
    }
    if (req.method === 'POST' && url.pathname === '/api/recordings/archive') {
      const body = await readBody(req)
      try { setArchived(body.video, body.archived !== false) } catch (err) { return json(res, 400, { error: err.message }) }
      changed()
      return json(res, 200, { ok: true })
    }
    if (req.method === 'POST' && url.pathname === '/api/open') {
      const body = await readBody(req)
      openPath(safePath(body.path ?? ''))
      return json(res, 200, { ok: true })
    }
    if (url.pathname === '/api/production/recordings') {
      const code = url.searchParams.get('code') ?? '', series = url.searchParams.get('series')
      const dir = recordingsDir(code, series)
      if (req.method === 'POST') {
        const name = path.basename(String(url.searchParams.get('name') ?? 'recording')) || 'recording'
        fs.mkdirSync(dir, { recursive: true })
        const full = path.join(dir, name)
        await new Promise((ok, fail) => { const out = fs.createWriteStream(full); req.pipe(out); out.on('finish', ok); out.on('error', fail); req.on('error', fail) })
        return json(res, 200, { path: full, name, size: fs.statSync(full).size, kind: kindOfFile(full) })
      }
      let names = []
      try { names = fs.readdirSync(dir).filter(n => !n.startsWith('.')) } catch {}
      return json(res, 200, names.map(n => { const f = path.join(dir, n); return { path: f, name: n, size: fs.statSync(f).size, kind: kindOfFile(f) } }))
    }
    if (req.method === 'POST' && url.pathname === '/api/production/pick') {
      const paths = await pickFiles()
      for (const p of paths) picked.add(path.resolve(p))
      return json(res, 200, { files: paths.map(p => ({ path: p, name: path.basename(p), size: fs.existsSync(p) ? fs.statSync(p).size : 0, kind: kindOfFile(p), picked: true })) })
    }
    if (req.method === 'POST' && url.pathname === '/api/ideas/upload') {
      const batch = String(url.searchParams.get('batch') ?? '').replace(/[^\w-]/g, '').slice(0, 40) || String(Date.now())
      const name = path.basename(String(url.searchParams.get('name') ?? 'file')) || 'file'
      const dir = path.join(IDEA_INBOX, batch)
      fs.mkdirSync(dir, { recursive: true })
      const full = path.join(dir, name)
      await new Promise((ok, fail) => { const out = fs.createWriteStream(full); req.pipe(out); out.on('finish', ok); out.on('error', fail); req.on('error', fail) })
      return json(res, 200, { path: full, name, size: fs.statSync(full).size, kind: kindOfFile(full) })
    }
    if (req.method === 'POST' && url.pathname === '/api/ideas/pick') {
      const paths = await pickFiles()
      for (const p of paths) picked.add(path.resolve(p))
      return json(res, 200, { files: paths.map(p => ({ path: p, name: path.basename(p), size: fs.existsSync(p) ? fs.statSync(p).size : 0, kind: kindOfFile(p) })) })
    }
    if (req.method === 'POST' && url.pathname === '/api/sources/upload') {
      const full = await saveUpload(req, url.searchParams.get('batch') ?? '', url.searchParams.get('name') ?? '')
      return json(res, 200, { path: full, name: path.basename(full) })
    }
    if (req.method === 'POST' && url.pathname === '/api/sources/pick') {
      const paths = await pickFiles()
      for (const p of paths) picked.add(path.resolve(p))
      return json(res, 200, { files: paths.map(p => ({ path: p, name: path.basename(p), size: fs.existsSync(p) ? fs.statSync(p).size : 0 })) })
    }
    if (req.method === 'POST' && url.pathname === '/api/sources/intake') {
      const id = await startIntake(await readBody(req))
      return json(res, 200, { id })
    }
    if (req.method === 'GET' && url.pathname === '/api/sources/intake') {
      const id = path.basename(url.searchParams.get('id') ?? '')
      const done = path.join(QUEUE, 'intake', `${id}.done.json`)
      if (fs.existsSync(done)) return json(res, 200, JSON.parse(fs.readFileSync(done, 'utf8')))
      return json(res, 202, { id, state: fs.existsSync(path.join(QUEUE, 'claimed', `${id}.json`)) ? 'running' : 'pending' })
    }
    if (req.method === 'GET' && url.pathname === '/api/collaborators') {
      return json(res, 200, parseCollaborators(readText(FILES.collaborators)))
    }
    if (req.method === 'POST' && url.pathname === '/api/collaborators') {
      const body = await readBody(req)
      try {
        fs.writeFileSync(path.join(ROOT, FILES.collaborators), insertCollaborator(readText(FILES.collaborators), body))
      } catch (err) {
        return json(res, 400, { error: String(err.message ?? err) })
      }
      return json(res, 200, parseCollaborators(readText(FILES.collaborators)))
    }
    if (req.method === 'GET' && url.pathname === '/api/sources/impact') {
      try { return json(res, 200, sourceImpact(url.searchParams.get('code') ?? '')) }
      catch (err) { return json(res, 400, { error: String(err.message ?? err) }) }
    }
    if (req.method === 'POST' && url.pathname === '/api/sources/delete') {
      const body = await readBody(req)
      try { return json(res, 200, await deleteSource(String(body.code ?? ''), body.trash === true)) }
      catch (err) { return json(res, 400, { error: String(err.message ?? err) }) }
    }
    if (req.method === 'POST' && url.pathname === '/api/sources/category') {
      const body = await readBody(req)
      try { const r = moveToCategory(body.codes, body.category); changed(); return json(res, 200, r) }
      catch (err) { return json(res, 400, { error: String(err.message ?? err) }) }
    }
    if (req.method === 'POST' && url.pathname === '/api/sources/auto-category') {
      try { const r = await autoCategorize(); changed(); return json(res, 200, r) }
      catch (err) { return json(res, 400, { error: String(err.message ?? err) }) }
    }
    if (req.method === 'POST' && url.pathname === '/api/sources') {
      const s = await readBody(req)
      if (!String(s.title ?? '').trim() || !String(s.path ?? '').trim()) return json(res, 400, { error: 'عنوان و مسیر لازم است' })
      const full = path.join(ROOT, FILES.sources)
      fs.writeFileSync(full, insertSource(readText(FILES.sources), s))
      return json(res, 200, { ok: true })
    }
    if (req.method === 'GET') {
      const rel = url.pathname === '/' ? 'index.html' : url.pathname.slice(1)
      const full = path.resolve(PUBLIC, rel)
      if (!full.startsWith(PUBLIC) || !fs.existsSync(full)) return json(res, 404, { error: 'not found' })
      return serveFile(req, res, full)
    }
    json(res, 405, { error: 'method' })
  } catch (err) {
    json(res, 500, { error: String(err?.message ?? err) })
  }
})

// ——— connections ———
async function connectionRoutes(req, res, url) {
  const fail = (code, err) => json(res, code, { error: String(err.message ?? err) })
  if (url.pathname === '/oauth/google') {
    if (req.method !== 'GET') return fail(405, 'method')
    try {
      await connections.oauthFinish(url.searchParams)
      return res.writeHead(303, { location: '/#connections' }).end()
    } catch (err) {
      return fail(400, err)
    }
  }
  const [, , , id, action] = url.pathname.split('/')
  try {
    if (req.method === 'GET' && !id) return json(res, 200, connections.overview())
    if (req.method === 'GET' && id === 'voices') return json(res, 200, await voices())
    if (req.method === 'DELETE' && id) { connections.remove(id); return json(res, 200, connections.overview()) }
    if (req.method !== 'POST' || !id) return fail(405, 'method')
    const body = await readBody(req)
    if (id === 'routes' && action) { connections.setRoute(action, body); return json(res, 200, connections.overview()) }
    if (!action) {
      const saved = connections.configure(id, body.fields ?? {}, body.type)
      pushRuns()
      return json(res, 200, { id: saved, ...connections.overview() })
    }
    if (action === 'test') return json(res, 200, { ...(await connections.test(id)), ...connections.overview() })
    if (action === 'enable') { connections.enable(id); return json(res, 200, connections.overview()) }
    if (action === 'login') { connections.cliLogin(id); return json(res, 200, { started: true }) }
    if (action === 'authorize') return json(res, 200, { url: connections.oauthStart(id, `http://127.0.0.1:${PORT}`) })
    return fail(404, 'not found')
  } catch (err) {
    return fail(400, err)
  }
}

/** The "Start here" card: what is ready, installing tools and the sample video. */
async function setupRoutes(req, res, url) {
  try {
    if (req.method === 'GET' && url.pathname === '/api/setup') return json(res, 200, setupStatus())
    if (req.method !== 'POST') return json(res, 405, { error: 'method' })
    if (url.pathname === '/api/setup/install') install(String((await readBody(req)).tool ?? ''))
    else if (url.pathname === '/api/setup/sample') makeSample()
    else return json(res, 404, { error: 'not found' })
    return json(res, 200, setupStatus())
  } catch (err) {
    return json(res, 400, { error: String(err.message ?? err) })
  }
}

server.on('error', err => {
  if (err.code !== 'EADDRINUSE') throw err
  console.error(`Port ${PORT} is already in use: the dashboard may already be running at http://localhost:${PORT}. Set PORT to use another one.`)
  process.exit(1)
})
server.listen(PORT, '127.0.0.1', () => {
  console.log(`Creator Studio dashboard on http://localhost:${PORT}`)
  // A first start lands on the setup steps.
  if (process.argv.includes('--open')) openPath(`http://localhost:${PORT}/${connections.route('voice') && connections.availableModels().length ? '' : '#connections'}`)
})
