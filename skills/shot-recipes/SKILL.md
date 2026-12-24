---
name: shot-recipes
description: A shot-recipe vocabulary for coded motion in vertical reels (Remotion, 9:16) — named moves for openings, camera, data, emphasis, rhythm, transitions and endings, each with when to use it and how to build it — plus the sound-design method (SFX pinned to frames after picture lock, foley before decoration, burst handling, riser→impact→sparkle, offset check) and beat sync to a music bed. Use when storyboarding or animating a shot and you need a concrete move instead of "a nice animation", when a reel needs SFX or music-hit timing, or when the user mentions video-shotcraft or shot cards. Recipes adapted from Vincentwei1021/video-shotcraft (Apache-2.0); its product-promo template, page capture, JianYing export and Upload-Post publishing are deliberately left out.
---

# Shot recipes

A shared vocabulary so a storyboard line can say «کارت: crash-zoom-punch روی عدد» and everyone knows what to build.
All recipes are code-only (Remotion + React, optionally Three.js / Effekseer), deterministic per frame, free.
Ideas adapted from video-shotcraft (Apache-2.0, commit c358f0c); its card source is not copied — build each move
fresh in the episode's Remotion project. See `BUILT_FROM.txt`.

How to use: pick at most one recipe per shot (two if one is a transition), write its name in the storyboard, then
apply `explainer-craft` §2 (hero, light, settle) on top. Keep 9:16 safe zones. Persian text in Vazirmatn, RTL:
anything that "writes", "sweeps" or "scans" across text runs right→left.

## Openings (first 1–2 s; serve the hook, never delay it)
| Recipe | What happens | Good for |
|---|---|---|
| ink-line-open | a thin ink line draws a crosshair/frame, the title stamps in word by word, one second of stillness, then lifts away | serious topics, series openers |
| stroke-segment-build | the headline is split into a dozen disconnected stroke pieces that light up out of order; unreadable for ~70%, then snaps legible | curiosity-gap hooks |
| text-as-mask | a huge bold word cut out of a flat field; footage or texture slides slowly inside the letters | one-word hooks over real footage |
| crane-rise-reveal | start tight on one data row / one face, camera rises and pulls back to reveal the whole picture | "this is one of 40 000" hooks |
| icon-field-colorize | a grey field of small identical units fades in, then a band of colour sweeps through and lights some | scale reveals (people, prisoners, firms) |
| fracture-assemble | a 5×5 tile grid flies in from 3D shards and rings into one poster | dramatic covers, end of series |

## Camera
| Recipe | What happens | Good for |
|---|---|---|
| crash-zoom-punch | wide → fast push to a close-up in ~6 frames; land with a small overshoot or a hard stop | the key number, a name |
| depth-layer-moves | 3 layers slide at different speeds (parallax), settle with the hero centred | maps, collages, archive photos |
| tilt-reveal | a flat plane tilts up from a steep angle to face the viewer | documents, decrees, newspaper pages |
| exploded-view | parts separate along Z, then reassemble | "how the system works" (K desk, institutions) |
| pull-back-isolate | camera pulls away until the subject is small and alone | loneliness, cost, consequence lines |
| bullet-time-freeze | motion freezes, camera arcs around the frozen moment | the decisive moment of an event |
| timeline-travel | camera glides along a horizontal time axis; each tick pops a card as it passes (RTL: travel right→left) | history, chronology |

## Data and numbers
| Recipe | What happens | Good for |
|---|---|---|
| counter-to-scale | big number counts up, then morphs into a felt-scale comparison | every key statistic |
| needle-sweep | gauge needle sweeps the full arc (self-test), falls back, settles on the value | indices, inflation, pollution levels |
| live-chart | the line writes itself at the right edge with occasional spikes; the current point glows | prices, exchange rate, stock index |
| before-after-scrub | two versions stacked; a divider whips across, then slowly scrubs | then/now, promise/reality |
| scroll-brake | a long list scrolls very fast, decelerates exponentially and stops exactly on one row | "out of all of these, this one" |
| unit-matrix | ordered grid of units lit or dimmed on the beat | proportions (1 in 5…) |

