#!/usr/bin/env bash
set -euo pipefail

vsix=$(realpath -- "${1:?Usage: vscode-linux-host.sh VSIX CODE_BINARY}")
code=$(realpath -- "${2:?Missing VS Code binary}")
root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)
stage=$(mktemp -d)
trap 'rm -rf -- "$stage"' EXIT
export UNKERNEL_CACHE_DIR="$stage/distro"
mkdir "$stage/work"
echo shared-content > "$stage/work/input"
export WLC_VSCODE_PROFILE="$stage/profile"
export WLC_VSCODE_EXTENSIONS="$stage/extensions"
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
  "workbench.startupEditor": "none",
  "terminal.integrated.showExitAlert": false,
  "update.mode": "none"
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

home="$stage/home"
cli="$(dirname -- "$code")/bin/code"
HOME="$home" "$cli" --user-data-dir "$WLC_VSCODE_PROFILE" \
  --extensions-dir "$WLC_VSCODE_EXTENSIONS" --install-extension "$vsix" --force
HOME="$home" "$cli" --user-data-dir "$WLC_VSCODE_PROFILE" \
  --extensions-dir "$WLC_VSCODE_EXTENSIONS" --list-extensions \
  | grep -Fx ymknr1582.wasm-linux-containers

# The combined VSIX must not need the distro index, even on a cold boot.
if compgen -G "$WLC_VSCODE_EXTENSIONS/ymknr1582.wasm-linux-containers-*/out/browser-web/debian.erofs" >/dev/null; then
  export UNKERNEL_RELEASE_URL=http://127.0.0.1:1/
fi
timeout 180 xvfb-run -a /usr/bin/env \
  -u DBUS_SESSION_BUS_ADDRESS -u ELECTRON_RUN_AS_NODE -u NODE_OPTIONS \
  HOME="$home" PATH="$stage/bin" "$code" "$stage/work" \
  --user-data-dir "$WLC_VSCODE_PROFILE" \
  --extensions-dir "$WLC_VSCODE_EXTENSIONS" \
  --extensionDevelopmentPath="$stage/harness" \
  --extensionTestsPath="$root/vscode-linux-host.cjs" \
  --force-disable-user-env --disable-workspace-trust --skip-welcome --skip-release-notes --disable-gpu \
  --no-sandbox
