# Content production skill pack

32 skills for the dashboard and for coding agents. The dashboard reads [`catalog.json`](catalog.json) and adds the chosen skill's `SKILL.md` to a text task. Agents such as Claude Code or Codex use the whole folder, including references, scripts and kits.

مجموعهٔ 32 اسکیل تولید محتوا، برای داشبورد و برای عامل‌های کدنویسی.

## Install for an agent

Copies into `~/.claude/skills` by default and never overwrites an existing skill.

```sh
sh skills/install.sh                      # all skills
sh skills/install.sh ~/.codex/skills      # another target
sh skills/install.sh ~/.claude/skills shot-recipes effekseer
```

Some skills need external tools, accounts or MCP servers (fal, ElevenLabs, CoDesign, OpenMontage); each `SKILL.md` says which. Paid generation is never required to use the dashboard.

## Licensing

The repository is Apache-2.0. Third-party skills keep their own license; the `LICENSE` and `NOTICE` files inside their folders apply to them.

## Review checklists · چک‌لیست‌ها

| Skill | What it does | License | Source |
| --- | --- | --- | --- |
| [`script-review`](script-review/SKILL.md) | Portable review checklist for scripts and recording sheets. | Apache-2.0 | this repository |
| [`shot-plan`](shot-plan/SKILL.md) | Turn a script into shots and reusable asset needs. | Apache-2.0 | this repository |
| [`release-review`](release-review/SKILL.md) | Checks before a delivery. | Apache-2.0 | this repository |

## Process and production knowledge · روند و دانش تولید

| Skill | What it does | License | Source |
| --- | --- | --- | --- |
| [`openmontage`](openmontage/SKILL.md) | Run the OpenMontage agent video platform with keys kept out of files. | Apache-2.0 | this repository |
| [`ai-video-production`](ai-video-production/SKILL.md) | Scripting, TTS, image-to-video, lip sync, Remotion, mastering, QC and analysis. | Apache-2.0 | this repository |
| [`explainer-craft`](explainer-craft/SKILL.md) | Narration, shot and QC rules for narrated motion-graphics explainers. | Apache-2.0 | ideas from Vincentwei1021/anything2explainer, rewritten |
| [`vox-explainer`](vox-explainer/SKILL.md) | Direct a whole paper-collage explainer. | Apache-2.0 | ideas from CK42BB/vox-explainer-skill (MIT) |

## Visual style and motion · سبک تصویری و موشن

| Skill | What it does | License | Source |
| --- | --- | --- | --- |
| [`lemo-opuscar`](lemo-opuscar/SKILL.md) | Code-only films in the styles of the Lemo-Opuscar library. | Apache-2.0 | wrapper for lemomo-ai/lemo-opuscar (MIT) |
| [`collage-broll-explainers`](collage-broll-explainers/SKILL.md) | Halftone collage clip for one abstract line, with approval gates. | MIT | MegaTroll222, from pyang5166/gbro-collage-broll |
| [`hand-drawn-explainer`](hand-drawn-explainer/SKILL.md) | A line-art picture inked in sync with the narrator. Includes the kit. | Apache-2.0 | ideas from hi-nikola/hand-drawn-explainer-video-nikola (Apache-2.0) |
| [`effekseer`](effekseer/SKILL.md) | Glow, sparks and beams inside Remotion. Runtime downloaded separately. | Apache-2.0 | this repository |
| [`shot-recipes`](shot-recipes/SKILL.md) | Named coded-motion moves plus sound-design and beat-sync method. | Apache-2.0 | adapted from Vincentwei1021/video-shotcraft (Apache-2.0) |
| [`animate`](animate/SKILL.md) | Animate an existing CoDesign design. Needs the CoDesign MCP. | MIT | CoDesign plugin 0.4.1 by IMG.LY |
| [`infographic-and-data-viz`](infographic-and-data-viz/SKILL.md) | Honest charts and numbers on screen. | MIT | social-media-skills by Frank Heijdenrijk (plugin 1.0.1) |
| [`scripting-and-storyboarding`](scripting-and-storyboarding/SKILL.md) | Shot lists and scene framing. | MIT | social-media-skills by Frank Heijdenrijk (plugin 1.0.1) |

## Prompt writing · پرامپت‌نویسی

| Skill | What it does | License | Source |
| --- | --- | --- | --- |
| [`ai-prompting`](ai-prompting/SKILL.md) | Official prompting guides for video, image and voice models, condensed. | Apache-2.0 | this repository |
| [`visual-video`](visual-video/SKILL.md) | Dramaturgy, storyboards and prompts for video models. | CC-BY-4.0 | Serge Shima, smixs/visual-skills (renamed) |
| [`visual-image`](visual-image/SKILL.md) | Nano Banana and GPT Image prompts. | CC-BY-4.0 | Serge Shima, smixs/visual-skills (renamed) |
| [`seedance2-prompting`](seedance2-prompting/SKILL.md) | Reference system, timed prompts, extend and edit. | MIT | Dex (dexhunter) |
| [`seedance-25-prompting`](seedance-25-prompting/SKILL.md) | Production prompts for Seedance 2.5 (written in French). | MIT | Grégory Beyrouti |

## Generative image and video · تصویر و ویدیوی مولد

| Skill | What it does | License | Source |
| --- | --- | --- | --- |
| [`ai-video`](ai-video/SKILL.md) | Pick a video model and write a brief. | MIT | social-media-skills by Frank Heijdenrijk (plugin 1.0.1) |
| [`kling`](kling/SKILL.md) | Kling prompting. | MIT | social-media-skills by Frank Heijdenrijk (plugin 1.0.1) |
| [`veo-3`](veo-3/SKILL.md) | Veo prompting. | MIT | social-media-skills by Frank Heijdenrijk (plugin 1.0.1) |
| [`flux`](flux/SKILL.md) | FLUX images. | MIT | social-media-skills by Frank Heijdenrijk (plugin 1.0.1) |
| [`nano-banana`](nano-banana/SKILL.md) | Image creation and editing. | MIT | social-media-skills by Frank Heijdenrijk (plugin 1.0.1) |
| [`image-prompt`](image-prompt/SKILL.md) | Model-agnostic image prompting. | MIT | social-media-skills by Frank Heijdenrijk (plugin 1.0.1) |

## Voice and music · صدا و موسیقی

| Skill | What it does | License | Source |
| --- | --- | --- | --- |
| [`ai-voiceover`](ai-voiceover/SKILL.md) | Write and direct narration. | MIT | social-media-skills by Frank Heijdenrijk (plugin 1.0.1) |
| [`ai-music-and-sound`](ai-music-and-sound/SKILL.md) | Safe music and sound design. | MIT | social-media-skills by Frank Heijdenrijk (plugin 1.0.1) |

## Editing, captions and covers · تدوین، زیرنویس و کاور

| Skill | What it does | License | Source |
| --- | --- | --- | --- |
| [`video-use`](video-use/SKILL.md) | Cut, grade and subtitle real footage. | MIT | browser-use/video-use @ 43cfc56 |
| [`captions-and-clipping`](captions-and-clipping/SKILL.md) | Burned-in captions and clips. | MIT | social-media-skills by Frank Heijdenrijk (plugin 1.0.1) |
| [`thumbnail-design`](thumbnail-design/SKILL.md) | Covers and thumbnails. | MIT | social-media-skills by Frank Heijdenrijk (plugin 1.0.1) |
| [`video-thumbnail-template`](video-thumbnail-template/SKILL.md) | Reusable thumbnail template. Needs the CoDesign MCP. | MIT | CoDesign plugin 0.4.1 by IMG.LY |
