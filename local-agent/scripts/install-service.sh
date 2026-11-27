#!/bin/bash
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
LABEL="com.applypilot.local-worker"
PLIST_SRC="$ROOT/launchd/${LABEL}.plist"
PLIST_DST="$HOME/Library/LaunchAgents/${LABEL}.plist"

mkdir -p "$HOME/Library/LaunchAgents" "$ROOT/data/logs" "$ROOT/data/browser-profile"
chmod +x "$ROOT/scripts/run-worker.sh"

# Ensure Chromium exists for headless verify
if [[ ! -d "$HOME/Library/Caches/ms-playwright" ]] && [[ ! -d "$HOME/Library/Caches/ms-playwright-go" ]]; then
  echo "Installing Playwright Chromium (one-time)…"
  (cd "$ROOT" && npm run install:browsers) || true
fi

cp "$PLIST_SRC" "$PLIST_DST"
launchctl bootout "gui/$(id -u)/${LABEL}" 2>/dev/null || true
launchctl bootstrap "gui/$(id -u)" "$PLIST_DST"
launchctl enable "gui/$(id -u)/${LABEL}" 2>/dev/null || true
launchctl kickstart -k "gui/$(id -u)/${LABEL}"

echo ""
echo "ApplyPilot local worker is installed for 24/7 (while you are logged in)."
echo "  Label:  $LABEL"
echo "  Logs:   $ROOT/data/logs/worker.log"
echo "  Stop:   npm run uninstall:service"
echo "  Status: launchctl print gui/$(id -u)/${LABEL} | head"
echo ""
echo "Dashboard should show Online within ~30s (API: ${BACKEND_API_URL:-see .env})."
