// Which model does which dashboard job. Chat and source intake stay Claude because they answer through the
// Claude Code bridge. Defaults live here; the person's choices in model-settings.json.
// Opus and Sonnet carry their exact version, so the label is always what runs; a new version = a new id and
// label here. Fable and Haiku are CLI aliases (newest model of that tier). Engine "antigravity"
// runs the job on Antigravity (bin/ag-turn.mjs) and spends no Claude tokens; `agModel` is its model id.
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { config } from './config.mjs'

const FILE = path.join(path.dirname(fileURLToPath(import.meta.url)), 'model-settings.json')

// The model a job starts with until you pick another (`defaultModel` in studio.config.json).
const DEFAULT = config.defaultModel || 'claude-sonnet-5-6'

export const MODELS = [
  { id: 'neon', label: 'Neon', hint: 'Antigravity Orchestrator · بدون مصرف توکن Claude', engine: 'antigravity', agModel: 'gemini-pro-orchestrator-neon' },
  { id: 'hydrogen', label: 'Hydrogen', hint: 'Antigravity · Gemini 4 Hydrogen (High) · بدون مصرف توکن Claude', engine: 'antigravity', agModel: 'gemini-4-hydrogen-high' },
  { id: 'helium', label: 'Helium', hint: 'Antigravity · Gemini Helium (High) · بدون مصرف توکن Claude', engine: 'antigravity', agModel: 'gemini-helium-high' },
  { id: 'fable', label: 'Fable', hint: 'قوی‌ترین و گران‌ترین' },
  { id: 'claude-opus-5-6', label: 'Opus 5.6', hint: 'قوی، برای طراحی و نوشتن' },
  { id: 'claude-sonnet-5-6', label: 'Sonnet 5.6', hint: 'متعادل، برای کارهای روزمره' },
  { id: 'haiku', label: 'Haiku', hint: 'ارزان و سریع، برای کارهای ساده' },
].map(m => ({ engine: 'claude', ...m }))

export const TASKS = [
  { key: 'produce', group: 'ساخت محتوا', label: '▶ تولید ویدیو', hint: 'اسکریپت، استوری‌بورد، ساخت و اصلاح', def: DEFAULT },
  { key: 'convert', group: 'ساخت محتوا', label: '📺 نسخهٔ افقی', hint: 'تبدیل ویدیوی آماده به قاب افقی', def: DEFAULT },
  { key: 'expand', group: 'تعریف محتوا', label: '🧩 ردیف تازهٔ تقویم', hint: 'پیشنهاد موضوع از منابع', def: DEFAULT },
  { key: 'idea', group: 'تعریف محتوا', label: '💡 ایدهٔ موردی', hint: 'زاویه، هوک و پیش‌نویس اسکریپت', def: DEFAULT },
  { key: 'polish', group: 'تعریف محتوا', label: '✍️ بهبود متن با Sol 6.2', hint: 'Sol متن را بهتر می‌کند؛ این مدل تغییرها را با قواعد چک می‌کند', def: DEFAULT },
  { key: 'qa-next', group: 'تعریف محتوا', label: '🎙 پرسش و پاسخ بعدی', hint: 'طراحی پرسش‌ها و پاسخ‌ها', def: DEFAULT },
  { key: 'publish', group: 'انتشار', label: '🚀 انتشار اینستاگرام', hint: 'کپشن، کولب و انتشار پس از تأیید تو', def: DEFAULT },
  { key: 'yt-upload', group: 'انتشار', label: '▶️ آپلود یوتیوب', hint: 'عنوان، توضیحات و آپلود پس از تأیید تو', def: DEFAULT },
  { key: 'snapshot-ig', group: 'تحلیل', label: '📸 اسنپ‌شات اینستاگرام', hint: 'گرفتن آمار و ثبت در فایل‌ها', def: DEFAULT },
  { key: 'snapshot-yt', group: 'تحلیل', label: '📺 اسنپ‌شات یوتیوب', hint: 'گرفتن آمار و ثبت در فایل‌ها', def: DEFAULT },
  { key: 'weekly', group: 'تحلیل', label: '🧭 مرور هفتگی', hint: 'تحلیل نتایج و پیشنهاد', def: DEFAULT },
  { key: 'chat', group: 'مشاور و منابع', label: '💬 گفتگو با مشاور', hint: 'هر پیام گفتگوی استراتژی', def: 'claude-opus-5-6', bridge: true },
  { key: 'apply-chat', group: 'مشاور و منابع', label: '✅ اعمال جمع‌بندی گفتگو', hint: 'نوشتن تغییرها در استراتژی و دانش', def: DEFAULT },
  { key: 'source-intake', group: 'مشاور و منابع', label: '📂 شناسایی منبع تازه', hint: 'تعیین کد، عنوان و سرفصل‌ها', def: 'claude-sonnet-5-6', bridge: true },
]

export const isModel = id => MODELS.some(m => m.id === id)
export const modelInfo = id => MODELS.find(m => m.id === id) ?? null
export const engineOf = id => modelInfo(id)?.engine ?? 'claude'
/** Bridge jobs (chat, source intake) answer inside a Claude Code session, so only Claude models fit them. */
export const allowedFor = (key, id) => isModel(id) && !(TASKS.find(t => t.key === key)?.bridge && engineOf(id) !== 'claude')

const saved = () => {
  try { return JSON.parse(fs.readFileSync(FILE, 'utf8')) } catch { return {} }
}

export const getModels = () => {
  const s = saved()
  return { models: MODELS, tasks: TASKS.map(t => ({ ...t, model: allowedFor(t.key, s[t.key]) ? s[t.key] : t.def })) }
}

export function setModel(key, model) {
  if (!TASKS.some(t => t.key === key)) throw new Error(`کار ناشناخته: ${key}`)
  if (!isModel(model)) throw new Error(`مدل ناشناخته: ${model}`)
  if (!allowedFor(key, model)) throw new Error('این کار از راه پل در جلسهٔ Claude اجرا می‌شود؛ فقط مدل‌های Claude')
  fs.writeFileSync(FILE, `${JSON.stringify({ ...saved(), [key]: model }, null, 2)}\n`)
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
