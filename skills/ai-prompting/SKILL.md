---
name: ai-prompting
description: Prompt-writing knowledge for generative image, video and voice models, distilled from the models' OFFICIAL prompting guides (FLUX 3 video + image, Veo 3.1, Kling 3.0, Seedance 2.0 and 2.5, Nano Banana 2 / Pro, ElevenLabs Eleven v4) plus field-tested ad structures (UGC five beats, six-shot product list, one-move camera rule, fix list, cost guard). Use whenever you write, fix, audit or translate a prompt for an AI image, image-to-video, keyframe, reference-to-video, video-edit, TTS or audio-tag job, plan shots for one, or pick between these models by prompt syntax. Pairs with ai-video-production (pipeline, prices, project rules); the deep-dive prompt skills visual-video, visual-image, seedance2-prompting and seedance-25-prompting go further on one model family.
---

# AI prompting — official guides, condensed

Read on 2026-11-15 from each vendor's own guide (sources at the end). Guides change: re-check the model's page before a large batch, and trust the API schema (`fal_model_schema`) over this file for parameter names.

**Project rules win.** If the project says audio comes from a dedicated audio tool, no readable text in generated images, every video starts from an approved reference image, or caps spend — those rules override every vendor tip below (e.g. you then switch native audio off and write "no dialogue, no music, no on-screen text, no subtitles" instead of writing dialogue for the video model).

## 1. Rules every official guide agrees on

1. **Describe what a camera could see.** Concrete nouns and verbs, visible motion, named light source. "Swirling blue particles with a soft glow", not "magic".
2. **Drop empty boosters.** "cinematic, stunning, epic, 8K, masterpiece" give the model nothing to draw (BFL, fal/Seedance, the PDF pack all say this). At most one realism cue.
3. **Positive framing for visible content.** "an empty plain" beats "no buildings" (Veo, FLUX, Nano Banana). Negatives *do* work for tracks and artefacts: "no music", "no subtitles", "no on-screen text", "no BGM", "no drift, no flicker" (Seedance 2.5 official).
4. **Front-load what matters.** Models follow the first 2–3 instructions best and drop requirements beyond ~8. Subject + action first, style last.
5. **One framing, one camera move, one main action per shot / sentence.** Two moves in a short clip looks messy; over-stuffing kills motion coherence (BFL).
6. **Name every reference and its job.** "Image 1 is the first frame", "Image 2 defines the jacket", "Video 1 defines the camera move only — do not use its subject". Never rely on text written inside an image to map identities.
7. **Same identity = same reference image + same wording every time.** Repeat the full identity block in every prompt of a multi-clip sequence.
8. **Describe weight and contact** to fix floaty motion: feet hit the ground, the cup lands on the table, the mug slides and tips.
9. **Test cheap, then spend.** Lock the look with a short low-res/draft clip, then render the long high-res version once. Budget 3–4 tries per finished UGC-style shot.
10. **Generation parameters (duration, ratio, resolution) go in parameters, not in the prompt** — except where a guide's syntax uses timestamps.

## 2. Model cheat-sheet

| | Prompt shape | Dialogue | Sound | Multi-shot | Length / res |
|---|---|---|---|---|---|
| **FLUX 3 video** | `[camera] shot of [subject] [action] in [environment]. [details]` or labelled fields | name speaker + quote words; off-screen = `voiceover:` | 4 layers: Dialogue, Ambience, Effects, Music | timesteps, `HARD CUT` | 5–20 s or auto; hd → uhd (upscales of the same take) |
| **Veo 3.1** | cinematography + subject + action + context + style/ambiance | in quotes | `SFX:` and `Ambient noise:` | `[00:00-00:02]` lines | 4 / 6 / 8 s; 720p / 1080p; 16:9 or 9:16 |
| **Kling 3.0** | subject, action, scene, camera, lighting, mood | label speaker; keep name + line + delivery together | describe the place's sounds plainly | setting first, then `[Shot 1: Wide shot] …` | check the app; 4K mode exists |
| **Seedance 2.0** | subject + motion required; environment, look, camera, audio optional | double quotes, short | name sounds; say "no music" or you get music | write "cut to"; responds to shot numbers, not timestamps | 4–15 s or auto; 480p/720p/1080p |
| **Seedance 2.5** | one-sentence summary → timed plot → constants | `Character's line (emotion): "…"` | positive, plus "no BGM" / "no audio" | integer-second timestamps or `Shot N` | up to 30 s; ratio 0.4–2.5 via inputs |
| **Nano Banana 2/Pro** | strong verb + subject, action, location, composition, style, as prose | — | — | — | 0.5K (NB2) / 1K / 2K / 4K; up to 14 refs |
| **FLUX 3 image** | medium, subject, setting, light, framing/detail, as sentences | — | — | — | up to 10 refs ("image 1"); 768sq → 4k |

