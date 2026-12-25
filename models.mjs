// Which model does which dashboard job. The list is whatever is connected right now (connections.mjs):
// Claude Code, Codex, Antigravity or any language model API. Choices are kept in model-settings.json.
import fs from 'node:fs'
import path from 'node:path'
import { APP, config, getUiLang } from './config.mjs'
import { availableModels, secretOf } from './connections.mjs'

const FILE = process.env.STUDIO_MODELS ?? path.join(APP, 'model-settings.json')

// `direct` jobs are answered by the server itself (chat, reading a source), which Antigravity cannot do.
export const TASKS = [
  { key: 'produce', group: 'ساخت محتوا', label: '▶ تولید ویدیو', hint: 'اسکریپت، استوری‌بورد، ساخت و اصلاح' },
  { key: 'convert', group: 'ساخت محتوا', label: '📺 نسخهٔ افقی', hint: 'تبدیل ویدیوی آماده به قاب افقی' },
  { key: 'expand', group: 'تعریف محتوا', label: '🧩 ردیف تازهٔ تقویم', hint: 'پیشنهاد موضوع از منابع' },
  { key: 'idea', group: 'تعریف محتوا', label: '💡 ایدهٔ موردی', hint: 'زاویه، هوک و پیش‌نویس اسکریپت' },
  { key: 'polish', group: 'تعریف محتوا', label: '✍️ بهبود متن', hint: 'خواندن دوباره و بهتر کردن متن' },
  { key: 'qa-next', group: 'تعریف محتوا', label: '🎙 پرسش و پاسخ بعدی', hint: 'طراحی پرسش‌ها و پاسخ‌ها' },
  { key: 'publish', group: 'انتشار', label: '🚀 انتشار اینستاگرام', hint: 'کپشن، کولب و انتشار پس از تأیید تو' },
  { key: 'yt-upload', group: 'انتشار', label: '▶️ آپلود یوتیوب', hint: 'عنوان، توضیحات و آپلود پس از تأیید تو' },
  { key: 'snapshot-ig', group: 'تحلیل', label: '📸 اسنپ‌شات اینستاگرام', hint: 'گرفتن آمار و ثبت در فایل‌ها' },
  { key: 'snapshot-yt', group: 'تحلیل', label: '📺 اسنپ‌شات یوتیوب', hint: 'گرفتن آمار و ثبت در فایل‌ها' },
  { key: 'weekly', group: 'تحلیل', label: '🧭 مرور هفتگی', hint: 'تحلیل نتایج و پیشنهاد' },
  { key: 'chat', group: 'مشاور و منابع', label: '💬 گفتگو با مشاور', hint: 'هر پیام گفتگوی استراتژی', direct: true },
  { key: 'apply-chat', group: 'مشاور و منابع', label: '✅ اعمال جمع‌بندی گفتگو', hint: 'نوشتن تغییرها در استراتژی و دانش' },
  { key: 'source-intake', group: 'مشاور و منابع', label: '📂 شناسایی منبع تازه', hint: 'تعیین کد، عنوان و سرفصل‌ها', direct: true },
  { key: 'categorize', group: 'مشاور و منابع', label: '🏷 دسته‌بندی منابع', hint: 'گذاشتن منبع‌ها در دسته‌ها', direct: true },
]

const AG_IDS = ['neon', 'hydrogen', 'helium']

/** A model that is listed now, or what its id says about it (a run may outlive its connection). */
export function modelInfo(id) {
  if (!id) return null
  const found = availableModels().find(m => m.id === id)
  if (found) return found
  const [provider, ...rest] = String(id).split(':')
  if (rest.length) {
    const model = rest.join(':')
    return provider === 'codex' ? { id, engine: 'codex', provider, model: model === 'default' ? '' : model } : { id, engine: 'api', provider, model }
  }
  return AG_IDS.includes(id) ? { id, engine: 'antigravity', provider: 'antigravity', model: id } : { id, engine: 'claude', provider: 'claude-code', model: id }
}
export const engineOf = id => modelInfo(id)?.engine ?? 'claude'
export const isModel = id => availableModels().some(m => m.id === id)

const fits = (task, model) => !!model && !(task?.direct && model.engine === 'antigravity')
export const allowedFor = (key, id) => fits(TASKS.find(t => t.key === key), availableModels().find(m => m.id === id))

const saved = () => {
  try { return JSON.parse(fs.readFileSync(FILE, 'utf8')) } catch { return {} }
}

/** The default: the person's choice, else `defaultModel` of studio.config.json, else Sonnet, else the first. */
function defaultOf(models, settings, task) {
  const pool = models.filter(m => fits(task, m))
  return (pool.find(m => m.id === settings._default) ?? pool.find(m => m.id === config.defaultModel)
    ?? pool.find(m => m.id === 'claude-sonnet-5-6') ?? pool[0])?.id ?? null
}

export function getModels() {
  const models = availableModels()
  const s = saved()
  return {
    models,
    defaultModel: defaultOf(models, s),
    services: { fal: !!secretOf('fal'), hedra: !!secretOf('hedra') },
    tasks: TASKS.map(t => ({ ...t, model: fits(t, models.find(m => m.id === s[t.key])) ? s[t.key] : defaultOf(models, s, t), isSet: !!s[t.key] })),
  }
}

export function setModel(key, model) {
  if (key !== '_default' && !TASKS.some(t => t.key === key)) throw new Error(`Unknown job: ${key}`)
  const next = saved()
  if (!model) delete next[key]
  else if (!(key === '_default' ? isModel(model) : allowedFor(key, model))) {
    throw new Error(getUiLang() === 'en' ? 'That model is not connected, or cannot do this job.' : 'این مدل وصل نیست یا برای این کار مناسب نیست.')
  } else next[key] = model
  fs.writeFileSync(FILE, `${JSON.stringify(next, null, 2)}\n`)
  return getModels()
}

export function resetModels() {
  fs.rmSync(FILE, { force: true })
  return getModels()
}

/** A one-time choice beats the saved default, which beats the built-in one. */
export const resolveModel = (key, once) => {
  if (allowedFor(key, once)) return once
  return getModels().tasks.find(t => t.key === key)?.model ?? null
}
