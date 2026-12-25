#!/bin/sh
# macOS and Linux: starts the dashboard and opens it in the browser.
cd "$(dirname "$0")" || exit 1
if ! node -e 'process.exit(Number(process.versions.node.split(".")[0]) >= 22 ? 0 : 1)' 2>/dev/null; then
  echo "Node.js 22 or newer is needed (free). The download page is opening; install it, then run this file again."
  (command -v open >/dev/null && open https://nodejs.org/en/download) || xdg-open https://nodejs.org/en/download 2>/dev/null
  exit 1
fi
exec node server.mjs --open
