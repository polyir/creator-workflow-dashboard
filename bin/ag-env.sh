#!/bin/sh
# Prints `export ANTIGRAVITY_LS_ADDRESS=… ANTIGRAVITY_CSRF_TOKEN=…` for the running Antigravity app
# (2.39+ hands the token to its child processes, not on the language server's command line).
# Usage: eval "$(dashboard/bin/ag-env.sh)"  — never echo the token anywhere else.
# The pattern is anchored to the start of the command line, and every match is tried: unanchored, it also
# matched any other process that merely mentions this text (a parallel ag-env.sh's own pgrep), and taking the
# first match then failed for every caller whenever two ran at once (P9, 2026-12-23).
LS=$(pgrep -f "^/[^ ]*Antigravity\.app/Contents/Resources/bin/language_server --standalone")
[ -z "$LS" ] && { echo "echo 'Antigravity is not running' >&2; false"; exit 1; }
for pid in $(for l in $LS; do pgrep -P "$l"; done); do
  envline=$(ps eww -o args= -p "$pid" 2>/dev/null) || continue
  tok=$(printf '%s' "$envline" | grep -o 'ANTIGRAVITY_CSRF_TOKEN=[^ ]*' | head -1 | cut -d= -f2)
  addr=$(printf '%s' "$envline" | grep -o 'ANTIGRAVITY_LS_ADDRESS=[^ ]*' | head -1 | cut -d= -f2)
  if [ -n "$tok" ] && [ -n "$addr" ]; then
    printf "export ANTIGRAVITY_LS_ADDRESS='%s' ANTIGRAVITY_CSRF_TOKEN='%s'\n" "$addr" "$tok"; exit 0
  fi
done
echo "echo 'Antigravity token not found' >&2; false"; exit 1
