#!/usr/bin/env python3
"""Delete media files that archive.py verified on the remote AND whose md5 still matches right now.
Dry run by default; add --delete to remove. Never touches files that are offloaded, changed, kept or protected.

  python3 -I delete_verified.py --root ~/Projects/X --work ~/archive-work/X \
        --protect "Series 2/e11/" --protect "brand/"          # dry run
  ... --delete                                                 # for real, after the user confirmed
"""
import argparse, hashlib, json, os, time
p = argparse.ArgumentParser()
p.add_argument("--root", required=True); p.add_argument("--work", required=True)
p.add_argument("--protect", action="append", default=[], help="relative path prefix that must never be deleted (unpublished work etc.)")
p.add_argument("--keep-name", action="append", default=["cover", "logo", "thumb", "brand", "style"], help="substring of file name to keep")
p.add_argument("--ext", default=".mp4 .mov .m4v .webm .mkv .mp3 .wav .m4a .aac .aiff .flac .ogg .png .jpg .jpeg .webp .gif .tif .tiff .heic .psd .exr")
p.add_argument("--delete", action="store_true")
a = p.parse_args()
R, W = os.path.expanduser(a.root), os.path.expanduser(a.work)
EXT = set(a.ext.split()); PROT = tuple(x.lower() for x in a.protect)
state = json.load(open(f"{W}/state.json"))
def md5(q):
    h = hashlib.md5()
    with open(q, "rb") as f:
        for c in iter(lambda: f.read(1 << 22), b""): h.update(c)
    return h.hexdigest()
log = open(f"{W}/delete.log", "a")
def L(m): log.write(f"{time.strftime('%F %T')} {m}\n"); log.flush()
L(f"START live={a.delete}")
n = size = skipped = changed = 0
for folder, v in state.items():
    if not v.get("ok"): continue
    for rel, f in v["files"].items():
        low = rel.lower(); name = os.path.basename(low)
        if os.path.splitext(name)[1] not in EXT or any(k in name for k in a.keep_name) or low.startswith(PROT): continue
        q = f"{R}/{rel}"
        try: st = os.lstat(q)
        except FileNotFoundError: continue
        if st.st_flags & 0x40000000 or st.st_size != f["size"]: skipped += 1; L(f"SKIP {rel} (offloaded/size)"); continue
        if md5(q) != f["md5"]: changed += 1; L(f"SKIP {rel} (changed since upload)"); continue
        if a.delete: os.remove(q)
        n += 1; size += st.st_size
L(f"END deleted={n} bytes={size} skipped={skipped} changed={changed}")
print(f"{'deleted' if a.delete else 'would delete'} {n} files, {size/2**30:.2f} GiB; skipped {skipped}, changed {changed}")
