// Source intake: files dropped on the page or picked in Finder become a source.
// The model (through the Claude Code bridge's chat job) names it: code, title, kind, note, folder;
// this module then files it under reference/<folder>/, writes a README there and adds the SOURCES.md row.
import fs from 'node:fs'
import path from 'node:path'
import { execFile } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { FILES, ROOT, cleanCategory, insertSource, parseCalendar, parseSources, readText, removeSource, safePath } from './lib.mjs'

const INBOX = path.join(ROOT, 'reference', '_inbox')
const TEXT_EXT = ['.srt', '.vtt', '.txt', '.md']

const run = (cmd, args, timeout = 20000) =>
  new Promise(ok => execFile(cmd, args, { timeout, maxBuffer: 8e6 }, (err, stdout) => ok(err ? '' : String(stdout))))

/** Saves one uploaded body stream under reference/_inbox/<batch>/<name>. */
export function saveUpload(req, batch, name) {
  const safeBatch = String(batch).replace(/[^\w-]/g, '').slice(0, 40) || String(Date.now())
  const safeName = path.basename(String(name)).replace(/[/\\]/g, '_') || 'file'
  const dir = path.join(INBOX, safeBatch)
  fs.mkdirSync(dir, { recursive: true })
  const full = path.join(dir, safeName)
  return new Promise((ok, fail) => {
    const out = fs.createWriteStream(full)
    req.pipe(out)
    out.on('finish', () => ok(full))
    out.on('error', fail)
    req.on('error', fail)
  })
}

/** Opens the macOS file chooser and answers the chosen paths (empty when cancelled). */
export async function pickFiles() {
  const script = [
    'tell application "System Events" to activate',
    'tell application "System Events" to set fs to choose file with prompt "منبع تازه برای Creator Studio" with multiple selections allowed',
    'set out to ""',
    'repeat with f in fs',
    'set out to out & POSIX path of f & linefeed',
    'end repeat',
    'return out',
  ]
  const out = await run('osascript', script.flatMap(l => ['-e', l]), 600000)
  return out.split('\n').map(s => s.trim()).filter(Boolean)
}

function srtText(raw) {
  return raw
    .split(/\r?\n/)
    .filter(l => l.trim() && !/^\d+$/.test(l.trim()) && !/-->/.test(l))
    .join(' ')
}

/** Timestamped digest of a subtitle file: one line per ~3 minutes. */
function srtDigest(raw, chars = 260) {
  const blocks = [...raw.matchAll(/(\d\d):(\d\d):(\d\d)[,.]\d+ --> .*?\r?\n([\s\S]*?)(?:\r?\n\r?\n|$)/g)]
  const by = new Map()
  for (const b of blocks) {
    const min = Number(b[1]) * 60 + Number(b[2])
    const k = Math.floor(min / 3) * 3
    by.set(k, `${by.get(k) ?? ''} ${b[4].replace(/\s+/g, ' ')}`)
  }
  return [...by.entries()].map(([m, t]) => `[${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}] ${t.trim().slice(0, chars)}`).join('\n')
}

async function describeFile(full) {
  const ext = path.extname(full).toLowerCase()
  const stat = fs.statSync(full)
  const d = { name: path.basename(full), ext, sizeMB: +(stat.size / 1e6).toFixed(1) }
  if (['.mp4', '.mov', '.webm', '.mkv', '.m4a', '.mp3', '.wav'].includes(ext)) {
    const probe = await run('ffprobe', ['-v', 'error', '-show_entries', 'format=duration:stream=codec_type,width,height', '-of', 'json', full])
    try {
      const j = JSON.parse(probe)
      d.durationMin = +(Number(j.format?.duration ?? 0) / 60).toFixed(1)
      const v = j.streams?.find(s => s.codec_type === 'video')
      if (v) d.resolution = `${v.width}x${v.height}`
    } catch {}
  } else if (ext === '.srt' || ext === '.vtt') {
    const raw = fs.readFileSync(full, 'utf8')
    d.sample = srtDigest(raw).slice(0, 9000)
    d.words = srtText(raw).split(/\s+/).length
  } else if (TEXT_EXT.includes(ext)) {
    d.sample = fs.readFileSync(full, 'utf8').slice(0, 7000)
  } else if (ext === '.pdf') {
    d.sample = (await run('pdftotext', ['-l', '6', '-layout', full, '-'])).replace(/[ \t]+/g, ' ').slice(0, 7000)
    const info = await run('pdfinfo', [full])
    d.pages = Number(info.match(/Pages:\s+(\d+)/)?.[1]) || undefined
  } else if (ext === '.docx') {
    d.sample = (await run('textutil', ['-convert', 'txt', '-stdout', full])).slice(0, 7000)
  }
  return d
}

