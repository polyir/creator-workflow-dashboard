// Hand-drawn kit: draws a traced line-art image stroke by stroke, region by region, in sync with narration.
// Data comes from kit/trace.py (strokes in drawing order). Deterministic: everything is a pure function of the frame.
//   <DrawOn data="hand/scene1.json" color="hand/scene1_color.png" schedule={[{start: 0, dur: 90}, {start: 120, dur: 75}]} />
// schedule[i] = frames for region i (from the real voice timeline). Inside a region each stroke gets time in proportion to its
// length; the outline is inked first, then filled, then (optional) the colour version of the same image fades in for that region.
import React, {useEffect, useState} from 'react';
import {continueRender, delayRender, Easing, interpolate, staticFile, useCurrentFrame} from 'remotion';

type Stroke = {region: number; len: number; d: string; pts: [number, number][]};
type Region = {id: string; x: number; y: number; w: number; h: number};
type Data = {width: number; height: number; regions: Region[]; strokes: Stroke[]};
export type Slot = {start: number; dur: number};

export const DrawOn: React.FC<{
  data: string;               // JSON under public/
  schedule: Slot[];           // one slot per region, in frames
  color?: string;             // optional colour image (same size) revealed per region after its ink
  ink?: string;               // ink colour
  strokeWidth?: number;       // outline width in image pixels
  fillDelay?: number;         // frames between a stroke's outline and its ink fill
  colorFade?: number;         // frames for the colour reveal after a region finishes
  pen?: boolean;              // show the pen tip
  style?: React.CSSProperties;
}> = ({data, schedule, color, ink = '#1b1b1f', strokeWidth = 2.5, fillDelay = 6, colorFade = 18, pen = true, style}) => {
  const frame = useCurrentFrame();
  const [d, setD] = useState<Data | null>(null);
  const [handle] = useState(() => delayRender('DrawOn ' + data));
  useEffect(() => {
    fetch(staticFile(data)).then(r => r.json()).then(j => { setD(j); continueRender(handle); });
  }, [data, handle]);
  if (!d) return null;

  // per-region cumulative length -> start/end frame of each stroke
  const totals = d.regions.map((_, i) => d.strokes.filter(s => s.region === i).reduce((a, s) => a + s.len, 0));
  const acc: number[] = d.regions.map(() => 0);
  let penAt: [number, number] | null = null;
  const paths = d.strokes.map((s, k) => {
    const slot = schedule[s.region] ?? schedule[schedule.length - 1];
    const t0 = slot.start + (acc[s.region] / (totals[s.region] || 1)) * slot.dur;
    acc[s.region] += s.len;
    const t1 = slot.start + (acc[s.region] / (totals[s.region] || 1)) * slot.dur;
    const p = interpolate(frame, [t0, Math.max(t1, t0 + 0.5)], [0, 1], {extrapolateLeft: 'clamp', extrapolateRight: 'clamp'});
    if (p <= 0) return null;
    if (p < 1) {
      const i = Math.min(s.pts.length - 1, Math.floor(p * (s.pts.length - 1)));
      penAt = s.pts[i];
    }
    const fill = interpolate(frame, [t1 + fillDelay, t1 + fillDelay + 8], [0, 1], {extrapolateLeft: 'clamp', extrapolateRight: 'clamp'});
    return (
      <path key={k} d={s.d} pathLength={1} fillRule="evenodd" fill={ink} fillOpacity={fill} stroke={ink} strokeWidth={strokeWidth}
        strokeLinejoin="round" strokeLinecap="round" strokeDasharray="1 1" strokeDashoffset={1 - p} />
    );
  });

  return (
    <div style={{position: 'relative', width: '100%', height: '100%', ...style}}>
      <svg viewBox={`0 0 ${d.width} ${d.height}`} style={{position: 'absolute', inset: 0, width: '100%', height: '100%', isolation: 'auto'}}>
        {color && (
          <defs>
            {d.regions.map((r, i) => (
              <clipPath id={`do-r${i}`} key={i}><rect x={r.x} y={r.y} width={r.w} height={r.h} /></clipPath>
            ))}
          </defs>
        )}
        {color && d.regions.map((r, i) => {
          const slot = schedule[i] ?? schedule[schedule.length - 1];
          const end = slot.start + slot.dur + fillDelay;
          const o = interpolate(frame, [end, end + colorFade], [0, 1], {extrapolateLeft: 'clamp', extrapolateRight: 'clamp', easing: Easing.out(Easing.quad)});
          return o > 0 ? <image key={i} href={staticFile(color)} width={d.width} height={d.height} clipPath={`url(#do-r${i})`} opacity={o} style={{mixBlendMode: 'multiply'}} /> : null;
        })}
        <g style={{mixBlendMode: 'multiply'}}>{paths}</g>
        {pen && penAt && (
          <g transform={`translate(${penAt[0]} ${penAt[1]})`}>
            <circle r={strokeWidth * 2.2} fill={ink} />
            <line x1={0} y1={0} x2={d.width * 0.05} y2={-d.width * 0.09} stroke={ink} strokeWidth={strokeWidth * 3} strokeLinecap="round" opacity={0.85} />
          </g>
        )}
      </svg>
    </div>
  );
};
