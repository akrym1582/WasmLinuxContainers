"""Check the combined VSIX and fail if it looks like a desktop-only or offline build."""

import argparse
import csv
import hashlib
import io
import json
from pathlib import Path
from zipfile import ZipFile

parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument("vsix")
package = parser.parse_args().vsix

required = {
    "extension/package.json",
    "extension/LICENSE.txt",
    "extension/THIRD-PARTY-NOTICES.md",
    "extension/out/browser-provenance.json",
    "extension/out/browser-web/devcontainer/notices/packages.tsv",
    "extension/out/extension.js",
    "extension/out/browser-workspace.mjs",
    "extension/out/docker-terminal.mjs",
    "extension/guest/setup-docker.sh",
    "extension/node_modules/unkernel/dist/cli.mjs",
    "extension/node_modules/unkernel/dist/unkernel.wasm",
    "extension/out/browser-relay/policy.mjs",
    "extension/out/browser-relay/server.mjs",
    "extension/out/browser-web/index.html",
    "extension/out/browser-web/licenses/xterm.txt",
    "extension/out/browser-web/licenses/xterm-addon-fit.txt",
    "extension/out/browser-web/debian.erofs",
    "extension/out/browser-web/runtime/web.mjs",
    "extension/out/browser-web/runtime/unkernel.wasm",
    "extension/out/browser-web/react-starter.tgz",
    "extension/out/browser-web/devcontainer/engine.tgz",
    "extension/out/browser-web/devcontainer/runtime.json",
}
input_paths = {
    "package-lock.json",
    "web/package-lock.json",
    "web/react-starter/package-lock.json",
    "web/probes/browser-docker/debs.lock",
}
root = Path(__file__).resolve().parent.parent
required_commands = {
    "wasmLinuxContainers.start",
    "wasmLinuxContainers.startDocker",
    "wasmLinuxContainers.openBrowserWorkspace",
}

with ZipFile(package) as archive:
    members = archive.infolist()
    entries = {entry.filename: entry.file_size for entry in members}
    if len(entries) != len(members):
        raise SystemExit("Combined VSIX contains duplicate entry names")
    missing = sorted(path for path in required if not entries.get(path))
    if missing:
        raise SystemExit("Missing or empty combined VSIX entries: " + ", ".join(missing))
    # vsce normalizes the root LICENSE filename to LICENSE.txt in the archive.
    for source, packaged in (
        ("LICENSE", "extension/LICENSE.txt"),
        ("THIRD-PARTY-NOTICES.md", "extension/THIRD-PARTY-NOTICES.md"),
    ):
        if archive.read(packaged) != (root / source).read_bytes():
            raise SystemExit("Combined VSIX license or notice differs from source: " + source)
    for name, npm_package in (("xterm", "@xterm/xterm"), ("xterm-addon-fit", "@xterm/addon-fit")):
        expected = (root / "web/node_modules" / npm_package / "LICENSE").read_bytes()
        if archive.read(f"extension/out/browser-web/licenses/{name}.txt") != expected:
            raise SystemExit("Browser dependency license does not match the locked package: " + npm_package)
    for name in ("LICENSE", "LICENSE-MIT", "THIRD-PARTY.md",
                 "dist/unkernel.wasm", "dist/virgl.wasm", "dist/kwvk-naga.wasm"):
        desktop = archive.read("extension/node_modules/unkernel/" + name)
        browser = archive.read("extension/out/browser-web/runtime/" + name.removeprefix("dist/"))
        if desktop != browser or desktop != (root / "node_modules/unkernel" / name).read_bytes():
            raise SystemExit("The unkernel file must match the locked package in both launch paths: " + name)
    for name in ("redistribution.json", "browser-redistribution.json", "browser-source-inputs.json"):
        if "extension/release/" + name in entries:
            raise SystemExit("The VSIX must not embed release review controls: " + name)
    if any(path.startswith("extension/offline-assets/") for path in entries):
        raise SystemExit("Offline-only assets must not be in the combined VSIX")
    if archive.testzip() is not None:
        raise SystemExit("Combined VSIX contains a corrupted entry")
    provenance = json.loads(archive.read("extension/out/browser-provenance.json"))
    if provenance.get("format") != "wlc-browser-vsix-inputs-v1":
        raise SystemExit("Unexpected browser provenance format")
    if set(provenance["inputs"]) != input_paths:
        raise SystemExit("Unexpected browser provenance inputs")
    for path, expected in provenance["inputs"].items():
        with (root / path).open("rb") as contents:
            if hashlib.file_digest(contents, "sha256").hexdigest() != expected:
                raise SystemExit("Combined VSIX input hash mismatch: " + path)
    prefixes = ("extension/out/browser-web/", "extension/out/browser-relay/")
    assets = {
        path.removeprefix("extension/")
        for path in entries
        if path.startswith(prefixes) and not path.endswith("/")
    }
    if set(provenance["files"]) != assets:
        raise SystemExit("Combined VSIX asset inventory does not match provenance")
    for path, expected in provenance["files"].items():
        with archive.open("extension/" + path) as contents:
            if hashlib.file_digest(contents, "sha256").hexdigest() != expected:
                raise SystemExit("Combined VSIX asset hash mismatch: " + path)
    notices = "extension/out/browser-web/devcontainer/notices/"
    with archive.open(notices + "packages.tsv") as contents:
        rows = list(csv.DictReader(io.TextIOWrapper(contents, encoding="utf-8"), delimiter="\t"))
    expected_packages = {"busybox-static", "containerd", "crun", "docker-cli", "docker.io", "runc", "libyajl2"}
    if len(rows) != len(expected_packages) or {row["package"] for row in rows} != expected_packages:
        raise SystemExit("Missing or duplicate pinned Docker package notices")
    lock = (root / "web/probes/browser-docker/debs.lock").read_text(encoding="utf-8")
    expected_pins = {tuple(line.split()) for line in lock.splitlines() if line}
    if {(row["deb_sha256"], row["deb_path"]) for row in rows} != expected_pins:
        raise SystemExit("Docker package notices do not match the Debian lock")
    for row in rows:
        if row["architecture"] != "arm64" or not row["source"] or not row["source_version"]:
            raise SystemExit("Missing Docker package source identity: " + row["package"])
        with archive.open(notices + row["package"] + ".copyright") as contents:
            if hashlib.file_digest(contents, "sha256").hexdigest() != row["copyright_sha256"]:
                raise SystemExit("Docker package notice hash mismatch: " + row["package"])
    manifest = json.loads(archive.read("extension/package.json"))
    commands = {command["command"] for command in manifest["contributes"]["commands"]}
    if missing_commands := required_commands - commands:
        raise SystemExit("Missing combined VSIX commands: " + ", ".join(sorted(missing_commands)))
    if (manifest["publisher"], manifest["name"]) != ("ymknr1582", "wasm-linux-containers"):
        raise SystemExit("Unexpected combined VSIX extension ID")

print("Verified combined browser VSIX:", package)
