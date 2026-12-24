#!/usr/bin/env python3
"""Creator Studio weekly archive: backup after publish, Saturday delete list, delete only with the owner's yes.

Run by the dashboard server (server.mjs timers), which has Desktop access; by hand it works the same.

  media-archive.py backup            published video folders with new/changed files -> Drive (hash-verified)
  media-archive.py propose           backup, then write the list of archived media that may be deleted
  media-archive.py delete --id ID    delete exactly the files of proposal ID (each re-hashed first)
  media-archive.py status            JSON summary for the dashboard

Upload and verification: vendor/archive.py (never deletes).
State (what Drive holds, with md5): ~/Library/Application Support/media-archive/state.json.
What is deletable: media files of PUBLISHED rows (dashboard /api/data), verified on Drive, unchanged since,
published >= GRACE_DAYS ago, never covers/logos/thumbs/final masters, never outside those folders.
"""
import argparse, fcntl, hashlib, json, os, stat, subprocess, sys, time, urllib.request
from datetime import date, datetime

APP = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
_CFG = {}
for _n in ("studio.config.example.json", "studio.config.json"):
    _f = os.path.join(APP, _n)
    if os.path.exists(_f):
        with open(_f, encoding="utf-8") as _h:
            _CFG.update(json.load(_h))
ROOT = os.path.normpath(os.path.join(APP, os.environ.get("STUDIO_WORKSPACE") or _CFG["workspace"]))
WORK = os.path.expanduser("~/Library/Application Support/creator-archive")
DEST = _CFG["archiveRemote"]
ARCHIVER = os.path.join(APP, "vendor", "archive.py")
OUT = os.path.join(APP, ".archive")          # proposal.json, last.json, history/
API = f"http://127.0.0.1:{os.environ.get('PORT') or _CFG['port']}/api/data"
GRACE_DAYS = 7
EXCLUDE_DIRS = {"node_modules", ".git", ".cache", "__pycache__"}
MEDIA = set(".mp4 .mov .m4v .webm .mkv .mp3 .wav .m4a .aac .aiff .flac .ogg .png .jpg .jpeg .webp .gif .tif .tiff .heic .psd .exr".split())
# Kept on disk even when archived: covers/logos/thumbnails and each video's final deliverable.
KEEP = ("cover", "logo", "thumb", "brand", "style", "-instagram", "_instagram", "-youtube", "_youtube", "-tv.", "_tv.", "final", "master")
# ...and anything inside a folder named like these (Remotion public/brand, logos, fonts, LUTs).
KEEP_DIRS = ("brand", "logo", "font", "lut", "cover", "thumb")
DATALESS = 0x40000000
os.makedirs(OUT, exist_ok=True)
os.makedirs(WORK, exist_ok=True)
if not DEST:
    sys.exit('set "archiveRemote" (an rclone remote) in studio.config.json first')


def log(m):
    with open(os.path.join(OUT, "archive.log"), "a") as f:
        f.write(f"{time.strftime('%F %T')} {m}\n")


def write_json(p, v):
    with open(p + ".tmp", "w") as f:
        json.dump(v, f, ensure_ascii=False, indent=1)
    os.replace(p + ".tmp", p)


def read_json(p, d=None):
    try:
        return json.load(open(p))
    except Exception:
        return d


def md5(q):
    h = hashlib.md5()
    with open(q, "rb") as f:
        for c in iter(lambda: f.read(1 << 22), b""):
            h.update(c)
    return h.hexdigest()


def lock():
    """One archive job at a time (backup, propose and delete never overlap)."""
    f = open(os.path.join(OUT, ".lock"), "w")
    try:
        fcntl.flock(f, fcntl.LOCK_EX | fcntl.LOCK_NB)
    except BlockingIOError:
        print("busy: another archive job is running"); sys.exit(3)
    return f


def published():
    """{folder: publishedIso or None} for published rows; a folder counts only if every row in it is published."""
    rows = json.load(urllib.request.urlopen(API, timeout=60))["rows"]
    by = {}
    for r in rows:
        f = r.get("folder")
        if f:
            by.setdefault(f, []).append(r)
    out = {}
    for f, rs in by.items():
        if not all(r.get("status") == "published" for r in rs):
            continue
        # a parent folder of an unpublished row is never touched
        if any((r.get("folder") or "").startswith(f + "/") and r.get("status") != "published" for r in rows):
            continue
        if os.path.isdir(os.path.join(ROOT, f)):
            dates = [r.get("publishedIso") for r in rs if r.get("publishedIso")]
            out[f] = max(dates) if dates else None
    return out


def walk(folder):
    for root, dirs, files in os.walk(os.path.join(ROOT, folder)):
        dirs[:] = [d for d in dirs if d not in EXCLUDE_DIRS and not d.startswith(".")]
        for n in files:
            if n.startswith("."):
                continue
            q = os.path.join(root, n)
            st = os.lstat(q)
            if stat.S_ISREG(st.st_mode):
                yield os.path.relpath(q, ROOT), st


def state():
    return read_json(os.path.join(WORK, "state.json"), {})


def dirty(folder, st):
    """New or resized files since the folder was last verified on Drive."""
    v = st.get(folder)
    if not v or not v.get("ok"):
        return True
    have = v.get("files", {})
    return any(rel not in have or have[rel]["size"] != s.st_size for rel, s in walk(folder))


