#!/usr/bin/env python3
"""Hand-drawn kit: line-art image -> ordered stroke JSON for DrawOn.tsx.

  python3 trace.py <in.png> <out.json> [--threshold 0.55] [--turd 8] [--rtl/--ltr] [--regions regions.json]

Ink = dark pixels. potrace (geojson backend) turns them into outline polygons; each polygon becomes one
stroke with its length. Strokes are grouped by region (optional JSON list of {"id","x","y","w","h"} in
image pixels, in drawing order); inside a region they are chained nearest-neighbour, starting from the
top-right corner (--rtl, default, the way a Persian hand starts) or top-left (--ltr).
Output keeps image size so DrawOn can scale it. No network, no generation cost.
"""
import json, math, subprocess, sys, tempfile, os
from PIL import Image

def arg(name, default):
    return sys.argv[sys.argv.index(name) + 1] if name in sys.argv else default

src, out = sys.argv[1], sys.argv[2]
thr = float(arg('--threshold', 0.55)); turd = int(arg('--turd', 8))
rtl = '--ltr' not in sys.argv
regions = json.load(open(arg('--regions', ''))) if '--regions' in sys.argv else None

img = Image.open(src).convert('L'); W, H = img.size
bw = img.point(lambda v: 0 if v < thr * 255 else 255, '1')
with tempfile.TemporaryDirectory() as td:
    pbm = os.path.join(td, 'in.pbm'); gj = os.path.join(td, 'out.json')
    bw.save(pbm)
    subprocess.run(['potrace', pbm, '-b', 'geojson', '-t', str(turd), '-a', '1', '-o', gj], check=True)
    feats = json.load(open(gj))['features']

polys = []
for f in feats:
    g = f['geometry']
    shapes = [g['coordinates']] if g['type'] == 'Polygon' else g['coordinates']
    for rings in shapes:  # one shape = outer ring + its holes, drawn and filled as one stroke (even-odd)
        rr = [[(round(x, 1), round(H - y, 1)) for x, y in ring] for ring in rings]  # potrace y is bottom-up
        rr = [r for r in rr if len(r) >= 3]
        if not rr: continue
        L = sum(math.dist(r[i], r[i + 1]) for r in rr for i in range(len(r) - 1))
        if L < 6: continue
        outer = rr[0]
        cx = sum(p[0] for p in outer) / len(outer); cy = sum(p[1] for p in outer) / len(outer)
        polys.append({'rings': rr, 'pts': [p for r in rr for p in r], 'len': round(L, 1), 'c': (cx, cy)})

def region_of(c):
    if not regions: return 0
    for i, r in enumerate(regions):
        if r['x'] <= c[0] <= r['x'] + r['w'] and r['y'] <= c[1] <= r['y'] + r['h']: return i
    return len(regions)  # leftovers drawn last

groups = {}
for p in polys: groups.setdefault(region_of(p['c']), []).append(p)
strokes = []
for gi in sorted(groups):
    left = groups[gi]; cur = (W if rtl else 0, 0)
    while left:
        j = min(range(len(left)), key=lambda k: math.dist(cur, left[k]['pts'][0]) + 0.3 * abs(left[k]['c'][1] - cur[1]))
        p = left.pop(j); cur = p['pts'][-1]
        strokes.append({'region': gi, 'len': p['len'], 'd': ''.join('M' + 'L'.join(f'{x} {y}' for x, y in r) + 'Z' for r in p['rings']),
                        'pts': p['pts'][::max(1, len(p['pts']) // 40)]})
rects = [{k: r[k] for k in ('x', 'y', 'w', 'h')} | {'id': r.get('id', str(i))} for i, r in enumerate(regions)] if regions else [{'id': 'all', 'x': 0, 'y': 0, 'w': W, 'h': H}]
if regions and len(groups) > len(regions): rects.append({'id': 'rest', 'x': 0, 'y': 0, 'w': W, 'h': H})
json.dump({'width': W, 'height': H, 'regions': rects,
           'strokes': strokes}, open(out, 'w'))
print(f'{len(strokes)} strokes, total length {sum(s["len"] for s in strokes):.0f}px, {W}x{H}')
