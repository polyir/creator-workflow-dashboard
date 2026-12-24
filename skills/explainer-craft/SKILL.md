---
name: explainer-craft
description: Craft rules for a narrated motion-graphics explainer — how to write the Persian narration (situation first, one spine, why before how, numbers turned into felt scale, hand-offs between sections), how to cut it into shots (one hero per shot with light, picture units not sentences, continuous action plus a settle before every exit, max 3 s stillness, emphasis budget) and how to check it (fact list for every on-screen literal, 30-second sample before the full build, frame metrics). Use when writing or reviewing the script, storyboard or Remotion shots of an explainer reel, when a draft "feels like a glossary", when a cut feels static or rushed, or when the user mentions anything2explainer. Our own rules distilled from Vincentwei1021/anything2explainer; none of its code is used.
---

# Explainer craft

Our own rulebook for narrated, code-animated explainers. It replaces nothing in the pipeline
(`ai-video-production`, OpenMontage explainer pipeline, ElevenLabs, Remotion); it adds the craft
checks that decide whether an explainer feels intelligent or like a list.

Source of the ideas: anything2explainer (Vincent Wei), read 2026-12-04 at commit 8a2bf43. Its licence is
PolyForm **Noncommercial**, so we copy no code, template, prompt or text from it; everything below is
rewritten for our format (Persian, 9:16, 45–120 s). The Persian examples carry over to any language. See `BUILT_FROM.txt`.

## 1. Narration

Run this pass on the first draft, before any polishing pass.

1. **The one test.** For every sentence: does the viewer now know, picture or feel something new? If not, cut it.
   A 60 s reel has room for about 12–15 sentences; every one must pass.
2. **Start inside a situation, not a definition.** A person, a queue, a bill, a price tag, a scene from Iranian
   daily life. The definition arrives as the answer to a question the viewer already has. Never «در این ویدیو…».
   (This sits under the hook rules in `ai-video-production`; the hook still wins.)
3. **One spine.** The whole script answers one question or follows one journey. Test: if two sections could swap
   places without loss, there is no spine — it is a glossary. Find the throughline before writing more.
4. **Why before how.** For each idea: what goes wrong without it → how it works → what it buys. Cut mechanism
   detail before you cut a «چرا» sentence.
5. **Numbers become felt scale or go.** «۳۰۰ هزار میلیارد تومان» means nothing; «یعنی هر خانوار ایرانی …» does.
   Do the arithmetic in code, never by eye, and keep the source URL.
6. **One analogy, carried.** Use an analogy only if it lets the viewer infer something; keep it for several beats;
   drop it when it stops predicting correctly. No analogy-per-section template.
7. **Voice:** a person who finds this interesting, talking to one smart friend. Plain words, an opinion about what
   matters, honest «تقریباً» / «کسی دقیق نمی‌داند». No textbook register.
8. **Rhythm.** Long explanatory sentence, then a short punch. Mark any three same-shape sentences in a row; rewrite one.
9. **Term after idea.** Explain in plain words first, then «به این می‌گویند …». Every named term must be used again.
10. **Stakes early, reframe at the end.** By ~15 s the viewer knows what is at stake. The last line returns to the
    opening scene with new meaning — then the end teaser for the next video (if the series has one).
11. **Say what the picture cannot.** Narration carries reasons, consequences, judgement; the picture carries
    structure, sequence, quantity. Never «همان‌طور که می‌بینید…».
12. **Hand off at the seams.** End a section on a question or cost the next section exists to close; open the next
    one by naming what was just achieved. Never «حالا برویم سراغ…».

Pre-flight on the finished draft: situation in sentence 1? reorder test? one why per how-cluster? every number felt
or cut? analogy re-used? no announcing or picture-describing lines? three-in-a-row? every term re-used? every seam
motivated? ending reframes the opening?

## 2. From narration to shots

- **Shots follow picture units, not sentences.** A sentence under ~3 s joins its neighbour as a beat inside one shot;
  a shot lasts at least ~4 s (120 frames at 30 fps). Carry an element into the next shot instead of clearing the stage.
- **Beat sync:** a new element appears within −6…+3 frames of the caption chunk / word it belongs to (word times from
  the ElevenLabs timestamps or STT of the final narration).
- **One hero per shot.** One subject that owns at least a third of the content area (in 1080×1920: graphic ≥ ~300 px
  tall or a headline number ≥ ~140 px). Three sizes only: hero / supporting (≤4) / labels (≤6). Small by nature
  (timeline, table, formula) → give it a hero: the big number, the lit current row.
- **Light follows the hero.** Only the hero (and at most one "current focus") glows; light breathes slowly, switches
  on in ~8 frames, goes out before the element leaves. Supporting elements never glow.
- **"Many" is a grid, not confetti.** Quantity = an ordered matrix of dots/units lit on the beat (a unit
  chart), never scattered icons. Background is the background — no debris.
- **Continuous action + settle.** Every caption chunk's verb has a movement that lasts until the next beat (a counter
  running, a line drawing, units lighting). No element sits totally still for more than 3 s, but do not add
  floating/breathing just to beat the metric. After the last beat of a shot, hold 1–1.5 s (30–45 frames) with nothing
  new and no camera move, then exit. "Enter-and-freeze" and "land-and-cut" are both defects.
- **Camera:** about three real moves per minute (push-in, carry-over shift, parallax), 30–45 frames, eased; captions
  and logos do not move with the camera. No camera move inside the final settle. A shot with no other move may use a
  slow 1.0→1.05 push.
- **Emphasis budget.** At most one glitch/flash entrance per shot, only for that shot's key term; everything else
  fades in. The big "set-piece" reveal (sweep of light, slam, Effekseer burst) at most twice per video: the core
  concept's first appearance and, optionally, the ending reframe. List them in the storyboard.
- **Seams:** the outgoing shot's elements reach zero opacity before a hard cut, or the element is carried. Section
  openings reuse the previous section's hero (smaller, moved), not a blank stage.
- **Safe zones:** keep content out of the caption band and the Instagram UI zones defined in `ai-video-production`;
  entrance paths must not cross the caption band.

Write these into the storyboard per shot: frames · beats · picture · motion (ending with «ادامه: …» and «ایست: N فریم»)
· hero + size · light. At the end: emphasis whitelist, set-piece list, camera-move list, fact list.

## 3. Facts on screen

Every number, date, name and Latin term that appears on screen must be in the episode's fact list with a source
(source list / research notes). Not verified → not on screen and not in the voice. Illustrative example data is
labelled «نمونه». Before render, diff the literals in the Remotion source against the fact list (a grep is enough).

## 4. Checkpoints and QC

- **30-second sample before the full build.** Render the opening ~30 s (hook + first section) and show it to the owner:
  style, type size, narration pace, rhythm. Changing it here costs one section; later it costs the video.
- **Narration is frozen before frame-level work.** Changing one word re-times every shot; any late text change goes
  back through TTS and the timeline.
- **Frame metrics after render** (stills every 0.5 s or a contact sheet): longest stillness per shot ≤ 3 s; settle
  before every exit ≥ 30 frames; no shot where the largest object is tiny (< ~15% of content height) for > 1.5 s;
  the hero has its light; nothing in the caption band.
- QC findings are fixed at the stage they came from (script, timeline, shot code), not patched in the master.