def backup():
    pubs = published()
    st = state()
    todo = [f for f in sorted(pubs) if dirty(f, st)]
    if not todo:
        write_json(os.path.join(OUT, "last.json"), {**(read_json(os.path.join(OUT, "last.json"), {}) or {}),
                   "backupAt": time.strftime("%FT%T"), "backupFolders": [], "backupOk": True})
        return True
    for f in todo:  # archive.py skips folders marked ok; a changed folder is verified again
        if f in st:
            st[f]["ok"] = False
    write_json(os.path.join(WORK, "state.json"), st)
    log(f"BACKUP {len(todo)} folders: {' '.join(todo)}")
    caf = subprocess.Popen(["caffeinate", "-i", "-w", str(os.getpid())])
    try:
        r = subprocess.run([sys.executable, "-I", ARCHIVER, "--root", ROOT, "--dest", DEST, "--work", WORK, "--folders", *todo])
    finally:
        caf.kill()
    st = state()
    failed = [f for f in todo if not st.get(f, {}).get("ok")]
    log(f"BACKUP END rc={r.returncode} failed={failed}")
    write_json(os.path.join(OUT, "last.json"), {**(read_json(os.path.join(OUT, "last.json"), {}) or {}),
               "backupAt": time.strftime("%FT%T"), "backupFolders": todo, "backupFailed": failed, "backupOk": not failed})
    return not failed


def candidates(pubs):
    st = state()
    today = date.today()
    files, held = [], []
    for f, pub in sorted(pubs.items()):
        v = st.get(f)
        if not v or not v.get("ok"):
            continue
        if pub and (today - date.fromisoformat(pub)).days < GRACE_DAYS:
            held.append(f)
            continue
        for rel, meta in v["files"].items():
            name = os.path.basename(rel).lower()
            dirs = rel.lower().split("/")[:-1]
            if os.path.splitext(name)[1] not in MEDIA or any(k in name for k in KEEP) \
               or any(k in d for d in dirs for k in KEEP_DIRS):
                continue
            if any(part in EXCLUDE_DIRS for part in rel.split("/")):
                continue
            q = os.path.join(ROOT, rel)
            try:
                s = os.lstat(q)
            except FileNotFoundError:
                continue
            if s.st_flags & DATALESS or s.st_size != meta["size"]:
                continue
            files.append({"rel": rel, "size": s.st_size, "md5": meta["md5"], "folder": f})
    return files, held


def propose():
    ok = backup()
    pubs = published()
    files, held = candidates(pubs)
    pid = datetime.now().strftime("%Y%m%d-%H%M%S")
    by = {}
    for x in files:
        b = by.setdefault(x["folder"], {"folder": x["folder"], "files": 0, "bytes": 0})
        b["files"] += 1; b["bytes"] += x["size"]
    prop = {"id": pid, "createdAt": time.strftime("%FT%T"), "graceDays": GRACE_DAYS, "backupOk": ok,
            "files": files, "count": len(files), "bytes": sum(x["size"] for x in files),
            "folders": sorted(by.values(), key=lambda b: -b["bytes"]), "heldRecent": held, "state": "pending"}
    write_json(os.path.join(OUT, "proposal.json"), prop)
    log(f"PROPOSE {pid}: {prop['count']} files, {prop['bytes']/2**30:.2f} GiB, held {held}")
    gib = f"{prop['bytes']/2**30:.1f}"
    msg = (f"{prop['count']} فایل آرشیوشده ({gib} گیگ) آمادهٔ پاک شدن است؛ در داشبورد تأیید کن." if files
           else "این هفته فایلی برای پاک کردن نیست؛ همه‌چیز روی Drive پشتیبان دارد.")
    subprocess.run(["osascript", "-e", f'display notification "{msg}" with title "Creator Studio · پاک‌سازی هفتگی" sound name "Glass"'])
    print(json.dumps({k: prop[k] for k in ("id", "count", "bytes", "heldRecent", "backupOk")}, ensure_ascii=False))


def delete(pid):
    p = os.path.join(OUT, "proposal.json")
    prop = read_json(p)
    if not prop or prop.get("id") != pid or prop.get("state") != "approved":
        print("no approved proposal with this id"); sys.exit(2)
    st = state()
    n = size = skipped = 0
    log(f"DELETE START {pid}")
    for x in prop["files"]:
        rel, q = x["rel"], os.path.join(ROOT, x["rel"])
        v = st.get(x["folder"], {})
        meta = v.get("files", {}).get(rel)
        try:
            s = os.lstat(q)
            if not (v.get("ok") and meta and meta["md5"] == x["md5"]) or s.st_flags & DATALESS or s.st_size != x["size"] or md5(q) != x["md5"]:
                skipped += 1; log(f"SKIP {rel}"); continue
            os.remove(q)
            n += 1; size += s.st_size
        except FileNotFoundError:
            continue
    prop.update(state="done", deletedAt=time.strftime("%FT%T"), deleted=n, deletedBytes=size, skipped=skipped)
    os.makedirs(os.path.join(OUT, "history"), exist_ok=True)
    write_json(os.path.join(OUT, "history", f"{pid}.json"), prop)
    write_json(p, prop)
    log(f"DELETE END {pid}: deleted {n} ({size/2**30:.2f} GiB), skipped {skipped}")
    subprocess.run(["osascript", "-e", f'display notification "{n} فایل پاک شد ({size/2**30:.1f} گیگ آزاد شد)." with title "Creator Studio · پاک‌سازی هفتگی"'])


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("cmd", choices=["backup", "propose", "delete", "status"])
    ap.add_argument("--id")
    a = ap.parse_args()
    if a.cmd == "status":
        print(json.dumps({"proposal": read_json(os.path.join(OUT, "proposal.json")), "last": read_json(os.path.join(OUT, "last.json"))}, ensure_ascii=False))
        return
    _l = lock()
    if a.cmd == "backup":
        sys.exit(0 if backup() else 1)
    if a.cmd == "propose":
        propose()
    if a.cmd == "delete":
        delete(a.id)


if __name__ == "__main__":
    main()
