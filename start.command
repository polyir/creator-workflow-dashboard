#!/bin/sh
# macOS and Linux: starts the dashboard and opens it in the browser.
cd "$(dirname "$0")" || exit 1
command -v node >/dev/null || { echo "Install Node.js 22 or newer from https://nodejs.org, then run this again."; exit 1; }
exec node server.mjs --open
