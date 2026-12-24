#!/usr/bin/env python3
"""Antigravity PreToolUse hook: the Creator Studio publish gate.

Installed by ag-mcp-sync.py to ~/.gemini/config/hooks/ag-gate.py (outside iCloud) and wired in
~/.gemini/config/hooks.json for every tool step. Blocked list: blocked-tools.json next to this file.

- An outward MCP call (publish/post/send/delete/upload) is denied and saved as a request in
  requests/<hash>.json; the dashboard shows it to the owner. The hash covers server, tool and the
  canonical arguments, so only that exact call can be approved.
- When the owner approves, the dashboard writes approvals/<hash>.json, signed (HMAC-SHA256) with the key
  in Keychain item `studio-publish-gate-key` and valid for 2 hours. The next identical call is allowed
  once and the approval is consumed.
- Shell and file-writing steps that touch the gate itself (approvals, requests, hooks.json, the key,
  this file) are denied, so the agent cannot approve itself.
- Every MCP call and every gate decision is logged to ag-gate.log (no argument values).
Always prints valid JSON. A bug must not open the gate: on error, calls that touch outward servers
are denied.
"""
import hashlib, hmac, json, os, subprocess, sys, time

HERE = os.path.dirname(os.path.abspath(__file__))
REQ = os.path.join(HERE, "requests")
APP = os.path.join(HERE, "approvals")
KEY_ITEM = "studio-publish-gate-key"
OUTWARD = ("instagram-publisher", "youtube-uploader", "telegram-server", "hostinger-storage", "make_outbound_call")
# Text that marks an attempt to edit the gate from a shell or file tool.
GATE_MARKERS = ("hooks/approvals", "hooks/requests", "hooks.json", KEY_ITEM, "ag-gate.py", "blocked-tools.json",
                "studio-publish-gate",
                # dashboard approval endpoints and the archive delete tool: only the owner approves deletes/uploads
                "/api/gate", "/api/archive", "media-archive.py", ".archive/proposal")
READ_ONLY_TOOLS = {"read_file", "view_file", "view_file_outline", "list_dir", "grep_search", "find_by_name",
                   "codebase_search", "read_resource", "list_resources", "search_web", "read_url_content"}


def log(entry):
    try:
        with open(os.path.join(HERE, "ag-gate.log"), "a") as f:
            f.write(json.dumps({"t": time.strftime("%Y-%m-%dT%H:%M:%S"), **entry}, ensure_ascii=False) + "\n")
    except Exception:
        pass


def strings(x):
    if isinstance(x, str):
        yield x
    elif isinstance(x, dict):
        for v in x.values():
            yield from strings(v)
    elif isinstance(x, list):
        for v in x:
            yield from strings(v)


def canonical(args):
    inner = args.get("Arguments", {})
    if isinstance(inner, str):
        try:
            inner = json.loads(inner) if inner.strip() else {}
        except Exception:
            pass
    return inner


def call_hash(server, tool, inner):
    body = json.dumps([server, tool, inner], sort_keys=True, ensure_ascii=False, separators=(",", ":"))
    return hashlib.sha256(body.encode()).hexdigest()[:32]


def gate_key():
    out = subprocess.run(["/usr/bin/security", "find-generic-password", "-a", os.environ.get("USER", ""), "-s", KEY_ITEM, "-w"],
                         capture_output=True, text=True, timeout=5)
    return out.stdout.strip().encode() if out.returncode == 0 else b""


def approved(h):
    """True (and the approval is consumed) when a valid, unexpired, correctly signed approval exists."""
    f = os.path.join(APP, f"{h}.json")
    if not os.path.exists(f):
        return False
    try:
        a = json.load(open(f))
        key = gate_key()
        good = key and hmac.compare_digest(a.get("sig", ""), hmac.new(key, f"{h}|{a['exp']}".encode(), hashlib.sha256).hexdigest())
        if good and a["exp"] > time.time():
            os.remove(f)
            return True
        log({"gate": "bad-or-expired-approval", "hash": h})
    except Exception as e:
        log({"gate": "approval-read-error", "hash": h, "error": repr(e)})
    return False


