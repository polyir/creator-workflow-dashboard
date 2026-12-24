# Workflow coverage of the lite app

This page describes `npm run lite`. The main dashboard (`npm start`) is described in the [README](../README.md).

The lite app includes a calendar, per-speaker recording sheets, a workflow board, a source list, comparable-post insights, a media library, a portable checklist catalog, per-action approvals and run history.

| Workflow | Standalone behavior |
| --- | --- |
| Production | Approval-bound text and media requests. fal and Hedra jobs are submitted asynchronously and checked by job ID. Video editing remains in your editor or production tool. |
| Publishing | A separate approval per destination. Each approved request attempts one delivery and records the provider response. An approved request can run at a selected time while the local server is running. Calendar dates are planning dates. Cross-posts use independent requests. |
| Analytics | Local reach baselines and optional reads from connected channels. Competitor scraping and private research services are outside this release. |
| Archive | Local export and approval-based Google Drive backups for workspace records and video assets. Automated backup rotation and local media cleanup are outside this release. |
| Production engines | Claude Code can use its own supported login for text tasks. OpenMontage and Antigravity have setup guides. Managed agent execution and internal extensions are outside this release. |
| Public skills | The [skill pack](../skills/README.md) under `skills/` holds review checklists and production skills, each with its license. A text task receives only the skill's `SKILL.md`; references, scripts and kits are for coding agents. |

To add a provider, register its metadata in `lite/src/catalog.mjs`, define its actions in `lite/src/actions.mjs`, and implement its checks and calls in `lite/src/integrations.mjs`. Keep write actions approval-bound and test that local records and other providers remain available when the adapter fails.
