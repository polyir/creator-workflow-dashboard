#!/usr/bin/env python3
"""Sync Claude Code's MCP servers (~/.claude.json) into Antigravity 2.x (~/.gemini/config/mcp_config.json).

Run after adding or changing an MCP server:  python3 dashboard/bin/ag-mcp-sync.py [--dry-run]

- Copies commands, args and env only. Keys stay in Keychain behind the shared launchers in
  ~/.claude/mcp-shared; the script refuses to copy an env/header whose name looks like a secret.
- Host labels (CROSSAGENT_HOST, SIGNALS_HOST) become "antigravity" so ledgers show who spent.
- Until the dashboard publish gate exists (phase 4), outward actions are denied in Antigravity
  by a PreToolUse hook (ag-gate.py, installed to ~/.gemini/config/hooks/ outside iCloud and wired
  in ~/.gemini/config/hooks.json): publishing, posting, messaging, deleting, phone calls,
  designed/cloned voices (project rule). Edit BLOCKED and rerun to change that.
- Entries that only exist in Antigravity are kept. A timestamped backup is written first.
"""
import json, os, re, secrets, shutil, subprocess, sys, time

HOME = os.path.expanduser("~")
CLAUDE = os.path.join(HOME, ".claude.json")
CFG = os.path.join(HOME, ".gemini", "config")
AG = os.path.join(CFG, "mcp_config.json")
HOOKS = os.path.join(CFG, "hooks.json")
HOOK_DIR = os.path.join(CFG, "hooks")
HERE = os.path.dirname(os.path.abspath(__file__))

# Other projects' servers, not for Creator Studio.
SKIP = {"supabase", "graphify"}

# Outward or irreversible tools, off until the dashboard approval gate (phase 4).
BLOCKED = {
    "instagram-publisher": [
        "publish_carousel", "publish_image", "publish_prepared_container", "publish_reel",
        "publish_reel_file", "publish_story_file", "publish_video", "post_comment",
        "reply_to_comment", "send_dm", "delete_comment", "hide_comment", "toggle_media_comments",
    ],
    "youtube-uploader-mcp": ["upload_video", "update_video"],
    "telegram-server": ["telegram_post", "instagram_schedule_reel", "welcome_message",
                       "create_invite_link", "cancel_job"],
    "hostinger-storage": ["hostinger_upload_public", "hostinger_delete_public"],
    "elevenlabs": ["make_outbound_call", "text_to_voice", "create_voice_from_preview",
                   "voice_clone", "create_agent", "add_knowledge_base_to_agent"],
}

HOST_VARS = {"CROSSAGENT_HOST", "SIGNALS_HOST"}
SECRET = re.compile(r"KEY|TOKEN|SECRET|PASS|AUTH|COOKIE", re.I)


def convert(name, src):
    t = src.get("type", "stdio")
    for k in list(src.get("env", {})) + list(src.get("headers", {})):
        if SECRET.search(k):
            raise SystemExit(f"{name}: refusing to copy secret-looking variable {k}; move it behind a launcher")
    if t in ("http", "sse"):
        out = {"url": src["url"]}
        if src.get("headers"):
            out["headers"] = src["headers"]
    else:
        out = {"command": src["command"], "args": src.get("args", [])}
        env = {k: ("antigravity" if k in HOST_VARS else v) for k, v in src.get("env", {}).items()}
        if env:
            out["env"] = env
    return out


def write_json(path, data):
    if os.path.exists(path):
        shutil.copy2(path, f"{path}.bak_{time.strftime('%Y%m%d_%H%M%S')}")
    tmp = path + ".tmp"
    with open(tmp, "w") as f:
        json.dump(data, f, indent=2, ensure_ascii=False)
        f.write("\n")
    os.replace(tmp, path)


KEY_ITEM = "studio-publish-gate-key"


def ensure_key():
    """HMAC key for dashboard approvals, kept in Keychain (never in a file). Created once."""
    user = os.environ.get("USER", "")
    found = subprocess.run(["/usr/bin/security", "find-generic-password", "-a", user, "-s", KEY_ITEM], capture_output=True)
    if found.returncode != 0:
        subprocess.run(["/usr/bin/security", "add-generic-password", "-a", user, "-s", KEY_ITEM, "-w", secrets.token_hex(32)], check=True)
        print("created Keychain item", KEY_ITEM)


def install_gate():
    os.makedirs(HOOK_DIR, exist_ok=True)
    shutil.copy2(os.path.join(HERE, "ag-gate.py"), os.path.join(HOOK_DIR, "ag-gate.py"))
    with open(os.path.join(HOOK_DIR, "blocked-tools.json"), "w") as f:
        json.dump(BLOCKED, f, indent=2)
    hooks = json.load(open(HOOKS)) if os.path.exists(HOOKS) else {}
    for d in ("requests", "approvals", "decided"):
        os.makedirs(os.path.join(HOOK_DIR, d), exist_ok=True)
    ensure_key()
    # Every step: MCP calls are gated; shell/file steps are checked for edits to the gate itself.
    want = {"PreToolUse": [{"matcher": ".*", "hooks": [
        {"type": "command", "command": "/usr/bin/python3 ~/.gemini/config/hooks/ag-gate.py", "timeout": 10}]}]}
    if hooks.get("studio-publish-gate") != want:
        hooks["studio-publish-gate"] = want
        write_json(HOOKS, hooks)
    print("gate installed:", os.path.join(HOOK_DIR, "ag-gate.py"))


def main():
    dry = "--dry-run" in sys.argv
    claude = json.load(open(CLAUDE))["mcpServers"]
    ag = json.load(open(AG)) if os.path.exists(AG) else {"mcpServers": {}}
    servers = ag.setdefault("mcpServers", {})
    added, updated = [], []
    for name, src in claude.items():
        if name in SKIP:
            continue
        new = convert(name, src)
        (updated if name in servers else added).append(name)
        servers[name] = new
    only_ag = [n for n in servers if n not in claude]
    print("added:", ", ".join(added) or "-")
    print("updated:", ", ".join(updated) or "-")
    print("kept (Antigravity only):", ", ".join(only_ag) or "-")
    print("skipped:", ", ".join(sorted(SKIP)))
    print("blocked tools:", sum(len(v) for k, v in BLOCKED.items() if k in servers))
    if dry:
        return
    install_gate()  # gate first, so outward tools are never live without it
    write_json(AG, ag)
    print("written:", AG)


if __name__ == "__main__":
    main()