## 3. FLUX 3 video (Black Forest Labs; fal: `flux-3-max/*`)

- Modes: **t2v** (prompt only); **i2v** with `keyframes` — one image = opening frame, two = start and end, up to ten `[seconds, image]` pairs pinned on the timeline and interpolated into one continuous shot; **v2v** continues from the last frames of `start_video` (prompt the *next beat*, no cut: "she takes his hand and pulls him through the lantern-lit alley"). Video Edit is a separate endpoint (`video` + `prompt`).
- Parameters: `resolution` hd (default) / fhd / qhd / uhd — higher tiers **upscale the same generation**, so you can approve at hd and upscale the keeper; `duration` 5–20 or `auto`; `aspect_ratio` auto, 21:9 … 9:21; `generate_audio` **on by default** (set `false` when audio comes from elsewhere); `draft` for cheap tests (always hd).
- Three prompt formats: (a) one-liner; (b) labelled fields — Camera shot · Subject + action · Depth of field · Lighting + palette · Motion · Style; (c) timesteps — 2–3 beats per 5 s, `HARD CUT` marks an angle change.
- Multi-shot schema: Core summary → Scene (per shot: setting, light, DoF) → Subject description (word-for-word identical across shots) → Dynamic narrative (timecoded camera + action) → Audio (per shot) → Style and colour.
- With i2v the still already sets look and identity: the prompt should spend its words on **motion and camera**, not re-describe the picture.
- Audio template: `[shot and action]. Dialogue: [speaker + exact words]. Ambience: [concrete sources]. Effects: [tied to visible actions]. Music: [style, pace, mix role].` A quoted line with no visible speaker can render as on-screen text — add "no on-screen text, no subtitles". Timing cues are targets; if a line is cut, shorten it or raise duration.
- Camera words it reads: wide, medium close-up, close-up, low-angle, first-person, wide aerial, overhead drift, locked-off, push-in, slow dolly, tracking shot, handheld follow, pan, telephoto, shallow / deep depth of field.

## 4. Veo 3.1 (Google)

- Formula, in order: **[Cinematography] + [Subject] + [Action] + [Context] + [Style & Ambiance]**. Example shape: "Medium shot of a tired worker rubbing his temples at a 1980s computer at night, lit by fluorescent tubes and monitor glow, retro slightly grainy film look."
- Camera: dolly, tracking, crane, aerial, slow pan, POV. Composition: wide, close-up, extreme close-up, low angle, two-shot. Lens/focus: shallow depth of field, wide-angle, soft focus, macro, deep focus.
- Dialogue in quotes (`A woman says, "We have to leave now."`). `SFX: thunder cracks in the distance`. `Ambient noise: the quiet hum of a starship bridge`.
- Multi-shot in one clip: one line per slice, `[00:00-00:02] Medium shot from behind…`, `[00:02-00:04] Reverse shot… SFX: …`; `Emotion:` tags allowed inside a slice.
- **Ingredients to video**: reference images of character / object / setting, then "Using the provided images for the detective, the woman and the office, create a medium shot…". Reuse the same refs across shots for a steady person or product.
- **First and last frame**: give start and end images; the prompt describes the camera path between them (e.g. a 180° arc) and the audio.
- No negative field — describe what you want. 4 / 6 / 8 s, 720p or 1080p, 16:9 or 9:16. Nano Banana makes the keyframes, Veo animates between them.

## 5. Kling 3.0 / 3.0 Omni (Kuaishou)

