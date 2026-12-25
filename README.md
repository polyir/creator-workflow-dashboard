# Creator Workflow Dashboard

[فارسی](README.fa.md)

A local dashboard for running a video series: what to publish next, what to record, production runs carried out by the model you connect (Claude Code, Codex, or any model API), approvals, analytics and sources. The interface is in English and Persian (button at the bottom corner).

![The Today tab with the sample project](docs/images/dashboard-today.jpg)

## Quick start (no terminal needed)

All you need: a **ChatGPT subscription** (for the writing assistant and the pictures) and an **ElevenLabs API key** (for the voice).

1. Install **Node.js** once: download the installer from [nodejs.org](https://nodejs.org) and click through it.
2. On this page press **Code → Download ZIP** and unzip it.
3. Double-click **`start.command`** (Mac) or **`start.bat`** (Windows). The dashboard opens in your browser.
   - Mac, first time only: if it is blocked, open *System Settings → Privacy & Security* and press **Open Anyway**.
   - Windows, first time only: if a blue warning appears, press **More info → Run anyway**.
4. Follow the three steps in **Start here**: *Install Codex* and *Sign in with ChatGPT*; paste the ElevenLabs key and press *Connect*; press *Install video tools*.
5. Press **Make a sample video**. A few minutes later you have a short vertical video with narration and captions.

Linux: `./start.sh`. Developers: `npm start`, no package installation needed. The address is `http://localhost:4747`. The first run copies `example-workspace/` to `workspace/`, so every tab has sample data.

### What Codex and ElevenLabs alone can do

| | With | Note |
| --- | --- | --- |
| Ideas, scripts, chat, production runs | Codex | |
| Pictures | Codex | Counts against your ChatGPT plan's limits. |
| Voice, music, sound effects, transcription | ElevenLabs | Uses ElevenLabs credits. |
| Finished video: moving pictures, voice, music, captions | FFmpeg on your computer | Free; installed by the button. |
| AI-generated video clips and talking heads | ElevenLabs **Pro plan or above**, or fal, or Hedra | ElevenLabs refuses its image and video API on lower plans; the dashboard detects this. |

> **Read before pressing a run button.** A run is an agent that reads, edits and runs commands in your project folder **without asking** (Claude Code with `bypassPermissions`, Codex with `--dangerously-bypass-approvals-and-sandbox`, or the built-in API agent). It is told to stop for your approval before publishing, uploading or spending, and the dashboard's publishing tools enforce a click, but none of this is a sandbox: an agent with a shell can read your files, including the saved keys in `.data/`. Use a folder, a computer account and API keys you are comfortable with, and set spend limits at your providers.

## Connect your models and services

Everything is set up on the **Connections** tab. Nothing is tied to one vendor: connect what you have, and the model pickers and productions use only that.

| Group | Choices |
| --- | --- |
| Programs on your computer (your own subscription, no API key) | [Claude Code](https://code.claude.com), [OpenAI Codex CLI](https://developers.openai.com/codex/cli) with your ChatGPT sign-in, Google Antigravity (macOS only) |
| Language model APIs | OpenAI, Anthropic, Google Gemini, GLM (Z.ai), OpenRouter, DeepSeek, Ollama (local, no key), or **any custom service** that speaks the OpenAI Chat Completions, OpenAI Responses or Anthropic Messages protocol |
| Voice, image, video | ElevenLabs, fal, Hedra, or **any custom HTTP API** you describe with a URL, headers and a request body |
| Publishing and storage | Instagram, YouTube, Telegram, Google Drive |
| Sources and signals | Openverse, treg, Jev |

- **Codex:** press *Install Codex* under *Start here* (or `npm install -g @openai/codex`), then *Sign in with ChatGPT*.
- **A model API (GLM, for example):** open its card, paste the key, press *Save and test*, then tick the models you want. Change the base URL if your plan uses another one.
- **A custom model service:** give it a name, protocol, base URL (`https`, or `http` for `localhost` and private network addresses), key and model IDs.
- **Which service does what:** at the top of the tab choose the service, model and voice for speech, images, video, music, sound effects and transcription. Agents reach them through `bin/media.mjs`; a service without a ready-made command can still be called directly (`bin/media.mjs help`).
- **Models:** the *Models* button sets a default model and, if you like, a different one per job. The chip beside a run button changes it once.

API models are run by a small built-in agent (files and shell commands in your project). It does not load MCP servers; Claude Code and Codex do, from their own settings. Quality depends on the model you pick: it needs tool calling.

Publishing through the dashboard (`bin/publish.mjs`) only files a request. It appears under *waiting for your approval* and is sent after you click.

Keys are stored in `.data/connections.json` on your computer (readable only by your user on macOS and Linux) and are never sent back to the browser. Environment variables such as `OPENAI_API_KEY`, `ANTHROPIC_API_KEY`, `ELEVENLABS_API_KEY` or `FAL_KEY` are picked up too.

## What is inside

| Area | What it does |
| --- | --- |
| Today | The next video with its hook, end teaser, seven stages and one action; runs waiting for you; alerts; follower and reach figures. |
| Production | Queue, approved ideas, recording scripts per person with copy buttons, a start window with spend caps, image tools, uploaded recordings and production skills (optionally picked by Jev). |
| Publish | Monthly calendar (Gregorian, plus the Persian solar calendar in Persian), content table, 16:9 versions for TV and YouTube, collaborators, publish runs. |
| Insights | Instagram and YouTube snapshots, outlier marking against comparable posts, weekly reports, external signals (comments, peers, trends) through treg and Jev. |
| Sources | Drop files or a link; a model names and files them. Categories, bulk actions, new calendar rows from selected sources. |
| Runs | Progress, pause, resume, stop, replies with attachments, automatic continuation after usage limits, per-run spend and history cleanup. |
| Advisor | Strategy chat, one-off ideas, next Q&A design and a Telegram assistant for your channel. |
| Also | Command palette (⌘K), per-job model picker, publish approval gate for Antigravity, weekly Drive backup and cleanup. |

## Windows, macOS and Linux

The dashboard, Connections, Claude Code, Codex, API models and the media and publishing tools are written for all three. Development and testing happen on macOS; **Windows and Linux have not yet been tried on a real machine**, so please report what breaks.

| Feature | Needs |
| --- | --- |
| Production runs, advisor chat, source intake | One connected model. |
| Voice, image, video, publishing | The matching connection. |
| Video assembly, video lengths and posters | FFmpeg: press *Install video tools*, or have `ffmpeg` on your `PATH`. |
| File chooser | Built in on macOS and Windows; `zenity` on Linux. Dragging files onto the page works everywhere. |
| Antigravity models, desktop notifications, start at login, Keychain lookup | macOS only. Start at login: `bin/dashboardctl.sh install`. |
| Pause and resume of a run | macOS and Linux. On Windows, stop the run and reply to continue. |
| Telegram server posting | Your own bot server (`telegram.sshHost`); it is **not included**. |
| Drive backup and cleanup | `rclone` and `archiveRemote` in the settings. Empty means off. Deletion always waits for your click. |
| Access from another device | Tailscale Serve and a `remote-access.json` (see `remote-access.example.json`). The server itself listens on loopback only. |

Several project prompts and integrations were written around one person's setup. Expect to adapt prompts, tool names and paths. See [coverage](docs/coverage.md).

## Use your own project

Copy `studio.config.example.json` to `studio.config.json`:

| Key | Meaning |
| --- | --- |
| `workspace` | Your project folder (also `STUDIO_WORKSPACE`). |
| `port`, `language`, `defaultModel` | Port, default language for agents (`fa` or `en`), and optionally a model id to use until you pick another. |
| `publicMediaPrefix` | URL prefix of your public media files, used to check that a video is uploaded. |
| `telegram` | Channel, title, SSH host, bot folder, Keychain item. |
| `archiveRemote` | rclone destination for backups. |
| `logos` | Logo choices offered when producing a video. |

The dashboard reads plain Markdown and CSV. `example-workspace/` shows the expected files: two calendars (`Series 1/`, `Series 2/`), `Series 2/SOURCES.md`, `Series 1/analytics/*.csv`, recording sheets in `<code>/recording/<name>.md`. Calendar headers may be English or Persian; write dates as `20 Dec 2026` or `2026-12-20`.

The prompts sent to agents are written in Persian. With the English interface, runs are told to answer in English.

## Lite version

`npm run lite` starts the earlier, self-contained app on `http://127.0.0.1:4780`, with its own connections, approval queue and storage, and without agent runs.

| Area | What you can do |
| --- | --- |
| Today and Calendar | Plan and track a release from idea through publication, including target dates, hooks, end teasers, scripts and separate copyable recording sheets. |
| Production | Use portable review checklists, upload local media and, with optional connections, request text, narration or generated media. |
| Publishing | Review and approve individual Instagram, YouTube or Telegram deliveries. Schedule approved deliveries while the dashboard is running. Back up workspace videos and planning records to Drive or export the records locally. |
| Insights | Enter reach figures and compare similar posts. Connected actions can read Instagram reach and YouTube channel statistics. |
| Sources | Save references and attribution. Optional Openverse search returns openly licensed media candidates and source links. |
| Connections | Follow the illustrated setup for each provider, save your own credentials, authorize supported accounts, test connections and disconnect. |

### Configure providers in lite

For all text tasks, connect one account in **Connections → OpenAI and Anthropic**. Choose ChatGPT OAuth, Claude Code’s own CLI sign-in, or an OpenAI or Anthropic API key. Then choose the connected provider in **Production → Text assistant**. To change the dashboard language, use the English / فارسی selector.

For publishing and media, start with [the visual setup guide](docs/connections.md) for Instagram and YouTube. The other providers use the same connection panel and have their own checklists and official links.

The active adapters cover ChatGPT OAuth, Instagram, YouTube, Telegram, Google Drive, OpenAI, Anthropic, Gemini, Claude Code, ElevenLabs, fal, Hedra and Openverse. YouTube and Google Drive use Google Desktop OAuth. Instagram accepts a user token obtained through the Meta app. ChatGPT OAuth uses the [OpenAI open-source flow](https://developers.openai.com/siwc/token-sharing-open-source) for eligible plans. Anthropic account sign-in runs in the installed, unmodified Claude Code CLI. See [model connection setup](docs/connections.md#connect-a-text-model). An adapter with missing credentials stays unavailable until connected. Local records, playback downloads and exports work independently of providers.

OpenMontage, Antigravity, Hostinger and Contabo have setup guides. The local dashboard does not run their project-specific automation. See [workflow coverage](docs/coverage.md) for the scope of this release.

### Lite storage and local access

- Run a single server per workspace. Set `WORKSPACE_DIR` to launch with a separate dataset, or `PORT` to choose a different loopback port.
- Workspace records, media and connection credentials live under `.workspace/` by default. Connection secrets stay server-side in a filesystem-restricted JSON file. Keep this local directory out of shared folders and version control.
- The server is intended for a single local user. It listens on IPv4 loopback. Use the printed URL for browser access and the Google callback.
- Disconnect removes the local credential. Use the provider’s account dashboard to revoke access or rotate a key upstream.
- Export downloads the calendar, sources and metrics. A Drive snapshot sends the same categories with separate approval. Media, run history and credentials are stored separately.
- Check a provider’s activity log before re-approving a job that timed out or was interrupted. In-flight work is never resubmitted automatically.

## Skill pack

`skills/` holds the production skills offered when you start a production. See [the list, licenses and install steps](skills/README.md).

## Verification

```sh
npm test
```

The tests use no account credentials. For the dashboard they cover calendar parsing in both languages, English translations for every interface phrase, start-up on the sample project and refusal of other origins. Connections, the built-in API agent, a custom media API and the publish approval are tested against a stand-in server on your computer. Claude Code and Codex runs, Antigravity, Telegram, signals and the Drive archive are not covered by tests in this repository. The lite tests use simulated provider responses.

## License

Created by cnatorabi. Licensed under [Apache License 2.0](LICENSE). Attribution is recorded in [NOTICE](NOTICE).
