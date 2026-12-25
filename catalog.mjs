// Every service the Connections page knows. Texts come in Persian and English; the page shows the
// language in use. A new OpenAI- or Anthropic-compatible service needs no code: add it on the page.
const t = (fa, en) => ({ fa, en })
const field = (name, label, extra = {}) => ({ name, label, ...extra })
const apiKey = (extra = {}) => field('key', t('کلید API', 'API key'), { secret: true, ...extra })
const baseUrl = def => field('base', t('آدرس پایهٔ API', 'API base URL'), { type: 'url', def })
const models = field('models', t('مدل‌ها (با ویرگول جدا)', 'Models (comma separated)'), { optional: true, type: 'models' })

const llm = (id, name, protocol, base, console, docs, extra = {}) => ({
  id, name, group: 'model', kind: 'llm', protocol, console, docs,
  fields: [apiKey(extra.keyless ? { optional: true } : {}), baseUrl(base), models],
  help: [
    t('از پنل همان سرویس یک کلید API بساز و اینجا بگذار.', 'Create an API key in the provider’s console and paste it here.'),
    t('«ذخیره و آزمایش» فهرست مدل‌ها را می‌گیرد؛ مدل‌هایی را که می‌خواهی تیک بزن.', '“Save and test” fetches the model list; tick the models you want.'),
  ],
  ...extra,
})