- Framework (not a formula): **Subject, Action, Scene, Camera, Lighting, Mood**, in plain visible language.
- Camera: close-up, wide, low angle, slow push-in, pan, tilt, tracking, dolly-in; framing: extreme close-up, medium close-up, full body, establishing wide; composition: centred, rule of thirds, off-centre. Tie pacing words to beats: "slow push-in as she thinks", "quick cut to a close-up reaction".
- Multi-shot: *Automatic* — describe scene, dialogue, coverage and rhythm, the model picks angles; *Custom* — set the setting first, then `[Shot 1: Wide shot] action…`, `[Shot 2: Medium shot] …`, ending with one global style line.
- Native audio (dialogue + SFX + ambience in one pass); dialogue: clear speaker labels, keep name, line and delivery together. Languages: Chinese, English, Japanese, Korean, Spanish.
- Consistency: Element Reference / Element Library with clean, high-quality images; keep clothing, hair, props and role wording fixed while scene and camera change.
- On-screen text: exact words + placement + surface + camera distance, short. Older Kling (2.6) has a dedicated negative-prompt field; 3.0's guide doesn't cover negatives. Audio toggles can double price — check.

## 6. Seedance 2.0 (fal guide) and 2.5 (BytePlus official)

**2.0**
- Required: subject (concrete) + motion (verbs and a motion path: "dropping into a low spin, skirt flaring, then snapping upright"). Give physics a consequence ("leaves scatter on each impact"). Optional layers: environment, look, camera, audio.
- Camera words it reads cleanly: dolly, pan, tilt, crane, push-in, rack focus, locked-off, handheld, low angle, long lens, macro.
- Dialogue in double quotes, short; split long speech across cuts. Name every sound; **say "no music / no score / no voiceover"** or it scores the clip. Write cuts yourself: "cut to…".
- 4–15 s or `auto`; test at 5 s, 720p, then go longer. On-screen text: exact words in quotes + placement and type style.
- Responds to **shot numbers, not timestamps**. Skeleton: subject + action → environment + look → camera → `Audio:` line with explicit sounds and "no music".

