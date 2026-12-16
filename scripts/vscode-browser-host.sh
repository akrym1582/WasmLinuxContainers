#!/usr/bin/env bash
set -euo pipefail

vsix=$(realpath -- "${1:?Usage: vscode-browser-host.sh VSIX CODE_BINARY CHROMIUM_BINARY}")
code=$(realpath -- "${2:?Missing VS Code binary}")
chromium=$(realpath -- "${3:?Missing Chromium binary}")
root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)
stage=$(mktemp -d)
cleanup() {
  local status=$?
  if ((status != 0)); then
    tail -40 "$stage/browser.stderr" 2>/dev/null || true
  fi
  local pid
  if read -r pid 2>/dev/null < "$stage/browser.pid" &&
     [[ "$pid" =~ ^[0-9]+$ ]] &&
     grep -Fzqx -- "--user-data-dir=$WLC_CHROMIUM_PROFILE" "/proc/$pid/cmdline" 2>/dev/null; then
    kill "$pid" 2>/dev/null || true
  fi
  rm -rf -- "$stage"
}
trap cleanup EXIT

export WLC_VSCODE_PROFILE="$stage/profile"
export WLC_VSCODE_EXTENSIONS="$stage/extensions"
export WLC_BROWSER_OPENED="$stage/opened"
export WLC_BROWSER_STDERR="$stage/browser.stderr"
export WLC_BROWSER_PID="$stage/browser.pid"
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
printf '%s\n' "$$" > "$WLC_BROWSER_PID"
exec "$WLC_CHROMIUM" --headless --no-sandbox --disable-dev-shm-usage \
  --disable-background-networking --no-first-run --no-default-browser-check \
  --remote-debugging-address=127.0.0.1 --remote-debugging-port=0 \
  --user-data-dir="$WLC_CHROMIUM_PROFILE" "$1" 2> "$WLC_BROWSER_STDERR"
OPENER
chmod +x "$stage/bin/xdg-open"

home="$stage/home"
cli="$(dirname -- "$code")/bin/code"
HOME="$home" "$cli" --user-data-dir "$WLC_VSCODE_PROFILE" \
  --extensions-dir "$WLC_VSCODE_EXTENSIONS" --install-extension "$vsix" --force
HOME="$home" "$cli" --user-data-dir "$WLC_VSCODE_PROFILE" \
  --extensions-dir "$WLC_VSCODE_EXTENSIONS" --list-extensions \
  | grep -Fx ymknr1582.wasm-linux-containers

# Xvfb itself still uses the runner's tool PATH. The actual Electron process,
# embedded extension host and launched browser inherit only this tiny PATH.
timeout 120 xvfb-run -a /usr/bin/env \
  -u DBUS_SESSION_BUS_ADDRESS -u ELECTRON_RUN_AS_NODE -u NODE_OPTIONS \
  HOME="$home" PATH="$stage/bin" BROWSER="$stage/bin/xdg-open" \
  GTK_USE_PORTAL=0 WLC_RELAY_ALLOW= "$code" \
  --user-data-dir "$WLC_VSCODE_PROFILE" \
  --extensions-dir "$WLC_VSCODE_EXTENSIONS" \
  --extensionDevelopmentPath="$stage/harness" \
  --extensionTestsPath="$root/vscode-browser-host.cjs" \
  --force-disable-user-env --disable-workspace-trust --skip-welcome --skip-release-notes --disable-gpu \
  --no-sandbox