export const CATALOG = [
  // ——— agents installed on this computer ———
  {
    id: 'claude-code', name: 'Claude Code', group: 'agent', kind: 'cli', cli: 'claude', fields: [models],
    console: 'https://code.claude.com/docs/en/setup', docs: 'https://code.claude.com/docs/en/headless',
    help: [t('Claude Code را نصب کن و یک بار وارد حساب شو.', 'Install Claude Code and sign in once.'), t('با «ورود» مرورگر باز می‌شود؛ یا در ترمینال: claude auth login', '“Sign in” opens your browser, or run: claude auth login')],
  },
  {
    id: 'codex', name: 'OpenAI Codex (ChatGPT)', group: 'agent', kind: 'cli', cli: 'codex', fields: [models],
    console: 'https://developers.openai.com/codex/cli', docs: 'https://developers.openai.com/codex/auth',
    help: [t('Codex CLI را نصب کن: npm install -g @openai/codex', 'Install Codex CLI: npm install -g @openai/codex'), t('با «ورود» حساب ChatGPT خودت را وصل کن؛ یا در ترمینال: codex login', '“Sign in” connects your ChatGPT account, or run: codex login')],
  },
  {
    id: 'antigravity', name: 'Google Antigravity', group: 'agent', kind: 'app', fields: [], mac: true,
    console: 'https://antigravity.google/', docs: 'https://antigravity.google/docs',
    help: [t('اپ Antigravity را باز کن و وارد حساب Google شو (فعلاً فقط مک).', 'Open the Antigravity app and sign in with Google (macOS only for now).')],
  },

  // ——— language model APIs (run by the built-in agent) ———
  llm('openai', 'OpenAI API', 'responses', 'https://api.openai.com/v1', 'https://platform.openai.com/api-keys', 'https://developers.openai.com/api/docs/quickstart'),
  llm('anthropic', 'Anthropic API', 'anthropic', 'https://api.anthropic.com/v1', 'https://platform.claude.com/settings/keys', 'https://platform.claude.com/docs/en/api/overview'),
  llm('gemini', 'Google Gemini API', 'chat', 'https://generativelanguage.googleapis.com/v1beta/openai', 'https://aistudio.google.com/app/apikey', 'https://ai.google.dev/gemini-api/docs/openai'),
  llm('glm', 'GLM (Z.ai)', 'chat', 'https://api.z.ai/api/paas/v4', 'https://z.ai/manage-apikey/apikey-list', 'https://docs.z.ai/'),
  llm('openrouter', 'OpenRouter', 'chat', 'https://openrouter.ai/api/v1', 'https://openrouter.ai/keys', 'https://openrouter.ai/docs'),
  llm('deepseek', 'DeepSeek', 'chat', 'https://api.deepseek.com', 'https://platform.deepseek.com/api_keys', 'https://api-docs.deepseek.com/'),
  llm('ollama', 'Ollama (local)', 'chat', 'http://127.0.0.1:11434/v1', 'https://ollama.com/download', 'https://docs.ollama.com/openai', {
    keyless: true,
    help: [t('Ollama را اجرا کن و یک مدل با پشتیبانی ابزار (tools) دانلود کن؛ کلید لازم نیست.', 'Run Ollama with a model that supports tools; no key is needed.')],
  }),

  // ——— media ———
  {
    id: 'elevenlabs', name: 'ElevenLabs', group: 'media', caps: ['voice', 'music', 'sfx', 'transcribe'], fields: [apiKey()],
    console: 'https://elevenlabs.io/app/developers/api-keys', docs: 'https://elevenlabs.io/docs/api-reference/authentication',
    help: [t('در Developers → API Keys یک کلید بساز (دسترسی خواندن صداها و تبدیل متن به گفتار).', 'Create a key under Developers → API Keys with voice read and speech access.')],
  },
  {
    id: 'fal', name: 'fal', group: 'media', caps: ['image', 'video', 'music', 'sfx'], fields: [apiKey()],
    console: 'https://fal.ai/dashboard/keys', docs: 'https://fal.ai/docs',
    help: [t('در داشبورد fal یک کلید API بساز. تولید پولی است؛ سقف هزینه را هنگام شروع هر تولید می‌گذاری.', 'Create an API key in the fal dashboard. Generation is paid; you set a cap when you start a production.')],
  },
  {
    id: 'hedra', name: 'Hedra', group: 'media', caps: ['video'], fields: [apiKey()],
    console: 'https://www.hedra.com/develop', docs: 'https://www.hedra.com/docs',
    help: [t('برای لیپ‌سینک: در پلتفرم توسعه‌دهنده یک کلید بساز.', 'For lip sync: create a key on the developer platform.')],
  },

  // ——— publishing and storage ———
  {
    id: 'instagram', name: 'Instagram', group: 'publish', fields: [field('key', t('توکن دسترسی کاربر', 'User access token'), { secret: true })],
    console: 'https://developers.facebook.com/apps/', docs: 'https://developers.facebook.com/docs/instagram-platform/instagram-api-with-instagram-login/',
    help: [t('در developers.facebook.com یک اپ با محصول Instagram بساز و برای حساب حرفه‌ای خودت توکن بگیر.', 'Create a Meta app with the Instagram product and generate a token for your professional account.'), t('دسترسی‌ها: instagram_business_basic و instagram_business_content_publishing', 'Permissions: instagram_business_basic and instagram_business_content_publishing')],
  },
  {
    id: 'youtube', name: 'YouTube', group: 'publish', oauth: true,
    fields: [field('clientId', t('شناسهٔ OAuth (Desktop)', 'Desktop OAuth client ID')), field('clientSecret', t('رمز OAuth', 'Client secret'), { secret: true })],
    console: 'https://console.cloud.google.com/apis/library/youtube.googleapis.com', docs: 'https://developers.google.com/youtube/data/guides/authentication',
    help: [t('YouTube Data API v3 را فعال کن و یک OAuth client از نوع Desktop بساز.', 'Enable YouTube Data API v3 and create a Desktop OAuth client.'), t('ذخیره کن، بعد «ورود با Google» را بزن.', 'Save, then press “Sign in with Google”.')],
  },
  {
    id: 'telegram', name: 'Telegram', group: 'publish',
    fields: [field('key', t('توکن ربات', 'Bot token'), { secret: true }), field('chatId', t('@username یا شناسهٔ عددی کانال', 'Channel @username or numeric ID'))],
    console: 'https://t.me/BotFather', docs: 'https://core.telegram.org/bots/features#creating-a-new-bot',
    help: [t('در BotFather ربات بساز و آن را ادمین کانال با اجازهٔ ارسال کن.', 'Create a bot with BotFather and make it a channel admin allowed to post.')],
  },
  {
    id: 'drive', name: 'Google Drive', group: 'publish', oauth: true,
    fields: [field('clientId', t('شناسهٔ OAuth (Desktop)', 'Desktop OAuth client ID')), field('clientSecret', t('رمز OAuth', 'Client secret'), { secret: true })],
    console: 'https://console.cloud.google.com/apis/library/drive.googleapis.com', docs: 'https://developers.google.com/workspace/drive/api/guides/manage-uploads',
    help: [t('Drive API را فعال کن، OAuth client از نوع Desktop بساز و وارد شو.', 'Enable the Drive API, create a Desktop OAuth client and sign in.')],
  },

  // ——— sources and signals ———
  {
    id: 'openverse', name: 'Openverse', group: 'source', fields: [],
    console: 'https://openverse.org/', docs: 'https://api.openverse.org/v1/',
    help: [t('بدون کلید؛ عکس و صدای با مجوز آزاد.', 'No key needed; openly licensed images and audio.')],
  },
  {
    id: 'treg', name: 'treg', group: 'source', env: 'TREG_TOKEN', fields: [field('key', t('توکن', 'Token'), { secret: true })],
    help: [t('برای سیگنال‌های بیرونی. اختیاری است.', 'For outside signals. Optional.')],
  },
  {
    id: 'jev', name: 'Jev', group: 'source', env: 'JEV_API_KEY', fields: [apiKey()],
    help: [t('برای داوری انبوه متن و انتخاب اسکیل. اختیاری است.', 'For bulk text judging and skill picking. Optional.')],
  },
]

