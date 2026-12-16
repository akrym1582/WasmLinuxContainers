#!/usr/bin/env bash
set -euo pipefail

vsix=$(realpath -- "${1:?Usage: vscode-browser-host.sh VSIX CODE_BINARY CHROMIUM_BINARY}")
code=$(realpath -- "${2:?Missing VS Code binary}")
chromium=$(realpath -- "${3:?Missing Chromium binary}")
root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)
stage=$(mktemp -d)
trap 'rm -rf -- "$stage"' EXIT

export WLC_VSCODE_PROFILE="$stage/profile"
export WLC_VSCODE_EXTENSIONS="$stage/extensions"
export WLC_BROWSER_OPENED="$stage/opened"
export WLC_BROWSER_DOCUMENT="$stage/document"
export WLC_CHROMIUM="$chromium"
export WLC_CHROMIUM_PROFILE="$stage/chromium"
export XDG_CONFIG_HOME="$stage/config"
export XDG_DATA_HOME="$stage/data"
export XDG_CACHE_HOME="$stage/cache"
mkdir -p "$WLC_VSCODE_PROFILE/User" "$WLC_VSCODE_EXTENSIONS" "$stage/bin" \
  "$stage/harness" "$stage/home"

cat > "$WLC_VSCODE_PROFILE/User/settings.json" <<'SETTINGS'
{
  "extensions.autoCheckUpdates": false,
  "extensions.autoUpdate": false,
  "telemetry.telemetryLevel": "off",
  "wasmLinuxContainers.nodePath": "/no-external-node/in-this-test",
  "workbench.startupEditor": "none",
  "update.mode": "none",
  "workbench.externalUriOpeners": {
    "http://127.0.0.1:41724/**": "default"
  }
}
SETTINGS

cat > "$stage/harness/package.json" <<'MANIFEST'
{
  "name": "wlc-electron-probe",
  "publisher": "wlc-test",
  "version": "0.0.1",
  "main": "./extension.cjs",
  "engines": { "vscode": "^1.96.0" }
}
MANIFEST
printf "%s\n" 'exports.activate = () => {};' > "$stage/harness/extension.cjs"

# This stand-in is the Linux OS handler, not a stub of VS Code's API.
# It records the actual handoff and opens the workspace in real Chromium.
cat > "$stage/bin/xdg-open" <<'OPENER'
#!/bin/sh
set -eu
[ "$#" -eq 1 ] && [ "$1" = http://127.0.0.1:41724/ ]
printf '%s\n' "$1" > "$WLC_BROWSER_OPENED"
"$WLC_CHROMIUM" --headless --no-sandbox --disable-dev-shm-usage \
  --disable-background-networking --no-first-run --no-default-browser-check \
  --user-data-dir="$WLC_CHROMIUM_PROFILE" --dump-dom "$1" \
  > "$WLC_BROWSER_DOCUMENT.part"
mv "$WLC_BROWSER_DOCUMENT.part" "$WLC_BROWSER_DOCUMENT"
OPENER
chmod +x "$stage/bin/xdg-open"
ln -s /usr/bin/mv "$stage/bin/mv"

home="$stage/home"
cli="$(dirname -- "$code")/bin/code"
HOME="$home" "$cli" --user-data-dir "$WLC_VSCODE_PROFILE" \
  --extensions-dir "$WLC_VSCODE_EXTENSIONS" --install-extension "$vsix" --force
HOME="$home" "$cli" --user-data-dir "$WLC_VSCODE_PROFILE" \
  --extensions-dir "$WLC_VSCODE_EXTENSIONS" --list-extensions \
  | grep -Fx ymknr1582.wasm-linux-containers

# Xvfb itself still uses the runner's tool PATH. The actual Electron process,
# embedded extension host and launched browser inherit only this tiny PATH.
timeout 90 xvfb-run -a /usr/bin/env \
  -u DBUS_SESSION_BUS_ADDRESS -u ELECTRON_RUN_AS_NODE -u NODE_OPTIONS \
  HOME="$home" PATH="$stage/bin" BROWSER="$stage/bin/xdg-open" \
  GTK_USE_PORTAL=0 WLC_RELAY_ALLOW= "$code" \
  --user-data-dir "$WLC_VSCODE_PROFILE" \
  --extensions-dir "$WLC_VSCODE_EXTENSIONS" \
  --extensionDevelopmentPath="$stage/harness" \
  --extensionTestsPath="$root/vscode-browser-host.cjs" \
  --force-disable-user-env --disable-workspace-trust --skip-welcome --skip-release-notes --disable-gpu \
  --no-sandbox