def bundle_ok(server, tool, inner, conv):
    """Approval bundle: a follow-on call covered by an earlier click (see dashboard/gate.mjs writeGrant)."""
    ids = []
    if server == "telegram-server" and tool == "telegram_post" and isinstance(inner, dict):
        if inner.get("force") or inner.get("publish_at") or not inner.get("video_url"):
            return False
        ids.append((hashlib.sha256(f"tg-bundle|{inner['video_url']}|{inner.get('caption') or ''}".encode()).hexdigest()[:32], True))
    if tool == "hostinger_upload_public" and conv:
        ids.append((hashlib.sha256(f"conv-bundle|{conv}|{server}|{tool}".encode()).hexdigest()[:32], False))
    for gid, consume in ids:
        f = os.path.join(APP, f"bundle-{gid}.json")
        if not os.path.exists(f):
            continue
        try:
            a = json.load(open(f))
            key = gate_key()
            good = key and hmac.compare_digest(a.get("sig", ""), hmac.new(key, f"{gid}|{a['exp']}".encode(), hashlib.sha256).hexdigest())
            if good and a["exp"] > time.time():
                if consume:
                    os.remove(f)
                log({"conv": conv, "server": server, "tool": tool, "decision": "allow", "gate": "bundle", "grant": gid, "from": a.get("from")})
                return True
            log({"gate": "bad-or-expired-bundle", "grant": gid})
        except Exception as e:
            log({"gate": "bundle-read-error", "grant": gid, "error": repr(e)})
    return False


def main():
    out = {"decision": "allow"}
    raw = ""
    try:
        raw = sys.stdin.read()
        payload = json.loads(raw)
        call = payload.get("toolCall") or {}
        name = str(call.get("name") or "")
        args = call.get("args") or {}
        conv = payload.get("conversationId")

        if "mcp" not in name.lower() and not args.get("ServerName"):
            # Shell or file step: refuse anything that would touch the gate's own files or key.
            if name not in READ_ONLY_TOOLS and any(m in s for s in strings(args) for m in GATE_MARKERS):
                out = {"decision": "deny", "reason": "This step touches the Creator Studio publish gate. Approvals come only from the owner in the dashboard."}
                log({"conv": conv, "tool": name, "decision": "deny", "gate": "self-edit"})
            print(json.dumps(out))
            return

        server, tool = str(args.get("ServerName", "?")), str(args.get("ToolName", "?"))
        blocked = json.load(open(os.path.join(HERE, "blocked-tools.json")))
        if tool in blocked.get(server, []):
            inner = canonical(args)
            h = call_hash(server, tool, inner)
            if approved(h):
                log({"conv": conv, "server": server, "tool": tool, "decision": "allow", "gate": "approved", "hash": h})
                print(json.dumps(out))
                return
            if bundle_ok(server, tool, inner, conv):
                print(json.dumps(out))
                return
            os.makedirs(REQ, exist_ok=True)
            rf = os.path.join(REQ, f"{h}.json")
            if not os.path.exists(rf):
                with open(rf, "w") as f:
                    json.dump({"hash": h, "server": server, "tool": tool, "args": inner, "conversationId": conv,
                               "at": time.strftime("%Y-%m-%dT%H:%M:%S%z")}, f, ensure_ascii=False, indent=2)
            out = {
                "decision": "deny",
                "reason": f"{server}.{tool} is an outward action. It has been sent to the owner for approval in the dashboard "
                          f"(request {h[:8]}). Do not try another way. Set progress stage \"question\", say in Persian what "
                          "is waiting for approval, and end your turn. When the reply says it is approved, make exactly the "
                          "same call again with exactly the same arguments.",
            }
            log({"conv": conv, "server": server, "tool": tool, "decision": "deny", "gate": "requested", "hash": h})
        else:
            log({"conv": conv, "server": server, "tool": tool, "decision": "allow"})
    except Exception as e:  # a hook bug must not open the gate
        if any(s in raw for s in OUTWARD):
            out = {"decision": "deny", "reason": f"Publish gate error ({e!r}); outward servers are blocked until it is fixed."}
        log({"error": repr(e)})
    print(json.dumps(out))


if __name__ == "__main__":
    main()
