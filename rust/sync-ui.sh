#!/usr/bin/env bash
# Copy the renderer (display-only JS/HTML) from the Electron app into the
# Tauri frontend and inject the bridge script. Run after any UI change in
# ../src until the Electron app is retired, then edit ui/ directly.
set -euo pipefail
cd "$(dirname "$0")"
cp ../src/index.html ../src/connect.html ../src/i18n.js ui/
for f in ui/index.html ui/connect.html; do
  # bridge.js must load before the page script that uses window.api
  sed -i 's|<script src="i18n.js"></script>|<script src="bridge.js"></script>\n<script src="i18n.js"></script>|' "$f"
done
echo "ui synced from ../src"
