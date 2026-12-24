// Effekseer particle layer for Remotion (runtime EffekseerForWebGL 1.80.8).
// Deterministic: every frame re-simulates from 0 with a fixed seed, so parallel/out-of-order
// frame rendering gives identical output. Render with --gl=angle.
import React, {useEffect, useRef, useState} from 'react';
import {continueRender, delayRender, staticFile, useCurrentFrame, useVideoConfig} from 'remotion';
import * as THREE from 'three';

declare global { interface Window { effekseer?: any } }

let runtimePromise: Promise<any> | null = null;
const loadRuntime = (base: string) => {
  if (!runtimePromise) {
    runtimePromise = new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = staticFile(`${base}/effekseer.min.js`);
      s.onload = () => window.effekseer.initRuntime(staticFile(`${base}/effekseer.wasm`), () => resolve(window.effekseer), () => reject(new Error('effekseer wasm failed')));
      s.onerror = () => reject(new Error('effekseer.min.js failed'));
      document.head.appendChild(s);
    });
  }
  return runtimePromise;
};

export type EffekPlay = {
  file: string;                 // path under public/, e.g. 'effects/Laser01.efk'
  at?: number;                  // start frame (video frames), default 0
  pos?: [number, number, number];
  rot?: [number, number, number]; // radians
  scale?: number;               // uniform scale of this instance
  speed?: number;               // playback speed multiplier
  color?: [number, number, number, number]; // 0-255 tint
};

export const Effek: React.FC<{
  plays: EffekPlay[];
  seed?: number;
  camera?: {pos: [number, number, number]; target?: [number, number, number]; fov?: number};
  runtimeBase?: string;          // folder under public/ holding effekseer.min.js + .wasm
  blend?: 'screen' | 'alpha';    // screen (default): light/glow effects over footage, no black boxes; alpha: smoke/dark effects
  style?: React.CSSProperties;
}> = ({plays, seed = 1, camera = {pos: [0, 0, 30]}, runtimeBase = 'effekseer', blend = 'screen', style}) => {
  const frame = useCurrentFrame();
  const {width, height, fps} = useVideoConfig();
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const ctxRef = useRef<any>(null);
  const effectsRef = useRef<Record<string, any>>({});
  const [ready, setReady] = useState(false);
  const [handle] = useState(() => delayRender('effekseer init'));

  useEffect(() => {
    let dead = false;
    (async () => {
      const ek = await loadRuntime(runtimeBase);
      const gl = canvasRef.current!.getContext('webgl2', {preserveDrawingBuffer: true, premultipliedAlpha: true, alpha: true})
        || canvasRef.current!.getContext('webgl', {preserveDrawingBuffer: true, alpha: true});
      const ctx = ek.createContext();
      ctx.init(gl);
      ctxRef.current = ctx;
      const files = [...new Set(plays.map(p => p.file))];
      await Promise.all(files.map(f => new Promise<void>((res, rej) => {
        effectsRef.current[f] = ctx.loadEffect(staticFile(f), 1.0, () => res(), (m: string, u: string) => rej(new Error(`${m} ${u}`)));
      })));
      if (!dead) { setReady(true); continueRender(handle); }
    })().catch(e => { console.error(e); throw e; });
    return () => { dead = true; };
  }, []);

  useEffect(() => {
    const ctx = ctxRef.current;
    if (!ready || !ctx) return;
    const gl = canvasRef.current!.getContext('webgl2') || canvasRef.current!.getContext('webgl');
    const cam = new THREE.PerspectiveCamera(camera.fov ?? 30, width / height, 0.1, 1000);
    cam.position.set(...camera.pos);
    cam.lookAt(new THREE.Vector3(...(camera.target ?? [0, 0, 0])));
    cam.updateMatrixWorld();
    ctx.stopAll();
    const step = 60 / fps;                     // Effekseer runs at 60 ticks/s
    let n = 0;
    const total = Math.round(frame * step);
    for (let t = 0; t <= total; t++) {
      for (const p of plays) {
        if (Math.round((p.at ?? 0) * step) === t) {
          const h = ctx.play(effectsRef.current[p.file], ...(p.pos ?? [0, 0, 0]));
          h.setRandomSeed(seed * 1000 + n++);           // per-instance seed => repeatable frames
          if (p.rot) h.setRotation(...p.rot);
          if (p.scale) h.setScale(p.scale, p.scale, p.scale);
          if (p.speed) h.setSpeed(p.speed);
          if (p.color) h.setAllColor(...p.color);
        }
      }
      if (t < total) ctx.update(1);
    }
    gl!.viewport(0, 0, width, height);
    gl!.clearColor(0, 0, 0, blend === 'screen' ? 1 : 0);
    gl!.clear(gl!.COLOR_BUFFER_BIT | gl!.DEPTH_BUFFER_BIT);
    ctx.setProjectionMatrix(cam.projectionMatrix.elements);
    ctx.setCameraMatrix(cam.matrixWorldInverse.elements);
    ctx.draw();
  }, [ready, frame]);

  return <canvas ref={canvasRef} width={width} height={height} style={{position: 'absolute', inset: 0, width: '100%', height: '100%', mixBlendMode: blend === 'screen' ? 'screen' : 'normal', ...style}} />;
};
