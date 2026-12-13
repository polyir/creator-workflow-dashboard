const secret = (name, label) => ({ name, label, secret: true });
const field = (name, label) => ({ name, label });
const key = [secret('key', 'API key')];
const google = [field('clientId', 'Desktop OAuth client ID'), secret('clientSecret', 'Desktop OAuth client secret')];
const setup = (title, text) => ({ title, text });

const catalog = [
  {
    id: 'instagram', name: 'Instagram', group: 'Publishing', mode: 'Access token', fields: [secret('key', 'Instagram user access token')],
    feature: 'Account check, recent media and Reel publishing',
    docs: 'https://developers.facebook.com/docs/instagram-platform/instagram-api-with-instagram-login/',
    console: 'https://developers.facebook.com/apps/',
    steps: [
      setup('Create a Meta app', 'In My Apps, create an app, add the Instagram product and choose Instagram Login. Use a professional Creator or Business account.'),
      setup('Authorize the account', 'In Instagram → API setup, add your professional account and use Generate token for an account with an app role. For other accounts follow Meta’s App Review and Advanced Access instructions. Request instagram_business_basic and instagram_business_content_publishing.'),
      setup('Connect and verify', 'Paste the Instagram user access token and run Test connection. To request a Reel, supply a video URL that Meta can fetch over public HTTPS.'),
    ],
  },
  {
    id: 'youtube', name: 'YouTube', group: 'Publishing', mode: 'Google OAuth', fields: google,
    feature: 'Channel stats and resumable video upload',
    docs: 'https://developers.google.com/youtube/data/guides/authentication',
    console: 'https://console.cloud.google.com/apis/library/youtube.googleapis.com',
    steps: [
      setup('Enable YouTube Data API v3', 'Select your Google Cloud project, open APIs & Services, and enable YouTube Data API v3.'),
      setup('Create Desktop OAuth credentials', 'In Google Auth Platform, configure Branding and Audience. Add your own Google account as a test user if the app is in Testing. Under Clients, choose Desktop app and copy the ID and secret.'),
      setup('Sign in and test', 'Save both fields, select Authorize with Google, and choose the account managing your channel. Start with a private upload. Google may restrict uploads from unaudited API projects.'),
    ],
  },
  {
    id: 'telegram', name: 'Telegram', group: 'Publishing', mode: 'Bot token', fields: [secret('key', 'Bot token'), field('chatId', 'Channel @username or numeric chat ID')],
    feature: 'Channel access check and video posting',
    docs: 'https://core.telegram.org/bots/features#creating-a-new-bot', console: 'https://t.me/BotFather',
    steps: [
      setup('Create a bot', 'Open the verified BotFather and send /newbot. Copy the token it returns.'),
      setup('Grant channel access', 'In channel settings add the bot as an administrator with permission to post messages. Supply a channel username or a numeric chat ID.'),
      setup('Check the connection', 'Save the settings and test access to the destination. Telegram’s hosted Bot API accepts videos up to 50 MB.'),
    ],
  },
  {
    id: 'drive', name: 'Google Drive', group: 'Storage', mode: 'Google OAuth', fields: google,
    feature: 'Private workspace snapshots',
    docs: 'https://developers.google.com/workspace/drive/api/guides/manage-uploads',
    console: 'https://console.cloud.google.com/apis/library/drive.googleapis.com',
    steps: [
      setup('Enable Drive API', 'Select a Google Cloud project and enable the Google Drive API.'),
      setup('Create a Desktop client', 'Configure Google Auth Platform and its test users. Create an OAuth client with the Desktop app type.'),
      setup('Authorize access', 'Paste the client details and authorize Google Drive. The drive.file scope limits access to files created by or shared with this app.'),
    ],
  },
  {
    id: 'chatgpt', name: 'OpenAI · ChatGPT', group: 'Models', mode: 'ChatGPT OAuth', fields: [],
    feature: 'Draft, rewrite, brainstorm and review',
    docs: 'https://developers.openai.com/siwc/token-sharing-open-source',
    steps: [
      setup('Sign in with ChatGPT', 'Choose Continue with ChatGPT and sign in on OpenAI’s site.'),
      setup('Allow plan usage', 'Choose the workspace and approve plan usage. Your available models and limits depend on that workspace.'),
      setup('Choose a model', 'Select a model from your account’s list, then open Production and start a text task.'),
    ],
  },
  {
    id: 'openai', name: 'OpenAI · API', group: 'Models', mode: 'API key', fields: [...key, field('model', 'Model ID')],
    feature: 'Draft, rewrite, brainstorm and review',
    docs: 'https://developers.openai.com/api/docs/quickstart', console: 'https://platform.openai.com/api-keys',
    steps: [setup('Open a project', 'In the API dashboard, select a project with billing and access to your model.'), setup('Create a key', 'Open API keys, create a project key and copy it. Choose a model ID available in the project.'), setup('Test the account', 'Save the key and model ID. Test connection checks the configured model without generating text.')],
  },
  {
    id: 'anthropic', name: 'Anthropic · API', group: 'Models', mode: 'API key', fields: [...key, field('model', 'Model ID')],
    feature: 'Draft, rewrite, brainstorm and review',
    docs: 'https://platform.claude.com/docs/en/api/overview', console: 'https://platform.claude.com/settings/keys',
    steps: [setup('Select a workspace', 'Open Claude Console and select a workspace with API billing.'), setup('Create an API key', 'Open API keys and copy a new key. Use a model ID listed for your workspace.'), setup('Test the account', 'Save your settings and test the configured model.')],
  },
  {
    id: 'gemini', name: 'Gemini', group: 'Models', mode: 'API key', fields: [...key, field('model', 'Model ID')],
    feature: 'Draft, rewrite, brainstorm and review',
    docs: 'https://ai.google.dev/gemini-api/docs/api-key', console: 'https://aistudio.google.com/app/apikey',
    steps: [setup('Select a project', 'Open Google AI Studio and select an eligible Cloud project.'), setup('Create a key', 'Create a Gemini API key and copy it. Choose a generateContent-capable model ID.'), setup('Test the account', 'Save the settings and run Test connection.')],
  },
  {
    id: 'claude-code', name: 'Anthropic · Claude Code', group: 'Models', mode: 'Native OAuth via CLI', fields: [],
    feature: 'Text jobs using the installed Claude CLI and its signed-in account',
    docs: 'https://code.claude.com/docs/en/headless', console: 'https://code.claude.com/docs/en/setup',
    steps: [setup('Install Claude Code', 'Follow the official setup for your OS and make the claude executable available in PATH.'), setup('Sign in locally', 'Run claude auth login in your terminal and complete the provider’s browser sign-in. The CLI manages the account credentials.'), setup('Enable and check', 'Use Test connection here to check the installed CLI and its current sign-in.')],
  },
  {
    id: 'elevenlabs', name: 'ElevenLabs', group: 'Media', mode: 'API key', fields: key,
    feature: 'Voice listing and text-to-speech',
    docs: 'https://elevenlabs.io/docs/api-reference/authentication', console: 'https://elevenlabs.io/app/developers/api-keys',
    steps: [setup('Open Developers', 'Sign in and open Developers → API Keys.'), setup('Create a scoped key', 'Grant voices read and text-to-speech access. Set a credit limit if available.'), setup('Choose a voice', 'Test the connection, then list your voices and supply one of their IDs to generate audio.')],
  },
  {
    id: 'fal', name: 'fal', group: 'Media', mode: 'API key', fields: key,
    feature: 'Model queue submission and status checks',
    docs: 'https://fal.ai/docs/documentation/model-apis/inference/queue', console: 'https://fal.ai/dashboard/keys',
    steps: [setup('Open API Keys', 'In the fal dashboard, select your account or team and open Keys.'), setup('Create an API-scope key', 'Create a key that can call inference endpoints. Copy it to the connection form.'), setup('Use the model schema', 'Copy a model path and its JSON input from the model’s API page. Queue submission may consume credits. Poll the job from the run history.')],
  },
  {
    id: 'openverse', name: 'Openverse', group: 'Sources', mode: 'Public API', fields: [],
    feature: 'Search openly licensed images and audio',
    docs: 'https://api.openverse.org/v1/', console: 'https://openverse.org/',
    steps: [setup('Enable public search', 'Use the public API at its anonymous rate limits.'), setup('Choose image or audio', 'In Sources, enter a search term and pick a media type.'), setup('Check the attribution', 'Open the source page and verify the license. Include the creator and license when reusing a result.')],
  },
  {
    id: 'hedra', name: 'Hedra', group: 'Media', mode: 'API key', fields: key,
    feature: 'Model discovery, media jobs and result lookup',
    docs: 'https://www.hedra.com/docs/pages/developer/getting_started/quickstart',
    console: 'https://www.hedra.com/develop',
    steps: [
      setup('Open the Developer Platform', 'Select a workspace, open API keys and create a scoped key for model and job access.'),
      setup('Check your connection', 'Save the API key and test access to the Hedra model catalog.'),
      setup('Queue a model', 'Copy the model ID and input object from the model’s API example. Approve the run and use the returned job ID to retrieve the result.'),
    ],
  },
  ...[
    ['antigravity', 'Google Antigravity', 'Models', 'Agent-based production', 'https://antigravity.google/docs', 'https://antigravity.google/', 'Local account', 'Install Antigravity', 'Install the official app and complete Google sign-in.', 'Open your own workspace', 'Configure the agent and use its built-in tools in your workspace.'],
    ['openmontage', 'OpenMontage', 'Media', 'Video production pipelines and public skills', 'https://github.com/OpenMontageInc/OpenMontage', 'https://github.com/OpenMontageInc/OpenMontage', 'Local tools', 'Install the upstream project', 'Follow the upstream installation and tool requirements.', 'Choose a pipeline', 'Read its skill documentation and install only skills whose licenses suit your distribution.'],
    ['hostinger', 'Hostinger', 'Storage', 'Optional hosting and deployment', 'https://developers.hostinger.com/', 'https://hpanel.hostinger.com/', 'API token', 'Open hPanel', 'Sign in and open the API section for your account.', 'Create a scoped token', 'Use the official API reference to verify account access. Configure media hosting independently.'],
    ['contabo', 'Contabo', 'Storage', 'Optional infrastructure hosting', 'https://api.contabo.com/', 'https://my.contabo.com/', 'Provider account', 'Open the customer panel', 'Set up your own instance and request API access through the customer panel.', 'Review API and access', 'Follow the provider authentication steps and verify access to your own instance.'],
  ].map(([id, name, group, feature, docs, console, mode, step1, text1, step2, text2]) => ({
    id, name, group, feature, docs, console, mode, guideOnly: true,
    steps: [setup(step1, text1), setup(step2, text2), setup('Use the provider tools', 'This guide covers provider setup. Dashboard execution requires a separately implemented adapter.')],
  })),
];

export const byId = Object.fromEntries(catalog.map(provider => [provider.id, provider]));
export const primaryProviders = ['chatgpt', 'claude-code', 'openai', 'anthropic'];
export const providers = [...primaryProviders.map(id => byId[id]), ...catalog.filter(provider => !primaryProviders.includes(provider.id))];
