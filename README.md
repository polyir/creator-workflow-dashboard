# Creator Workflow Dashboard

[فارسی](README.fa.md)

A local-first workspace for planning videos, writing recording sheets, managing production runs, and reviewing deliveries before publication.

## Quick start

Install Node.js 22 or newer and run:

```sh
npm start
```

Open the loopback address printed by the server, typically `http://127.0.0.1:4780`. The example workspace has a sample video and source. Edit or delete them through the dashboard. No provider credentials or package installation are needed for local features.

| Area | What you can do |
| --- | --- |
| Today and Calendar | Plan and track a release from idea through publication, including target dates, hooks, end teasers, scripts and separate copyable recording sheets. |
| Production | Use portable review checklists, upload local media and, with optional connections, request text, narration or generated media. |
| Publishing | Review and approve individual Instagram, YouTube or Telegram deliveries. Schedule approved deliveries while the dashboard is running. Back up workspace videos and planning records to Drive or export the records locally. |
| Insights | Enter reach figures and compare similar posts. Connected actions can read Instagram reach and YouTube channel statistics. |
| Sources | Save references and attribution. Optional Openverse search returns openly licensed media candidates and source links. |
| Connections | Follow the illustrated setup for each provider, save your own credentials, authorize supported accounts, test connections and disconnect. |

## Configure providers

For all text tasks, connect one account in **Connections → OpenAI and Anthropic**. Choose ChatGPT OAuth, Claude Code’s own CLI sign-in, or an OpenAI or Anthropic API key. Then choose the connected provider in **Production → Text assistant**. To change the dashboard language, use the English / فارسی selector.

For publishing and media, start with [the visual setup guide](docs/connections.md) for Instagram and YouTube. The other providers use the same connection panel and have their own checklists and official links.

The active adapters cover ChatGPT OAuth, Instagram, YouTube, Telegram, Google Drive, OpenAI, Anthropic, Gemini, Claude Code, ElevenLabs, fal, Hedra and Openverse. YouTube and Google Drive use Google Desktop OAuth. Instagram accepts a user token obtained through the Meta app. ChatGPT OAuth uses the [OpenAI open-source flow](https://developers.openai.com/siwc/token-sharing-open-source) for eligible plans. Anthropic account sign-in runs in the installed, unmodified Claude Code CLI. See [model connection setup](docs/connections.md#connect-a-text-model). An adapter with missing credentials stays unavailable until connected. Local records, playback downloads and exports work independently of providers.

OpenMontage, Antigravity, Hostinger and Contabo have setup guides. The local dashboard does not run their project-specific automation. See [workflow coverage](docs/coverage.md) for the scope of this release.

### Storage and local access

- Run a single server per workspace. Set `WORKSPACE_DIR` to launch with a separate dataset, or `PORT` to choose a different loopback port.
- Workspace records, media and connection credentials live under `.workspace/` by default. Connection secrets stay server-side in a filesystem-restricted JSON file. Keep this local directory out of shared folders and version control.
- The server is intended for a single local user. It listens on IPv4 loopback. Use the printed URL for browser access and the Google callback.
- Disconnect removes the local credential. Use the provider’s account dashboard to revoke access or rotate a key upstream.
- Export downloads the calendar, sources and metrics. A Drive snapshot sends the same categories with separate approval. Media, run history and credentials are stored separately.
- Check a provider’s activity log before re-approving a job that timed out or was interrupted. In-flight work is never resubmitted automatically.

## Skill pack

`skills/` holds the production skills offered in **Production → Skills**. See [the list, licenses and install steps](skills/README.md).

## Verification

```sh
npm test
```

The tests run without account credentials using simulated upstream responses. They cover zero-credential startup, an isolated API authorization failure, approval replay prevention the Google OAuth callback, and signed ChatGPT OAuth with token renewal and streamed Persian output. Production and publishing with real accounts depend on provider permissions, account status and media requirements.

## License

Created by cnatorabi. Licensed under [Apache License 2.0](LICENSE). Attribution is recorded in [NOTICE](NOTICE).
