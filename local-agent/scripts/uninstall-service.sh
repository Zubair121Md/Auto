#!/bin/bash
set -euo pipefail
LABEL="com.applypilot.local-worker"
PLIST_DST="$HOME/Library/LaunchAgents/${LABEL}.plist"
launchctl bootout "gui/$(id -u)/${LABEL}" 2>/dev/null || true
rm -f "$PLIST_DST"
echo "Removed LaunchAgent $LABEL"
