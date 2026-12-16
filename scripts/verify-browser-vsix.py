"""Check the combined VSIX and fail if it looks like a desktop-only or offline build."""

import argparse
import json
from zipfile import ZipFile

parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument("vsix")
package = parser.parse_args().vsix

required = {
    "extension/package.json",
    "extension/out/extension.js",
    "extension/out/browser-workspace.mjs",
    "extension/out/docker-terminal.mjs",
    "extension/guest/setup-docker.sh",
    "extension/node_modules/unkernel/dist/cli.mjs",
    "extension/node_modules/unkernel/dist/unkernel.wasm",
    "extension/out/browser-relay/policy.mjs",
    "extension/out/browser-relay/server.mjs",
    "extension/out/browser-web/index.html",
    "extension/out/browser-web/debian.erofs",
    "extension/out/browser-web/runtime/web.mjs",
    "extension/out/browser-web/runtime/unkernel.wasm",
    "extension/out/browser-web/react-starter.tgz",
    "extension/out/browser-web/devcontainer/engine.tgz",
    "extension/out/browser-web/devcontainer/runtime.json",
}
required_commands = {
    "wasmLinuxContainers.start",
    "wasmLinuxContainers.startDocker",
    "wasmLinuxContainers.openBrowserWorkspace",
}

with ZipFile(package) as archive:
    entries = {entry.filename: entry.file_size for entry in archive.infolist()}
    missing = sorted(path for path in required if not entries.get(path))
    if missing:
        raise SystemExit("Missing or empty combined VSIX entries: " + ", ".join(missing))
    if any(path.startswith("extension/offline-assets/") for path in entries):
        raise SystemExit("Offline-only assets must not be in the combined VSIX")
    if archive.testzip() is not None:
        raise SystemExit("Combined VSIX contains a corrupted entry")
    manifest = json.loads(archive.read("extension/package.json"))
    commands = {command["command"] for command in manifest["contributes"]["commands"]}
    if missing_commands := required_commands - commands:
        raise SystemExit("Missing combined VSIX commands: " + ", ".join(sorted(missing_commands)))
    if (manifest["publisher"], manifest["name"]) != ("ymknr1582", "wasm-linux-containers"):
        raise SystemExit("Unexpected combined VSIX extension ID")

print("Verified combined browser VSIX:", package)