**2.5 / 2.5 flash** (up to 30 s; refs: 2.5 = 30 images, 10 videos, 10 audio; flash = 10 / 5 / 5)
- Structure: (1) **asset mapping** by upload order ("Image 1 is the knight; Images 3–4 are Character 2 and use the voice of Audio 2"); (2) **one-sentence summary** — subject + location + event + genre/style + camera; (3) **detailed plot** by timestamps (`0-3s… 3-7s…`, integer seconds, no gaps) or `Shot N: [Wide shot, locked-off, eye-level]`; (4) **constants** — camera, environment, sound and atmosphere that hold throughout.
- Locked tasks (ratio, sometimes duration, follow the input): **editing** (prompt needs an edit trigger: add / remove / replace / change to; describe A → B, timestamps for partial edits; duration −1, ratio adaptive), **first/last frame** (`content.role = first_frame/last_frame`; same ratio for both images), **extension** (trigger: extend forward/backward, continue). Prefer mov output for edits/extensions.
- Unlocked: references, multi-panel storyboards (≤ 15 panels, simple line art, no text on the board; loose alignment) and **keyframes** ("Use Images 1 to 7 in order as keyframes" in the first sentence; strict alignment).
- When a reference already shows the action/camera, just say "strictly follow the actions and camera movement of Video 1" — don't re-describe it.
- Niche camera terms: term + plain explanation ("Rack focus: focus shifts from the foreground trees to the character behind"). Transitions: give the moment and method ("at 5 s, left wipe with a natural dissolve").
- Actions: general for most, specific only for a few memorable ones; expressions as descriptive sentences, not idioms.
- Known failures and official fixes: glowing eyes on strong emotion → "normal human eyes; no glowing eyes" as top negative and neutral words ("amazed", not "fanatical"); wrong character ↔ reference mapping → upload refs in the order subjects first appear; misspelled text → spell letter by letter or supply the text as an image; subtitles despite "no subtitles" → don't repeat dialogue words or attach per-word direction, use `Name's line (emotion): "…"`, and never feed a reference video that has subtitles; complex combined tasks → split into a reference pass then an edit pass; edit output ~0.33 s short → input frame count 8n+1; bad JPG chroma subsampling → `ffmpeg -i in.jpg -pix_fmt yuvj420p out.jpg`.
- 2.5 looks different from 2.0 on the same prompt; to keep a 2.0 look, extend a 2.0 clip with 2.5 (mov).

## 7. Images: Nano Banana 2 / Pro (Google) and FLUX 3 image (BFL)

- **Nano Banana** (NB2 = Gemini 3.1 Flash Image, Pro = Gemini 3 Pro Image): start with a strong verb; write a narrative, not a keyword list; frameworks — *text-to-image*: subject, action, location, composition, style; *with references*: [references] + [relationship instruction] + [new scenario] ("use the napkin sketch for the shape and the fabric photo for the texture; render an armchair in a sunny living room"); *editing*: say what must stay the same, text-defined masking ("Remove the man from the photo"); *text*: words in quotes + font style, one prompt language, name the target language. Creative direction that works: named lighting setups (three-point softbox, chiaroscuro, golden-hour backlight), camera/lens/film ("shot on a disposable camera", "1980s colour film, slightly grainy"), and named materials ("navy blue tweed"). Up to 14 refs; 0.5K (NB2 only), 1K, 2K, 4K; ratios 1:1 … 21:9 (+ extreme 1:8 / 8:1 on Flash preview).
- **FLUX 3 image**: medium → subject → setting → light → framing/detail, as finished sentences; no quality tags; **no negative-prompt field** — rewrite positively ("an empty promenade"); edits as instructions ("Remove the cat from the sofa"); refs as "image 1", "image 2" with a stated purpose ("Turn image 1 into the style of image 2"), up to 10; text in quotes with position and typeface; no seed/guidance fields, so repeat runs differ.
- **For video keyframes**: one subject, clean background where identity matters, the exact ratio of the final video (first/last frames must share it), and no text or logos unless the project allows it.

## 8. Voice: ElevenLabs Eleven v4 (and v3)

- Audio tags in square brackets, before or after the words: `[whispers]`, `[sighs]`, `[laughs]`, `[sarcastic]`; descriptive and stackable: `[low, steady voice, restrained urgency]`, `[gentle laugh, then sincere]`. Describe a **voice quality**, not a noise, or it may render a sound effect. Match tags to the voice (a grave voice won't `[giggle]` well). v4 follows tags more reliably than v3, still imperfect.
- **No SSML** on v4/v3 (no `<break>`). Pauses: punctuation, `...` (hesitation, weight), dashes (short pause, less consistent), `[pauses]`, `[brief pause]`, sentence structure. Exact pauses → cut in the edit.
- Emphasis: CAPITALS and normal punctuation (? !). Emotional guide text written as prose gets spoken aloud — use tags instead, or cut it in post.
- Settings: Stability (lower = more expressive, higher = steadier), Similarity (higher = closer to the voice, less natural); Style and Speed sliders are not on v4. Professional clones: v4, start Clone Strength at 0 %.
- Dialogue: `Speaker 1: [excitedly] …` lines, one library voice per speaker; interruptions with em-dashes.
- Normalisation: write numbers, dates, times, currencies, units and URLs **as words** yourself; state date formats explicitly.
- Pronunciation on v4: IPA between slashes inline (`/ˌbaɪoʊˈkemɪstri/`, with stress marks), only on words that need it; regenerate and pick. Alias dictionaries (`<lexeme><grapheme>UN</grapheme><alias>United Nations</alias></lexeme>`) in Studio/API; case-sensitive, first match wins.
- 90+ languages via `language_code`. Cross-language output loses the source accent by design; `[strong X accent]` may guide it. Persian TTS text on v4 goes without diacritics unless the owner asks for one word (see ai-video-production `references/audio.md`).

## 9. Ad structures (field-tested, from a small-brand prompt pack)

**UGC = a person talking about the product, filmed like a phone video.** Five beats: hook (first 2 s: reaction, bold line or product in hand) → problem → product moment (in use, close up) → proof (a visible change) → one call to action. 15 s = hook 2 s, product 8 s, CTA 5 s; 30 s = all five, ~5–6 s each.
- Spoken, short sentences, in quotes; long speech loses lip-sync — split across cuts. Say who holds the phone: selfie, phone on a stand, or a friend filming. "Handheld phone feel, morning light, no music."
- Check hands, holding and objects in every take (a saucer moving while the cup stays still is a classic failure).

**Six-shot product list — one camera move per shot, always name the light source** (window light, softbox, warm lamp):

| Shot | Describe | Move |
|---|---|---|
| Hero | product, clean background, main light | slow push-in |
| Detail | texture, label, one feature | macro, slow slide |
| In hand | a hand holding it, natural grip | locked-off |
| In use | the product doing its job | tracking |
| Lifestyle | the product in a real setting | slow pan |
| End card | product + space for the logo | locked-off |

**Camera moves in one line:** push-in = closer, builds focus · pull-out = back, reveals setting · orbit = circles, good for products · tracking = moves alongside · pan/tilt = turns from one spot · handheld = slight shake, feels real (UGC) · locked-off = still, clean, calm · top-down = straight down, food and flat-lays.

## 10. Fix list (general practice, not guarantees)

| Problem | Try |
|---|---|
| Product warps / changes shape | clean product reference image; identical product wording every time |
| Text melts or misspells | few words in quotes, or add text in the editor (safest); Seedance 2.5: letter-by-letter or text image as reference |
| Face drifts between shots | same reference image; write the shot list yourself; repeat the identity block |
| Jittery or floaty motion | describe weight and contact; one camera move |
| Weird hands / objects | inspect every clip (incl. the last seconds) and re-roll; avoid fine hand gestures on cheap models |
| Unwanted music / subtitles | say "no music", "no subtitles", "no on-screen text"; remove subtitles from reference videos |
| Model ignores later instructions | shorten; move the critical one to the first sentence; ≤ ~8 requirements |

## 11. Cost guard

- Plan cards quote the **smallest** setting ("67 videos" = 5 s at 480p). Ads need ≥ 720p.
- Example real burn (Higgsfield, Seedance 2.5): 5 s 720p = 35 credits, 5 s 1080p = 60, 30 s 1080p = 360 (Oct 2026).
- Budget re-rolls: a finished 30 s ad can take 3–4 tries, more for UGC.
- Lock style on a short low-res clip (FLUX `draft`, Seedance 5 s 720p, Veo Lite), then one final render. FLUX tiers above hd upscale the same take — approve at hd.
- Subscription credits expire in quiet months; pay-as-you-go (fal, KIE) doesn't. Native audio often costs extra — turn it off when audio comes from elsewhere.

## Deeper skills

| Skill | Use for |
|---|---|
| `visual-video` | dramaturgy-first video prompts, storyboards, shot cards, Seedance/Kling/Veo model files |
| `visual-image` | Nano Banana / GPT Image prompts, de-slop realism, text rendering, edits, industry patterns |
| `seedance2-prompting` | Seedance 2.0 `@Image1` reference system, time-segmented prompts, extension/edit patterns |
| `seedance-25-prompting` | Seedance 2.5 production (French-language skill; prompts come out in English): UGC realism layer, 50-ref kits, editing/extension, debug list |

## Sources (official unless noted; read 2026-11-15)

- BFL FLUX prompting: docs.bfl.ai/guides/prompting_summary (video overview, text-to-video, audio, camera terms, FLUX 3 video API, unified image basics)
- Veo 3.1: cloud.google.com/blog/products/ai-machine-learning/ultimate-prompting-guide-for-veo-3-1 (Oct 2025)
- Kling 3.0: kling.ai/blog/kling-ai-prompt-guide (Aug 2026)
- Seedance 2.0: fal.ai/learn/tools/seedance-2-0-prompting-guide (fal article, Jun 2026)
- Seedance 2.5: docs.byteplus.com/en/docs/modelark/seedance-2-5-prompt-guide (updated 2026-11-15; BytePlus also ships an `sd25-pe` skill via npx — not installed)
- Nano Banana 2 / Pro: cloud.google.com/blog/products/ai-machine-learning/ultimate-prompting-guide-for-nano-banana (Mar 2026)
- ElevenLabs: elevenlabs.io/docs/overview/capabilities/text-to-speech/eleven-v4 and /docs/best-practices/prompting
- Ad structures, fix list, cost guard: "Generative AI Prompt Pack" (Roy Tan, Oct 2026; third-party)
