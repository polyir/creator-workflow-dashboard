#!/usr/bin/env bash
# Run a command inside OpenMontage with API keys from the environment or the macOS Keychain.
# Keys live only in this process's environment: nothing is written to disk.
# Usage: om-env.sh <command...>     e.g. om-env.sh make preflight
set -euo pipefail
cd "${OPENMONTAGE_DIR:-$HOME/Developer/OpenMontage}"
k() { command -v security >/dev/null && security find-generic-password -s "$1" -w 2>/dev/null || true; }
export FAL_KEY="${FAL_KEY:-$(k "${FAL_KEYCHAIN_SERVICE:-fal-api-key}")}"
export ELEVENLABS_API_KEY="${ELEVENLABS_API_KEY:-$(k "${ELEVENLABS_KEYCHAIN_SERVICE:-elevenlabs-api-key}")}"
export PATH="$PWD/.venv/bin:$PATH"
exec "$@"
