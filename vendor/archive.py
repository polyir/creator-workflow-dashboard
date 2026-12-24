#!/usr/bin/env python3
"""Archive folders to a rclone remote (Google Drive) with hash verification. NEVER deletes anything.

Big files go up as-is, small files are tarred per folder (+ manifest) so thousands of tiny files do not
hit Drive's per-file limits. iCloud-offloaded (dataless) files are downloaded first, 6 at a time.
Verified files are recorded in <work>/state.json (used by delete_verified.py). Re-running resumes.

  python3 -I archive.py --root ~/Projects/X --dest "gdrive:X Archive" --work ~/archive-work/X \
        --folders-file dirs.txt            # one relative folder per line
"""
import argparse, hashlib, json, os, stat, subprocess, sys, tarfile, time

DATALESS = 0x40000000  # SF_DATALESS (iCloud "Optimize Mac Storage")
p = argparse.ArgumentParser()
p.add_argument("--root", required=True); p.add_argument("--dest", required=True); p.add_argument("--work", required=True)
p.add_argument("--folders-file", help="one folder (relative to root) per line"); p.add_argument("--folders", nargs="*", default=[])
p.add_argument("--big-mb", type=float, default=20, help="files >= this go up individually, smaller ones are tarred")
p.add_argument("--exclude-dir", action="append", default=["node_modules", ".git"])
p.add_argument("--transfers", default="8"); p.add_argument("--attempts", type=int, default=3)
a = p.parse_args()
ROOT, W, DEST = os.path.expanduser(a.root), os.path.expanduser(a.work), a.dest
BIG = int(a.big_mb * 1024 * 1024)
FLAGS = ["--transfers", a.transfers, "--drive-chunk-size", "16M", "--retries", "3", "--timeout", "2m",
         "--contimeout", "30s", "--stats", "2m", "--stats-one-line", "--stats-log-level", "NOTICE"]
os.makedirs(f"{W}/tmp", exist_ok=True)

def log(m):
    with open(f"{W}/run.log", "a") as f: f.write(f"{time.strftime('%F %T')} {m}\n")
def rclone(*args, capture=False):
    with open(f"{W}/run.log", "a") as err:
        return subprocess.run(["rclone", *args], stderr=err, stdout=subprocess.PIPE if capture else err, text=True)
def md5(path):
    h = hashlib.md5()
    with open(path, "rb") as f:
        for c in iter(lambda: f.read(1 << 22), b""): h.update(c)
    return h.hexdigest()
def walk(folder):
    for root, dirs, files in os.walk(f"{ROOT}/{folder}"):
        dirs[:] = [d for d in dirs if d not in a.exclude_dir]
        for n in files:
            if n == ".DS_Store": continue
            q = os.path.join(root, n); st = os.lstat(q)
            if stat.S_ISREG(st.st_mode): yield q, st
def materialize(folder):
    off = [(q, st.st_size) for q, st in walk(folder) if st.st_flags & DATALESS]
    if not off: return
    log(f"ICLOUD {folder}: {len(off)} files, {sum(s for _, s in off)/1e6:.0f} MB")
    for i in range(0, len(off), 6):   # `cat` materializes; `brctl download` and mass queueing stall iCloud
        ps = [subprocess.Popen(["cat", q], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL) for q, _ in off[i:i+6]]
        for pr in ps:
            try: pr.wait(timeout=1800)
            except subprocess.TimeoutExpired: pr.kill()
def remote_index():
    r = rclone("lsjson", "-R", "--files-only", "--hash", "--fast-list", DEST, capture=True)
    if r.returncode: raise RuntimeError("could not list remote")
    return {x["Path"]: (x["Size"], x.get("Hashes", {}).get("md5")) for x in json.loads(r.stdout)}

