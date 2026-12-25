# Production workflow

1. Script → owner approval.
2. Voice → stills → video → assembly → QC.
3. Review → upload → publish, each with the owner's approval.

## Image skills

Check `SKILLS.md` and note in the storyboard which skill is used where.

## OpenMontage

Optional. Use it only if it is installed; project rules come first.

## Choosing between equal options

Pick titles and hook variants yourself and log the choice in `DECISIONS.md`. New copy, facts, spend and publishing belong to the owner.

## Building the video

Use the services listed in the run instructions; none of the steps needs a particular vendor.

1. Make `<code>/media/`. One narration file per scene (`bin/media.mjs voice`).
2. One 9:16 picture per scene (`bin/media.mjs image`), or a clip when a video service is connected.
3. Optional music bed (`bin/media.mjs music`).
4. Write `<code>/storyboard.json` and run `bin/assemble.mjs` to get `<code>/<CODE>.mp4` with captions.
5. Watch a few frames before asking for review.
