---
name: openmontage
description: OpenMontage, an open-source agent-driven video production platform (12 pipelines - explainer, talking-head, cinematic, documentary-montage, clip-factory, podcast-repurpose, localization-dub, screen-demo, avatar-spokesperson, animation, character-animation, hybrid - plus Remotion and HyperFrames composers, a provider registry over fal, ElevenLabs, Veo, Kling, HeyGen, stock media and free local Piper TTS, and the Backlot storyboard server). Use when the user names OpenMontage, or asks to run one of its pipelines, look up a pipeline or director skill to borrow for our own production, check which video/image/voice providers are available, or open the Backlot board. Expects a clone at ~/Developer/OpenMontage.
---

# OpenMontage

Clone [OpenMontage](https://github.com/calesthio/OpenMontage) (AGPL-3.0) to `~/Developer/OpenMontage` and pin a commit you have reviewed. This skill was written against `d21f5d4` (2026-11-03).

## Where things are

- Operating contract: `AGENT_GUIDE.md` (read it before running a pipeline), architecture: `PROJECT_CONTEXT.md`
- Pipeline manifests: `pipeline_defs/*.yaml` · stage director skills: `skills/pipelines/<pipeline>/`
- General skills: `skills/core/` (ffmpeg, remotion, whisperx, subtitle-sync, color-grading), `skills/creative/`, `skills/meta/` (reviewer, checkpoint-protocol, taste-direction)
- Tools: `tools/` (Python, discovered through `tools/tool_registry.py`) · Remotion composer: `remotion-composer/`
- The repo's own agent skills live in `.claude/skills/` and `.agents/skills/` and load only when a session is opened inside that folder.

## Running it

Always use the repo's venv and run from the repo root:

```bash
cd ~/Developer/OpenMontage && make preflight
```

That prints which providers are available. Backlot board: `.venv/bin/python -m backlot serve --port 4750` (binds 127.0.0.1 only).

## Keys and providers

`scripts/om-env.sh` runs a command inside OpenMontage with API keys that live only in that process (`.env` stays empty). Keys come from the environment, or on macOS from the Keychain:

```bash
<skill folder>/scripts/om-env.sh make preflight
<skill folder>/scripts/om-env.sh python -m backlot serve --port 4750
```

- `FAL_KEY` (Keychain service `$FAL_KEYCHAIN_SERVICE`, default `fal-api-key`): image, video, 3D and music on fal.
- `ELEVENLABS_API_KEY` (Keychain service `$ELEVENLABS_KEYCHAIN_SERVICE`, default `elevenlabs-api-key`): TTS, music, SFX.
- Set `OPENMONTAGE_DIR` if the repository is not at `~/Developer/OpenMontage`.
- Images from a subscription-based agent (Codex, Antigravity) have no API key: generate them there and hand the files to OpenMontage as input assets.
- Never print keys, and don't add new ones to `.env` without asking the user.

## Rules when used from another project

1. The calling project's rules win: its agent instructions, voices, logos, tool choices and approval rules. OpenMontage's `AGENT_GUIDE.md` governs only work done inside the OpenMontage folder.
2. Paid generation (any cloud provider) needs a cost estimate and the user's approval first, even if an OpenMontage pipeline would call it automatically.
3. Outputs for the calling project are copied into that project's folders.
4. Review upstream changes before updating a pinned clone or running `make hyperframes-warm` (which pulls the latest npm package).

## Updating

Review the diff (`git fetch && git log --stat HEAD..origin/main`, plus a scan of new scripts and instruction files) before moving your pin.
