#!/bin/sh
# Copy skills from this pack into an agent's skill folder. Existing skills are left untouched.
# Usage: install.sh [target-dir] [skill-id ...]
set -eu
here=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)
target=${1:-"$HOME/.claude/skills"}
[ $# -gt 0 ] && shift
[ $# -gt 0 ] || set -- $(cd "$here" && for d in */; do echo "${d%/}"; done)
mkdir -p "$target"
for id in "$@"; do
  [ -f "$here/$id/SKILL.md" ] || { echo "unknown skill: $id" >&2; exit 1; }
  if [ -e "$target/$id" ]; then echo "skip    $id (already installed)"; else cp -R "$here/$id" "$target/$id"; echo "install $id"; fi
done
