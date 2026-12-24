---
name: vox-explainer
description: Director for a whole Vox-style explainer reel — one topic in, a narrated, subtitled, scored 9:16 video out, in editorial paper-collage look — script, then narration as the master clock, style-anchor stills, fal FLUX 3 Max animation, Remotion assembly with on-screen text in code. Use when the WHOLE video (not one 5 s B-roll line) should be a collage explainer: history, institutions, "how did we get here", or when the user says «وُکس»، «ویدیوی توضیحی کلاژی», Vox explainer, video essay. Single collage clips stay with collage-broll-explainers; this skill plans the film and calls it per beat. Our own version adapted from CK42BB/vox-explainer-skill (MIT); Atlas Cloud, Seedream, xAI TTS and MiniMax are not used.
---

# Vox-style explainer film

Ideas from CK42BB/vox-explainer-skill (MIT, commit 7003225): beat-based script arc, voice-first timing, style-anchor
consistency, restrained collage motion. Providers below are one tested combination; swap them for yours. "Vox-style" means the editorial collage
grammar only: no Vox name, logo or claim of affiliation in anything we publish. See `BUILT_FROM.txt`.

## Pipeline
```
topic → 1 script → 2 voice (ElevenLabs) → 3 anchor + stills (image model) → 4 animation (fal) → 5 music (ElevenLabs) → 6 assembly (Remotion + ffmpeg)
```
Every stage writes into the episode folder (`<episode>/`): `script.md`, `recording/` if any human lines,
`audio/vo/`, `collage/` (stills, clips, prompts.log), `remotion/`.

## 1. Script — beats
- A beat = 1–3 sentences (≈6–12 s spoken) + one picture. 60 s ≈ 6–8 beats; 90 s ≈ 10–12. For Persian narration write
  ~130–150 words per minute; check against the real audio, not the estimate.
- Arc: **cold open** (a concrete surprising fact or scene) → **the turn** («برای فهمیدنش باید برگردیم به …» /
  «اما ماجرا فقط این نیست») → **escalating explanation** along one throughline (50–70% of beats) → **complication**
  (the cost, the irony) → **reframe** (return to the cold open with new meaning) → end teaser for the next video.
- Sentence rules: present tense for history, concrete numbers spoken as words, one idea per beat, vary rhythm. Apply
  `explainer-craft` §1 to the draft.
- Each beat in `script.md`: `narration`, `visual` (subject, arrangement, focal point, local source material),
  `caption` (rare on-screen keyword, rendered in code), `motion` (one restrained move).

## 2. Voice first — the master clock
ElevenLabs (or your TTS), the project's narrator voice, newest flagship model. One file per beat (or one take split by timestamps);
measure every duration (`ffprobe`) into `audio/vo_durations.json`. A beat that runs long → tighten the words, not the speed.

## 3. Stills — the style anchor
- Set once per film: `style_seed` (source material that fits the topic: period photos and stamps, newspapers,
  banknotes, city rooftops…) and ONE accent colour carried through every frame.
- Generate beat 1 (or the title frame) first with your image generator: editorial mixed-media collage — illustrated or
  archival-photo cut-outs with white sticker borders and soft shadows on aged cream paper, halftone dot accents,
  washi-tape strips, one or two flat geometric shapes in the accent colour, cream/charcoal/accent palette, generous
  margins, flat graphic light, print texture; **not** photorealistic, no 3D, no gradients, **no text or fake writing**.
  9:16, keep top 12% and bottom 20% calm for captions and UI.
- Get the anchor approved, then make every other beat as an **edit with the anchor (and the previous frame) as
  reference**: "keep the exact art style, palette, paper treatment and framing of the reference; new scene: …".
- Real people: archival photos only where the licence allows (Openverse with credits, or public-domain archive);
  never a generated face presented as a real person.

## 4. Animation — restrained
Per beat, image-to-video on fal, FLUX 3 Max by default (Omni Flash only when a change inside a piece is the point,
with the reason noted), as in `collage-broll-explainers` Gate 3. Clip length = beat duration + 0.5 s.
Motion is "a camera exploring a collage plus one living detail": slow 2D push (3–5%), layer parallax, smoke/cloud/
water as the single moving element, pieces sliding in and settling. Every prompt forbids: camera shake, 3D rotation,
face or text morphing, style drift; elements stay flat paper. Review every clip; budget ~15% regenerations.
Cost before stage 3: `beats × (image price, or free on a subscription) + beats × fal price of one clip (check fal_pricing) + regen 15%`;
state it and wait for approval.
Cheaper alternative per beat: animate the still in Remotion itself (parallax layers from a cut-out, push-in) — free.

## 5. Music
ElevenLabs `compose_music`, prompt + `force_instrumental`, no composition_plan; STT-check the bed. Formula:
`{mood} {texture}, {tempo}, {instruments that fit the subject}, {arc}`. The bed's build must not fight the film's arc.
~12 dB under the voice with ducking.

## 6. Assembly
Remotion composition: clips in order conformed to beat durations, voice track, music, captions in code (Vazirmatn for
Persian), keyword cards from `caption`, logos per project rule, end card with the next-video teaser. Master and QC per
`ai-video-production` (loudness, safe zones, sync). QC watch-list: caption/voice drift, music too loud, visibly
looping motion, style drift between beats — fix at the stage that caused it.

## Relation to other skills
`collage-broll-explainers` = one 5 s collage line inside any reel (its three gates still apply per clip here).
`explainer-craft` = narration and shot craft. `shot-recipes` = coded moves for keyword cards and transitions.
`lemo-opuscar` = when another film style suits the topic better than collage.
