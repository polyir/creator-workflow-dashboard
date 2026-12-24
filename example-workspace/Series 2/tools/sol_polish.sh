#!/bin/zsh
# Polish a drafted script folder with a second model through the Codex CLI.
# Usage: sol_polish.sh <code folder> ["extra instructions"]   |   sol_polish.sh --revert <code folder>
set -e
ROOT=${0:A:h:h:h}
if [[ "$1" == "--revert" ]]; then
  F="${2:A}"; B="$F/_pre_sol"
  [[ -d "$B" ]] || { echo "no backup in $B"; exit 1; }
  for f in "$B"/*.bak(N); do n="${f:t:r}"; dest="$F/${n//__//}"; cp "$f" "$dest"; echo "restored $dest"; done
  exit 0
fi
F="${1:A}"; EXTRA="$2"
[[ -f "$F/script_fa.md" ]] || { echo "no script_fa.md in $F"; exit 1; }
B="$F/_pre_sol"; mkdir -p "$B"
for f in "$F"/script_fa.md "$F"/qa_sheet*.md(N) "$F"/UPLOAD_METADATA.md(N) "$F"/recording/*.md(N); do
  rel="${f#$F/}"; bak="$B/${rel//\//__}.bak"; [[ -f "$bak" ]] || cp "$f" "$bak"
done
PROMPT=$(python3 -c '
import sys
t=open(sys.argv[1]).read().split("---",1)[1]
print(t.replace("{{FOLDER}}",sys.argv[2]).replace("{{SKILLS}}","").replace("{{EXTRA}}",("\nExtra: "+sys.argv[3]) if sys.argv[3] else ""))
' "$ROOT/Series 2/templates/SOL_POLISH_PROMPT.md" "$F" "$EXTRA")
codex exec ${SOL_MODEL:+-m $SOL_MODEL} -s workspace-write --skip-git-repo-check -C "$F" -o "$B/SOL_NOTES.md" "$PROMPT" < /dev/null > "$B/sol.log" 2>&1 || { echo "codex failed, see $B/sol.log"; tail -20 "$B/sol.log"; exit 1; }
echo "done → $B/SOL_NOTES.md"
