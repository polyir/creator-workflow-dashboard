---
name: effekseer
description: Real-time particle effects (glow, sparks, rings, beams, trails, bursts, flame, lightning) from Effekseer, rendered frame-accurately inside Remotion with the Effek kit in kit/. Use when a video needs a particle or light effect layered over footage, a 3D scene or motion graphics — a hit/impact flash, a glowing ring under a title, energy beams between map points, sparks on a reveal, a magic/aura trail — or when the user names Effekseer, .efk/.efkefc files or a particle effect. Free (no generation cost). Not for whole generated shots (use fal) or flat 2D shape animation (plain Remotion).
---

# Effekseer particle effects

Effekseer (MIT, github.com/effekseer/Effekseer) is a particle-effect editor plus runtimes. We use **only its WebGL runtime inside Remotion**; the editor's command line (`-cui`) only converts files and cannot render video.

Written against **Effekseer 1.80.8** (release tag `1808`). The WebGL runtime makes no network calls except loading the effect files you give it.

## Files

- Kit component: `kit/Effek.tsx` (in this skill folder). Copy it into the production's `remotion/src/`.
- Runtime (not bundled): download `EffekseerForWebGL1.80.8.zip` from the official Effekseer releases and put `effekseer.min.js` and `effekseer.wasm` under the production's `public/effekseer/`.
- Effects (not bundled): take `.efk` files from the official samples or openly licensed packs and put them under `public/effects/`, keeping their `Texture/` and `Model/` folders, because effects find textures by relative path. Check each effect's licence before publishing.

## Usage

```tsx
<AbsoluteFill>
  <OffthreadVideo src={...} />
  <Effek camera={{pos: [0, 4, 40]}} seed={3} plays={[
    {file: 'effects/Simple_Ring_Shape1.efk', at: 0,  pos: [0, 6, 0]},
    {file: 'effects/Laser01.efk',           at: 12, pos: [-6, -6, 0], scale: 1.5, color: [255, 200, 120, 255]},
  ]} />
</AbsoluteFill>
```

- `at` = start frame in video frames. Effekseer ticks at 60/s; the kit converts.
- `blend="screen"` (default) is for light effects over footage: no black boxes, black means transparent. Use `blend="alpha"` only for smoke or other dark effects.
- Camera units are Effekseer/three units. Move the camera or `pos` until the effect frames correctly, then check stills at several frames.

## Rules and traps (tested 23 Nov 2026)

- **Always render with `--gl=angle`.**
- **Deterministic.** Each frame re-simulates from tick 0 with a per-instance seed (`handle.setRandomSeed`), so parallel and out-of-order rendering match exactly; the same frame rendered twice is byte-identical. Cost grows with the frame index, so keep each `<Effek>` inside a `<Sequence>` near its effect, not one layer for a whole 2-minute video.
- `setRandomSeed` belongs to the **handle**, not the context (the d.ts lists it under the handle).
- Without screen blend, sprites whose textures have no alpha (e.g. `Laser01`) draw black squares on a transparent canvas.
- New effects: author them in the Effekseer editor (Mac app in the release `Effekseer1.80.8Mac-arm64.zip`, ~99 MB, not installed) or take them from openly licensed packs. Record the licence and author in the production's credits. `.efkefc` (editor format) must first be exported to `.efk`, either from the editor or with `Effekseer -cui -in x.efkefc -o x.efk`.
- The calling project's design rules come first: effects support the sentence instead of decorating it.

In the storyboard, write one line saying which beat uses which effect, or that Effekseer was considered and not used.