/** Forms for services the list does not name. */
export const CUSTOM = {
  llm: {
    group: 'model', kind: 'llm',
    fields: [
      field('label', t('نام', 'Name')),
      field('protocol', t('نوع API', 'API style'), { type: 'select', options: ['chat', 'responses', 'anthropic'], def: 'chat' }),
      baseUrl(''),
      apiKey({ optional: true }),
      models,
    ],
    help: [t('هر سرویسی که با OpenAI (chat یا responses) یا Anthropic سازگار است. آدرس پایه معمولاً به /v1 ختم می‌شود.', 'Any service compatible with OpenAI (chat or responses) or Anthropic. The base URL usually ends in /v1.')],
  },
  media: {
    group: 'media',
    fields: [
      field('label', t('نام', 'Name')),
      field('cap', t('کار', 'Job'), { type: 'select', options: ['voice', 'image', 'video', 'music', 'sfx', 'transcribe'], def: 'voice' }),
      field('url', t('آدرس درخواست', 'Request URL'), { type: 'url' }),
      apiKey({ optional: true }),
      field('headers', t('هدرها (JSON)', 'Headers (JSON)'), { optional: true, type: 'textarea', def: '{"Authorization":"Bearer {key}","Content-Type":"application/json"}' }),
      field('body', t('بدنهٔ درخواست (JSON)', 'Request body (JSON)'), { optional: true, type: 'textarea', def: '{"prompt":"{prompt}"}' }),
      field('result', t('مسیر نتیجه در پاسخ (مثلاً data.0.url)؛ خالی = خود پاسخ فایل است', 'Result path in the response (e.g. data.0.url); empty = the response is the file'), { optional: true }),
      field('pollUrl', t('آدرس پیگیری (اگر نتیجه دیر می‌آید؛ {id})', 'Status URL if the result comes later; {id}'), { optional: true }),
      field('idPath', t('مسیر شناسهٔ کار', 'Job id path'), { optional: true }),
      field('statusPath', t('مسیر وضعیت', 'Status path'), { optional: true }),
      field('doneValue', t('مقدار «تمام شد»', 'Value that means done'), { optional: true }),
    ],
    help: [t('برای API جداگانهٔ صدا، تصویر یا ویدیو. در بدنه می‌توانی {prompt}، {text}، {voice}، {model} و {image} بگذاری.', 'For a separate voice, image or video API. The body may use {prompt}, {text}, {voice}, {model} and {image}.')],
  },
}

export const CAPABILITIES = [
  { id: 'voice', label: t('صدا (گفتار)', 'Voice (speech)'), native: { elevenlabs: 'eleven_v4', openai: 'gpt-4o-mini-tts' } },
  { id: 'image', label: t('تصویر', 'Images'), native: { codex: '', fal: 'fal-ai/flux/dev', openai: 'gpt-image-1', gemini: 'gemini-2.5-flash-image', elevenlabs: 'gemini-3.1-flash-image' } },
  { id: 'video', label: t('ویدیو', 'Video'), native: { fal: '', hedra: '', elevenlabs: 'veo-3.1-fast-generate-001' } },
  { id: 'music', label: t('موسیقی', 'Music'), native: { elevenlabs: '', fal: '' } },
  { id: 'sfx', label: t('افکت صوتی', 'Sound effects'), native: { elevenlabs: '', fal: '' } },
  { id: 'transcribe', label: t('تبدیل گفتار به متن', 'Transcription'), native: { elevenlabs: 'scribe_v1', openai: 'whisper-1' } },
]