def archive(folder, remote, state):
    materialize(folder)
    done, need, missing = {}, [], []
    for q, st in walk(folder):
        rel = os.path.relpath(q, ROOT)
        if os.lstat(q).st_flags & DATALESS: missing.append(rel); continue   # still offloaded: never upload 0 bytes
        have = remote.get(rel)
        if have and have[0] == st.st_size:
            d = md5(q)
            if have[1] == d: done[rel] = {"md5": d, "size": st.st_size, "in": rel}; continue
        need.append((rel, q, st.st_size))
    small = [x for x in need if x[2] < BIG]; big = [x for x in need if x[2] >= BIG]
    log(f"FOLDER {folder}: already={len(done)} pack={len(small)} big={len(big)} missing={len(missing)}")
    ok = not missing
    if small:
        base = f"{folder.replace('/', '__')}__{time.strftime('%Y%m%d%H%M%S')}"
        while f"_packs/{base}.tar" in remote: base += "b"   # never overwrite an earlier pack
        tp, mp = f"{W}/tmp/{base}.tar", f"{W}/tmp/{base}.manifest.json"
        members = {}
        with tarfile.open(tp, "w") as tar:
            for rel, q, size in small:
                members[rel] = {"md5": md5(q), "size": size}; tar.add(q, arcname=rel, recursive=False)
        json.dump(members, open(mp, "w"), ensure_ascii=False)
        target = f"_packs/{base}.tar"
        if rclone("copyto", tp, f"{DEST}/{target}", *FLAGS).returncode == 0 and \
           rclone("copyto", mp, f"{DEST}/_packs/{base}.manifest.json", *FLAGS).returncode == 0:   # copyto checks md5
            done.update({rel: {**m, "in": target} for rel, m in members.items()})
        else: ok = False
        os.remove(tp); os.remove(mp)
    if big:
        lst = f"{W}/tmp/big.txt"; open(lst, "w").write("".join(r + "\n" for r, _, _ in big))
        dig = {r: md5(q) for r, q, _ in big}
        if rclone("copy", ROOT, DEST, "--files-from", lst, *FLAGS).returncode == 0:
            done.update({r: {"md5": dig[r], "size": s, "in": r} for r, _, s in big})
        else: ok = False
    # Files deleted locally after an earlier verified upload stay in the index, so they can still be found and restored.
    gone = {rel: m for rel, m in state.get(folder, {}).get("files", {}).items()
            if rel not in done and not os.path.lexists(f"{ROOT}/{rel}")}
    state[folder] = {"ok": ok, "files": {**gone, **done}, "missing": missing}
    json.dump(state, open(f"{W}/state.json.tmp", "w"), ensure_ascii=False); os.replace(f"{W}/state.json.tmp", f"{W}/state.json")
    log(f"{'VERIFIED' if ok else 'FAILED'} {folder}: {len(done)} files" + (f", {len(gone)} only on remote" if gone else ""))

def main():
    names = list(a.folders)
    if a.folders_file: names += [l.rstrip("\n").replace("\t", "/") for l in open(os.path.expanduser(a.folders_file)) if l.strip()]
    folders = [f for f in names if os.path.isdir(f"{ROOT}/{f}")]
    state = json.load(open(f"{W}/state.json")) if os.path.exists(f"{W}/state.json") else {}
    for attempt in range(1, a.attempts + 1):
        todo = [f for f in folders if not state.get(f, {}).get("ok")]
        if not todo: break
        log(f"ATTEMPT {attempt}: {len(todo)} folders")
        try: remote = remote_index()
        except Exception as e: log(f"LIST FAILED {e}"); time.sleep(120); continue
        todo.sort(key=lambda f: sum(st.st_size + 1 for _, st in walk(f) if st.st_flags & DATALESS))  # offloaded last
        for i, f in enumerate(todo, 1):
            log(f"START {i}/{len(todo)} {f}")
            try: archive(f, remote, state)
            except Exception as e: log(f"FAILED {f}: {type(e).__name__} {e}")
    left = [f for f in folders if not state.get(f, {}).get("ok")]
    log(f"ALL DONE failed={len(left)} {' '.join(left)}")
if __name__ == "__main__": sys.exit(main())