/** The question the model answers, asking for JSON only. */
export async function intakePrompt(files, link, hint = '') {
  const described = await Promise.all(files.map(describeFile))
  const sources = parseSources(readText(FILES.sources))
  const rows = [...parseCalendar(readText(FILES.calS3), 's3'), ...parseCalendar(readText(FILES.calS2), 's2')]
  const used = [...new Set([...sources.map(s => s.code), ...rows.map(r => r.code.replace(/\d.*$/, ''))])].filter(Boolean)
  const folders = fs.readdirSync(path.join(ROOT, 'reference')).filter(n => !n.startsWith('.') && !n.startsWith('_'))
  return {
    described,
    text: `[دستور ویژه از داشبورد — این پیام گفتگو نیست] یک منبع تازه به فهرست منابع تقویم محتوای Creator Studio اضافه می‌شود. مشخصاتش را تعیین کن.

${hint ? `توضیح کاربر (درست فرض کن): ${hint}\n` : ''}${link ? `لینک: ${link}\n` : ''}فایل‌ها (و نمونهٔ متنشان، اگر هست؛ زیرنویس‌ها رونویسی Whisper و پرغلط‌اند):
${JSON.stringify(described, null, 1)}

منابع موجود:
${sources.map(s => `| ${s.code} | ${s.title} | ${s.path} | ${s.kind} | ${s.note} |`).join('\n')}

دسته‌های موجود منابع: ${[...new Set(sources.map(s => s.category).filter(Boolean))].join('، ') || '—'}

کدها و پیشوندهایی که در تقویم یا منابع استفاده شده‌اند (تکرار نکن): ${used.join(', ')}
پوشه‌های موجود در reference/: ${folders.join(', ')}

فقط و فقط یک شیء JSON برگردان، بدون هیچ متن دیگر، با این کلیدها:
{"code": "کد کوتاه لاتین بزرگ، یکتا (مثل P01)", "title": "عنوان فارسی کوتاه و دقیق", "kind": "سند | ویدیو | صوت | متن | مقاله | لینک", "category": "دستهٔ موضوعی: یکی از دسته‌های موجود با همان املا؛ فقط اگر هیچ‌کدام نخورد یک نام فارسی کوتاه و کلی تازه", "note": "یک خط: زبان، گوینده یا ناشر، مدت یا صفحه، نیاز به دوبله، نکتهٔ کاربردی", "folder": "نام پوشهٔ تازه با حروف کوچک لاتین و _", "summary": "۳ تا ۶ جملهٔ فارسی: موضوع، گوینده‌ها، چرا برای تقویم به درد می‌خورد", "topics": [{"at": "mm:ss یا صفحه", "topic": "موضوع کوتاه"}], "files": {"نام فایل اصلی": "نام تازهٔ پیشنهادی مثل conference.mp4 یا whisper_local.srt"}}
اگر گوینده یا تاریخ از روی داده معلوم نیست، حدس نزن؛ بنویس «نامعلوم». فهرست topics فقط وقتی متن داری، حداکثر ۱۲ مورد.`,
  }
}

export function parseAnswer(text) {
  const m = String(text ?? '').match(/\{[\s\S]*\}/)
  if (!m) throw new Error('جواب مدل JSON نبود')
  const j = JSON.parse(m[0])
  for (const k of ['code', 'title', 'folder']) if (!String(j[k] ?? '').trim()) throw new Error(`کلید ${k} در جواب مدل نیست`)
  return j
}

