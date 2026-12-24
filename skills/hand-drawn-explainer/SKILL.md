---
name: hand-drawn-explainer
description: Hand-drawn whiteboard explainer — a line-art picture is inked stroke by stroke in sync with the narrator, region by region ("semantic islands"), then its colour fades in; built with the project's free kit (this folder, kit/: trace.py + DrawOn.tsx in Remotion). Use when a passage reads best as "drawn while explained": a story of one person, cause → consequence, then → now, a method or a parable (parables, history beats), when the user says «دست‌نویس»، «وایت‌برد»، «همین‌طور که حرف می‌زند بکشد», or mentions hand-drawn explainer / Nikola. Not for real footage, data-heavy shots (use infographic + shot-recipes) or painterly film styles (lemo-opuscar). Our own version; ideas from hi-nikola/hand-drawn-explainer-video-nikola, none of its code or TTS used.
---

# Hand-drawn explainer

A picture that is drawn while the narrator explains it. The viewer watches the idea being built; it is the calm,
trustworthy register (story, parable, cause and effect), the opposite of a punchy kinetic reel.

Ideas from hi-nikola/hand-drawn-explainer-video-nikola (Apache-2.0, commit 3ee5d1c): voice first, one drawable
scene per narrative event, semantic islands, Persian/Chinese text never drawn by the image model. Its renderer,
Volcengine TTS and Windows scripts are not used; this kit is a separate, small implementation. See `BUILT_FROM.txt`.

## Kit (free, local)
- `kit/trace.py <line.png> <out.json> [--regions regions.json] [--threshold 0.55] [--turd 8] [--ltr]`
  potrace turns the dark ink of a line-art image into stroke outlines, grouped by region (in drawing order) and
  chained nearest-neighbour from the top-right (RTL hand; `--ltr` for left start). Needs `potrace` and Pillow.
- `kit/DrawOn.tsx` — copy into the episode's `remotion/src/`.
  `<DrawOn data="hand/s1.json" color="hand/s1_color.png" schedule={[{start, dur}, …]} />`: one slot per region from the
  real voice timeline; each stroke gets time in proportion to its length; outline first, ink fill, pen tip follows,
  then the colour image fades in per region. Deterministic per frame.

## Workflow
1. **Script and voice first.** Approved script → narration (ElevenLabs or your TTS) → word
   timestamps. The real audio decides how much can be drawn: each region needs ~2.5–4 s of visible drawing plus
   ≥ 0.5 s of looking at the finished region. Not enough time → simplify the picture, merge, or split into the next
   scene. Never speed up the hand to cover it.
2. **One scene = one narrative event (4–8 s).** A 60 s reel is roughly 6–10 scenes on the same paper, with the same
   character design, palette and camera direction. Use 2 semantic islands only when a sentence has a real two-stage
   relation (cause → result, before → after, person → institution); 3–4 islands only when asked. Three+ separate
   events → separate scenes.
3. **Picture (image job).** Two files per scene from the same generation/edit:
   - `sN_color.png` — the final coloured illustration;
   - `sN_line.png` — the same drawing as clean black line art on white (ask for an edit of the colour image that removes
     the fills and keeps only outlines, or generate line art first and colour it as an edit).
   Use whichever image generator the project allows, after a cost estimate if it is paid. Get the colour still approved before
   tracing (it is the "reference image" for this shot).
   Prompt skeleton (English, no text in the image):
   ```
   Vertical 9:16 hand-drawn editorial illustration on warm off-white paper. [Scene: who, doing what, with which
   few props; everyday setting that fits the audience]. Clear dark ink outlines, limited flat colour fills, low texture, generous empty
   paper. [Islands: right island = first stage …; left island = second stage …; 6–10% clean vertical gutter between
   them, nothing crossing it — no ground line, wire, shadow or arrow.] Keep the bottom 20% and the top 12% empty paper.
   No text, letters, numbers, logos, fake writing, dense hatching, halftone, crayon noise, photographic texture.
   ```
   Islands follow the reading direction of the audience (right → left for Persian; pass `--ltr` for left → right).
4. **Regions.** Write `sN_regions.json` in image pixels, in narration order: `[{"id":"cause","x":…,"y":…,"w":…,"h":…}, …]`.
   Boxes sit in the gutters, never cut a face, hand or key prop. Leftover strokes outside all boxes are drawn last.
5. **Trace.** `python3 trace.py sN_line.png public/hand/sN.json --regions sN_regions.json`. Check the stroke count:
   very few huge strokes = too connected (raise threshold or simplify the art); thousands of tiny ones = texture noise
   (raise `--turd`, simplify).
6. **Compose.** Place `DrawOn` in the shot, schedule from the voice timeline (region start = the word that names it).
   Persian keywords, numbers and names are a separate code text layer (Vazirmatn) appearing after their region is
   inked — never part of the image. Captions as usual.
7. **QC (stills every 0.5 s + full watch):** first frame is clean paper (nothing from the future leaks); new ink
   appears next to the pen tip; finished regions stay; later regions never appear early; the final frame equals the
   approved colour image and holds ≥ 0.5 s; the pen never jumps wildly or lags behind; no big black blobs from texture.

## When not to use
Real footage or speaker clips; shots carried by numbers or charts; when the series has a fixed visual template; fast punchy hooks (use the hand-drawn look after the hook, not instead of it).
