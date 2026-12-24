# Creator Workflow Dashboard

[فارسی](README.fa.md)

A local dashboard for running a video series: what to publish next, what to record, production runs carried out by Claude Code, approvals, analytics and sources. The interface is in English and Persian (button at the bottom corner).

![The Today tab with the sample project](docs/images/dashboard-today.jpg)

## Quick start

Install Node.js 22 or newer and run:

```sh
npm start
```

Open `http://localhost:4747`. No package installation is needed. The first run copies `example-workspace/` to `workspace/`, so every tab has sample data.

> **Read before pressing a run button.** A run starts Claude Code headless in your project folder with `--permission-mode bypassPermissions`: it can read, edit and run commands without asking. The run instructions tell it to stop for your approval before publishing, uploading, sending or spending, but that is an instruction, not a sandbox. Use a folder and an account you are comfortable with, and keep spend limits at your providers.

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

## What each part needs

Local planning (calendar, scripts, sources list, insights) needs only Node. The rest is off or idle until you set it up.

| Feature | Needs |
| --- | --- |
| Production and publish runs | [Claude Code](https://code.claude.com) signed in (`claude auth login`), plus whatever MCP servers your publishing and media tools use. |
| Advisor chat and source intake | The bridge mod: run `bin/install-bridge.sh` and follow its last line. |
| Keys and balances | macOS Keychain items: `fal-api-key`, `hedra-api-key`, `codex-elevenlabs-api-key`, `treg-api-key`, `jev-api-key`. |
| File picker, Trash, notifications, start at login | macOS. Start at login: `bin/dashboardctl.sh install`. |
| Video details and posters | `ffprobe` (FFmpeg). |
| Antigravity models (Neon, Hydrogen, Helium) | The Antigravity app, then `bin/ag-mcp-sync.py` (publish gate) and `bin/ag-skills-sync.sh`. |
| Script polishing | Codex CLI and `Series 2/tools/sol_polish.sh` in your project. |
| Telegram | A bot token in the Keychain for the assistant. Server-side posting and scheduling also need your own bot server (`telegram.sshHost`); it is **not included**. |
| Drive backup and cleanup | `rclone` and `archiveRemote` in the settings. Empty means off. Deletion always waits for your click. |
| Access from another device | Tailscale Serve and a `remote-access.json` (see `remote-access.example.json`). The server itself listens on loopback only. |

Several integrations were written around one person's setup. They are published as they are; expect to adapt prompts, tool names and paths. See [coverage](docs/coverage.md).

## Use your own project

Copy `studio.config.example.json` to `studio.config.json`:

| Key | Meaning |
| --- | --- |
| `workspace` | Your project folder (also `STUDIO_WORKSPACE`). |
| `port`, `language`, `defaultModel` | Port, default language for agents (`fa` or `en`), model used until you pick another. |
| `publicMediaPrefix` | URL prefix of your public media files, used to check that a video is uploaded. |
| `telegram` | Channel, title, SSH host, bot folder, Keychain item. |
| `archiveRemote` | rclone destination for backups. |
| `logos` | Logo choices offered when producing a video. |

The dashboard reads plain Markdown and CSV. `example-workspace/` shows the expected files: two calendars (`Series 1/`, `Series 2/`), `Series 2/SOURCES.md`, `Series 1/analytics/*.csv`, recording sheets in `<code>/recording/<name>.md`. Calendar headers may be English or Persian; write dates as `20 Dec 2026` or `2026-12-20`.

The prompts sent to agents are written in Persian. With the English interface, runs are told to answer in English.

## Lite version

`npm run lite` starts the earlier, self-contained app on `http://127.0.0.1:4780`: in-dashboard provider connections, approval queue and its own storage, without Claude Code runs.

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

The tests use no account credentials. For the dashboard they cover calendar parsing in both languages, English translations for every interface phrase, start-up on the sample project and refusal of other origins. Runs, Antigravity, Telegram, signals and the Drive archive are not covered by tests in this repository. The lite tests use simulated provider responses.

## License

Created by cnatorabi. Licensed under [Apache License 2.0](LICENSE). Attribution is recorded in [NOTICE](NOTICE).
