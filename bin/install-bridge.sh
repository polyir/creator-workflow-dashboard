#!/bin/sh
# Install the Claude Code mod that answers the dashboard's chat and session buttons.
set -eu
app=$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd)
ws=$(cd "$app" && node -e "import('./config.mjs').then(m => console.log(m.WORKSPACE))")
out="$HOME/.claude/mods/creator-studio"
mkdir -p "$out/hooks"
cp "$app/integrations/claude-bridge/hooks/hooks.json" "$out/hooks/"
sed -e "s|__APP__|$app|g" -e "s|__WORKSPACE__|$ws|g" "$app/integrations/claude-bridge/hooks/register.tsx" > "$out/hooks/register.tsx"
echo "Installed in $out"
echo 'Add that folder to CLAUDE_CODE_PLUGIN_DIRS in ~/.claude/settings.json ("env"), then start a new session.'
