#!/bin/bash
# ApplyPilot local worker — used by LaunchAgent for 24/7 operation
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"

export PATH="/opt/homebrew/bin:/usr/local/bin:$PATH"

if [[ -f "$ROOT/.env" ]]; then
  set -a
  # shellcheck disable=SC1091
  source "$ROOT/.env"
  set +a
fi

mkdir -p "$ROOT/data/logs" "$ROOT/data/browser-profile"
LOG="$ROOT/data/logs/worker.log"

echo "[$(date -u +%Y-%m-%dT%H:%M:%SZ)] starting worker BACKEND=${BACKEND_API_URL:-unset}" >>"$LOG"
exec /opt/homebrew/bin/npm run worker >>"$LOG" 2>&1
