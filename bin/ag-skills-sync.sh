#!/bin/sh
# Link every skill in ~/.claude/skills into Antigravity's global skills (~/.gemini/config/skills).
# Symlinks, so edits in one place show in both. Run after adding a skill; removes links whose target is gone.
# Other projects' skills (for example Blender, graphify) are left out: Antigravity drops skills over its
# context budget, so only Creator Studio's skills go global. Add a pattern to EXCLUDE to leave one out.
set -eu
DST="$HOME/.gemini/config/skills"
EXCLUDE='^(blender-.*|graphify)$'
mkdir -p "$DST"
for s in "$HOME"/.claude/skills/*/; do
  [ -f "${s}SKILL.md" ] || continue
  name="$(basename "$s")"
  if echo "$name" | grep -Eq "$EXCLUDE"; then [ -L "$DST/$name" ] && rm "$DST/$name"; continue; fi
  target="$(cd "$s" && pwd -P)"
  [ -e "$DST/$name" ] && [ ! -L "$DST/$name" ] && { echo "skip $name (real folder exists)"; continue; }
  ln -sfn "$target" "$DST/$name"
done
for l in "$DST"/*; do [ -L "$l" ] && [ ! -e "$l" ] && rm "$l" && echo "removed dead $(basename "$l")"; done
echo "skills linked: $(ls "$DST" | wc -l | tr -d ' ')"