## Emphasis (budget: see explainer-craft — one per shot, set pieces ≤2 per video)
| Recipe | What happens | Good for |
|---|---|---|
| spotlight-sweep | dark stage, a light beam sweeps; things light only while lit | revealing a hidden actor or document |
| sheen | one pass of light across the hero | finishing a reveal |
| scan-bracket-sweep | a document lands centred, four L-brackets snap to its corners, a scan band passes | evidence, leaked papers |
| reticle-lock-on | four corner marks fly in, overshoot and lock on a target | naming someone responsible |
| slam-entrance | the hero slams in with perspective, tiny screen settle | verdicts, totals |
| riso-misregistration-hit | on impact the title splits into two offset ink colours for 2–3 frames | punchlines |
| flyline-arc | glowing arcs connect points (pair with Effekseer for the glow) | money flows, connections on a map |

## Rhythm
| Recipe | What happens | Good for |
|---|---|---|
| jump-cut-punch-in | same framing, three hard jumps closer, no tween | escalating three-part lists |
| flash-freeze-crops | three white flashes, each a hard cut to a different crop of the same image | archive photos |
| comic-panel-split | diagonal panels slice in showing the same subject from three angles | multiple perspectives |
| quad-split | 2×2 grid, four micro-scenes run in parallel | "meanwhile" moments |
| speed-ramp-freeze | movement flows, freezes for an annotation circle, then resumes | marking one detail in footage |
| trailer-bumper | three 9-frame cuts + one beat of black silence | cold opens |

## Transitions
| Recipe | What happens | Good for |
|---|---|---|
| bottom-push-stack | the new scene pushes up from the bottom and physically shoves the old one out | section changes (vertical feels native in 9:16) |
| circle-match-iris | an iris opens from the centre of a round element; the new scene has a round element in the same place | sun → coin → face matches |
| card-flip-reveal | a card flips 180° on Y; the back is the next scene | myth / fact |
| theme-sweep | a diagonal boundary sweeps and re-skins the scene as it passes | cold→warm colour arc  |

## Endings
| Recipe | What happens | Good for |
|---|---|---|
| grain-dissolve | the line bursts into boiling grain that condenses into the next text | end teaser line |
| strip-away | the interface/scene evaporates layer by layer from the edges to the centre | quiet endings |
| group-photo | every element of the video flies back around the logo lockup | series finales (logos per project rules) |

## Taste rules
- Breathe after key information: a landed headline or number holds ≥ 1 s. Ease, don't sprint: first versions go one
  notch slower; a main action arc is ≥ 3 s.
- Speed comes from acceleration, not constant speed; group motion follows a physical metaphor and ends with a pause.
- Full-frame impacts (screen shake, scale pump, flash frames) at most 3 per video; beat hits land on the hero layer.
- Steady camera by default; no fake handheld shake.
- One opening hero with a complete action arc beats a crowd dancing.
- Flying elements land in a real slot of the layout, never hovering above it.
- Readable text: captions ≥ ~5% of frame height, secondary text ≥ ~3%, measured on the final pixels.
- Render stills and look at them yourself before showing anything.

## Sound design
With ElevenLabs: SFX via `text_to_sound_effects`, music via `compose_music` with prompt + `force_instrumental`
(a composition_plan can produce whispered words). Openly licensed audio (for example from Openverse) is the free
fallback, with credits.

1. Note action, material, duration and character in the storyboard; pin SFX to frames only after picture lock.
   When the timeline moves, re-pin the whole list.
2. Lay the music bed first (≈12 dB under voice with ducking); then pin only what the
   picture does that the music does not. Do not double a strong drum hit with an impact.
3. Foley before decoration: the sound of the actual action (paper slide, stamp, pen, coin, door), trimmed to exactly
   the action's length. Choose by the film's genre, not by the event — serious documentary vocabulary, modern and fresh.
4. Bursts (a counter, five cards landing): alternate two samples, step the volume down, tighten the gaps — never the
   same sample at the same loudness (machine-gun effect).
5. Closing gesture of a shot: riser → impact → small sparkle; use sparingly.
6. Alignment: measure once per render pipeline the offset between designed and heard hit (Remotion + codec), and per
   file the delay from file start to the transient peak; subtract both when pinning. Keep a short table in the
   episode's `audio/` notes.
7. Never write "listened" for a sound you only filtered by description; STT-check every music bed (whispered words).

## Beat sync to a music bed (only when the cut is music-led)
- Do not trust a beat tracker's tempo number; fit a straight line to the detected beat times to get the true period
  and phase, then write the timeline in beat numbers, not frames.
- Map the energy: where the bed is full, where it breaks down, and the 2–3 strongest hits (open, climax, end) —
  those are the only places for full-frame impacts.
- After render, extract the audio and check designed cut times against real transients; report audio error and
  frame-rounding error separately.