/** Files the source: folder, files (moved from the inbox, copied from elsewhere), README, SOURCES.md row. */
export function fileSource(meta, files, link) {
  const sources = parseSources(readText(FILES.sources))
  let code = String(meta.code).trim().toUpperCase().replace(/[^A-Z0-9-]/g, '')
  if (sources.some(s => s.code.toUpperCase() === code)) code = `${code}-${Date.now() % 1000}`
  let slug = String(meta.folder).toLowerCase().replace(/[^a-z0-9_-]+/g, '_').replace(/^_+|_+$/g, '') || code.toLowerCase()
  let dir = path.join(ROOT, 'reference', slug)
  for (let i = 2; fs.existsSync(dir); i++) dir = path.join(ROOT, 'reference', `${slug}_${i}`)
  slug = path.basename(dir)
  const placed = []
  if (files.length) {
    fs.mkdirSync(dir, { recursive: true })
    for (const f of files) {
      const wanted = path.basename(String(meta.files?.[path.basename(f)] ?? path.basename(f)))
      const target = path.join(dir, wanted || path.basename(f))
      if (f.startsWith(INBOX + path.sep)) fs.renameSync(f, target)
      else fs.copyFileSync(f, target)
      placed.push(path.basename(target))
    }
    try { fs.rmdirSync(path.dirname(files[0])) } catch {}
  }
  const rel = files.length ? `reference/${slug}` : link
  const topics = Array.isArray(meta.topics) && meta.topics.length
    ? `\n## سرفصل‌ها\n${meta.topics.map(t => `- ${t.at ? `\`${t.at}\` ` : ''}${t.topic}`).join('\n')}\n`
    : ''
  if (files.length) {
    fs.writeFileSync(path.join(dir, 'README.md'), `# ${meta.title}

کد منبع: **${code}** · نوع: ${meta.kind ?? '—'} · افزوده‌شده از داشبورد در ${new Date().toISOString().slice(0, 10)}

${meta.summary ?? ''}
${topics}
## فایل‌ها
${placed.map(n => `- \`${n}\``).join('\n')}

${placed.some(n => /\.srt$|\.vtt$/.test(n)) ? '- زیرنویس موجود رونویسی ماشینی است و غلط دارد: فقط برای فهم محتوا و زمان‌بندی. برای نقل‌قول، تکه را برش بزن و با ElevenLabs STT دوباره رونویسی کن.\n' : ''}${placed.some(n => /\.(mp4|mov|webm)$/.test(n)) ? '- کلیپ گوینده واقعی و دست‌نخورده می‌ماند (بدون ویرایش صدا یا لب با AI)؛ اعتبار گوینده و منبع در کپشن.\n' : ''}`)
  }
  const row = { code, title: meta.title, path: rel, kind: meta.kind ?? '—', note: meta.note ?? '—', category: cleanCategory(meta.category) }
  fs.writeFileSync(path.join(ROOT, FILES.sources), insertSource(readText(FILES.sources), row))
  return { ...row, folder: files.length ? `reference/${slug}` : null, placed }
}

// ——— removing a source ———
const isLink = p => /^https?:\/\//.test(p)

function sizeOf(full) {
  const st = fs.lstatSync(full)
  if (!st.isDirectory()) return st.size
  return fs.readdirSync(full).reduce((sum, n) => sum + sizeOf(path.join(full, n)), 0)
}

/** What removing this source would touch. Files can go only when they are this source's alone, under reference/. */
export function sourceImpact(code) {
  const sources = parseSources(readText(FILES.sources))
  const s = sources.find(x => x.code === code)
  if (!s) throw new Error(`منبع ${code} در فهرست نیست`)
  const out = { code, path: s.path, canTrash: false, reason: '', size: 0 }
  if (isLink(s.path)) return { ...out, reason: 'این منبع لینک است و فایلی ندارد.' }
  const rel = s.path.replace(/\/+$/, '')
  const shared = sources.filter(x => x !== s && !isLink(x.path)).filter(x => {
    const p = x.path.replace(/\/+$/, '')
    return p === rel || p.startsWith(`${rel}/`) || rel.startsWith(`${p}/`)
  })
  if (!rel.startsWith('reference/') || rel.startsWith('reference/_inbox') || path.normalize(rel) !== rel) return { ...out, reason: 'فایل‌های بیرون از reference/ از اینجا پاک نمی‌شوند.' }
  if (shared.length) return { ...out, reason: `این مسیر با منبع ${shared.map(x => x.code).join('، ')} مشترک است، پس فایل‌ها می‌مانند.` }
  const full = safePath(rel)
  if (!fs.existsSync(full)) return { ...out, reason: 'فایلی در این مسیر پیدا نشد.' }
  return { ...out, canTrash: true, size: sizeOf(full) }
}

const moveToTrash = rel => new Promise((resolve, reject) => {
  execFile('/usr/bin/trash', [safePath(rel)], err => err ? reject(new Error(`انتقال به سطل زباله نشد: ${err.message}`)) : resolve())
})

/** Files first: if the Trash refuses, the row stays. Every removal is logged, since the project has no git history. */
export async function deleteSource(code, trash) {
  const impact = sourceImpact(code)
  if (trash && !impact.canTrash) throw new Error(impact.reason || 'این فایل‌ها قابل حذف نیستند')
  const rel = impact.path.replace(/\/+$/, '')
  if (trash) await moveToTrash(rel)
  const { md, line } = removeSource(readText(FILES.sources), code)
  fs.writeFileSync(path.join(ROOT, FILES.sources), md)
  fs.appendFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), '.queue', 'removed-sources.jsonl'),
    `${JSON.stringify({ at: new Date().toISOString(), code, line, trashed: trash ? rel : null })}\n`)
  return { code, trashed: trash ? rel : null }
}
