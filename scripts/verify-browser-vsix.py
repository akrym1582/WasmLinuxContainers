"""Check the combined VSIX and fail if it looks like a desktop-only or offline build."""

import argparse
import csv
import hashlib
import io
import json
import tarfile
from pathlib import Path
from zipfile import ZipFile

parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument("vsix")
parser.add_argument("--with-source-notice", action="store_true")
args = parser.parse_args()
package = args.vsix

required = {
    "extension/package.json",
    "extension/LICENSE.txt",
    "extension/THIRD-PARTY-NOTICES.md",
    "extension/out/browser-provenance.json",
    "extension/out/browser-web/devcontainer/notices/packages.tsv",
    "extension/out/extension.js",
    "extension/out/windows-terminal.js",
    "extension/out/windows-diagnostic.js",
    "extension/out/browser.js",
    "extension/out/browser-workspace.mjs",
    "extension/out/docker-terminal.mjs",
    "extension/guest/setup-docker.sh",
    "extension/node_modules/unkernel/dist/cli.mjs",
    "extension/node_modules/unkernel/dist/unkernel.wasm",
    "extension/out/browser-relay/policy.mjs",
    "extension/out/browser-relay/devcontainer.mjs",
    "extension/out/project-container.mjs",
    "extension/out/project-plan.mjs",
    "extension/out/project-share.mjs",
    "extension/out/browser-relay/server.mjs",
    "extension/out/browser-relay/inbound.mjs",
    "extension/out/browser-web/index.html",
    "extension/out/browser-web/licenses/xterm.txt",
    "extension/out/browser-web/licenses/xterm-addon-fit.txt",
    "extension/out/browser-web/debian.erofs",
    "extension/out/browser-web/runtime/web.mjs",
    "extension/out/browser-web/runtime/_chunks/core.mjs",
    "extension/out/browser-web/vscode-worker.mjs",
    "extension/out/browser-web/roslyn-worker.mjs",
    "extension/out/browser-web/roslyn-project.mjs",
    *("extension/out/browser-web/roslyn/" + file for file in (
        "dotnet.js", "dotnet.native.wasm", "BrowserMembers.wasm", "Microsoft.CodeAnalysis.wasm",
        "Microsoft.CodeAnalysis.CSharp.wasm", "common-notices.rtf", "csharp-notices.rtf",
        "LICENSE.TXT", "THIRD-PARTY-NOTICES.TXT", "SDK-NOTICES.TXT")),
    "extension/out/browser-web/vscode-image.mjs",
    "extension/out/browser-web/linux.mjs",
    "extension/out/browser-web/git-runtime.mjs",
    "extension/out/browser-web/runtime/unkernel.wasm",
    "extension/out/browser-web/devcontainer/engine.tgz",
    "extension/out/browser-web/devcontainer/runtime.json",
    "extension/out/browser-web/git-runtime/packages.tgz",
    "extension/out/browser-web/git-runtime/runtime.json",
    "extension/out/browser-web/git-runtime/notices/packages.tsv",
}
input_paths = {
    "web/roslyn/packages.lock.json",
    "web/roslyn/global.json",
    "web/roslyn/BrowserMembers.csproj",
    "web/roslyn/Program.cs",
    "package-lock.json",
    "web/package-lock.json",
    "web/probes/browser-docker/debs.lock",
    "web/git-debs.lock",
}
root = Path(__file__).resolve().parent.parent
required_commands = {
    "wasmLinuxContainers.dotnet",
    "wasmLinuxContainers.debugGuest",
    "wasmLinuxContainers.openInDebian",
    "wasmLinuxContainers.start",
    "wasmLinuxContainers.startDocker",
    "wasmLinuxContainers.startDevContainer",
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
    # The builder also creates provenance, so compare independently to the
    # checked-in reconstruction, including all notices and satellite assemblies.
    roslyn = "extension/out/browser-web/roslyn/"
    inventory = json.loads((root / "docs/audit/roslyn-assets.json").read_bytes())["files"]
    if {name.removeprefix(roslyn) for name in entries if name.startswith(roslyn)} != set(inventory):
        raise SystemExit("Browser Roslyn file set changed. Reconstruct and review the payload.")
    for name, row in inventory.items():
        if entries[roslyn + name] != row["bytes"] or hashlib.sha256(archive.read(roslyn + name)).hexdigest() != row["sha256"]:
            raise SystemExit("Browser Roslyn payload changed: " + name)
    notice = "release/CORRESPONDING-SOURCE.md"
    expected_release = {"extension/" + notice} if args.with_source_notice else set()
    if {p for p in entries if p.startswith("extension/release/")} != expected_release:
        raise SystemExit("Unexpected release directory contents")
    if args.with_source_notice and (not entries["extension/" + notice] or archive.read("extension/" + notice) != (root / notice).read_bytes()):
        raise SystemExit("Packaged source notice differs from the generated notice")
    image = "extension/out/browser-web/debian.erofs"
    with archive.open(image) as stream:
        if entries[image] != 77_791_232 or hashlib.file_digest(stream, "sha256").hexdigest() != "15c80aff5089bf6cbcd82964bcecafa1bea5086aa526170bcbd4974b947cdf78":
            raise SystemExit("Debian image differs from the pinned release")
    # vsce normalizes the root LICENSE filename to LICENSE.txt in the archive.
    for source, packaged in (
        ("LICENSE", "extension/LICENSE.txt"),
        ("THIRD-PARTY-NOTICES.md", "extension/THIRD-PARTY-NOTICES.md"),
    ):
        if archive.read(packaged) != (root / source).read_bytes():
            raise SystemExit("Combined VSIX license or notice differs from source: " + source)
    if archive.read("extension/out/browser-relay/devcontainer.mjs") != (root / "web/src/devcontainer.mjs").read_bytes():
        raise SystemExit("Desktop and browser must use the same Dev Container parser")
    for name, npm_package, filename in (
        ("xterm", "@xterm/xterm", "LICENSE"),
        ("xterm-addon-fit", "@xterm/addon-fit", "LICENSE"),
        ("vite", "vite", "LICENSE.md"),
        ("rolldown", "rolldown", "LICENSE"),
        ("rolldown-third-party", "rolldown", "THIRD-PARTY-LICENSE"),
    ):
        expected = (root / "web/node_modules" / npm_package / filename).read_bytes()
        if archive.read(f"extension/out/browser-web/licenses/{name}.txt") != expected:
            raise SystemExit("Browser dependency license does not match the locked package: " + npm_package)
    runtime_notices = "extension/out/browser-web/licenses/runtime/"
    notice_index = root / "web/licenses/runtime-notices.json"
    index_bytes = notice_index.read_bytes()
    if archive.read(runtime_notices + notice_index.name) != index_bytes:
        raise SystemExit("Runtime notice index does not match checkout")
    filenames = {notice_index.name}
    for item in json.loads(index_bytes):
        name = item["filename"]
        if name != Path(name).name or name in filenames:
            raise SystemExit("Unsafe or duplicate runtime notice: " + name)
        filenames.add(name)
        contents = archive.read(runtime_notices + name)
        if hashlib.sha256(contents).hexdigest() != item["sha256"]:
            raise SystemExit("Runtime notice digest mismatch: " + name)
    if {name.removeprefix(runtime_notices) for name in entries if name.startswith(runtime_notices)} != filenames:
        raise SystemExit("Unexpected or missing indexed runtime notices")
    for name in ("LICENSE", "LICENSE-MIT", "THIRD-PARTY.md",
                 "dist/unkernel.wasm", "dist/virgl.wasm", "dist/kwvk-naga.wasm"):
        desktop = archive.read("extension/node_modules/unkernel/" + name)
        browser = archive.read("extension/out/browser-web/runtime/" + name.removeprefix("dist/"))
        if desktop != browser or desktop != (root / "node_modules/unkernel" / name).read_bytes():
            raise SystemExit("The unkernel file must match the locked package in both launch paths: " + name)
    for name in ("redistribution.json", "browser-redistribution.json", "browser-source-inputs.json"):
        if "extension/release/" + name in entries:
            raise SystemExit("The VSIX must not embed release review controls: " + name)
    if "extension/docs/audit/browser-source-inputs-draft.json" in entries:
        raise SystemExit("The VSIX must not embed the source audit draft")
    if any(path.startswith("extension/offline-assets/") for path in entries):
        raise SystemExit("Offline-only assets must not be in the combined VSIX")
    starter_entries = {"react-starter.tgz", "base-encode.txt", "seahash.txt", "serde-detach-mpl.txt", "rust-linked-notices.md"}
    starter_markers = (
        b"react-starter.tgz", b"wlc-react-devcontainer", b"Set up React/Vite",
        b"Start React Dev Container", b"Start sample server", b".wlc-devcontainer-v1",
        b"wlc-preview.pl", b"/workspaces/react-vite",
    )
    for path in entries:
        if path.startswith("extension/web/react-starter/") or (
            path.startswith("extension/out/browser-web/")
            and (Path(path).name in starter_entries or "react-starter" in Path(path).parts)
        ):
            raise SystemExit("The combined VSIX must not include starter assets: " + path)
        if path.startswith(("extension/out/browser-web/assets/", "extension/out/browser-relay/")) or path == "extension/out/browser-web/index.html":
            if path.endswith((".js", ".mjs", ".html")) and any(marker in archive.read(path) for marker in starter_markers):
                raise SystemExit("The combined VSIX must not include starter code: " + path)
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
    git_asset = "extension/out/browser-web/git-runtime/"
    git_runtime = json.loads(archive.read(git_asset + "runtime.json"))
    if git_runtime.get("format") != "wlc-debian-git-v1":
        raise SystemExit("Invalid bundled Git runtime manifest")
    git_tar = git_asset + "packages.tgz"
    with archive.open(git_tar) as contents:
        if (entries[git_tar] != git_runtime.get("size")
                or hashlib.file_digest(contents, "sha256").hexdigest() != git_runtime.get("sha256")):
            raise SystemExit("Bundled Git archive does not match the runtime manifest")
    pins = {}
    for line in (root / "web/git-debs.lock").read_text(encoding="utf-8").splitlines():
        name, version, arch, sha, path = line.split("\t")
        if not name or name in pins or arch not in {"all", "arm64"}:
            raise SystemExit("Invalid or duplicate Git package lock identity")
        pins[name] = (version, arch, sha, path)
    with archive.open(git_asset + "notices/packages.tsv") as contents:
        git_rows = list(csv.DictReader(io.TextIOWrapper(contents, encoding="utf-8"), delimiter="\t"))
    if len(git_rows) != len(pins) or {row["package"] for row in git_rows} != set(pins):
        raise SystemExit("Combined VSIX does not preserve the locked Git package notices")
    for row in git_rows:
        if (row["version"], row["architecture"], row["deb_sha256"], row["deb_path"]) != pins[row["package"]]:
            raise SystemExit("Git package notice identity differs from the lock")
        if not row["source"] or not row["source_version"]:
            raise SystemExit("Missing Git package source identity")
        with archive.open(git_asset + "notices/" + row["package"] + ".copyright") as contents:
            if hashlib.file_digest(contents, "sha256").hexdigest() != row["copyright_sha256"]:
                raise SystemExit("Git package notice hash mismatch")
    expected_git_debs = {Path(pin[3]).name: pin[2] for pin in pins.values()}
    seen_git_debs = set()
    with archive.open(git_tar) as contents, tarfile.open(fileobj=contents, mode="r|gz") as git_packages:
        for member in git_packages:
            name = member.name.removeprefix("./")
            if name == "." and member.isdir():
                continue
            if not member.isfile() or name not in expected_git_debs or name in seen_git_debs:
                raise SystemExit("Unexpected bundled Git package member: " + member.name)
            with git_packages.extractfile(member) as deb:
                if hashlib.file_digest(deb, "sha256").hexdigest() != expected_git_debs[name]:
                    raise SystemExit("Combined VSIX Git .deb hash mismatch: " + name)
            seen_git_debs.add(name)
    if seen_git_debs != set(expected_git_debs):
        raise SystemExit("Combined VSIX lacks locked Git .deb members")
    manifest = json.loads(archive.read("extension/package.json"))
    if manifest.get("main") != "./out/extension.js" or manifest.get("browser") != "./out/browser.js":
        raise SystemExit("Expected desktop and web entry points in the same VSIX")
    for name in ("linux.mjs", "git-runtime.mjs", "vscode-worker.mjs", "vscode-image.mjs", "workspace.mjs", "compose.mjs", "guest-queue.mjs", "dotnet.mjs", "tool-pipe.mjs", "devcontainer-runtime.mjs", "devcontainer.mjs", "development.mjs", "preview-client.mjs", "vite-socket.mjs"):
        if archive.read("extension/out/browser-web/" + name) != (root / "web/src" / name).read_bytes():
            raise SystemExit("Web terminal module mismatch: " + name)
    if {"language": "csharp"} not in manifest["contributes"].get("breakpoints", []) or not any(d.get("type") == "wlc-coreclr" for d in manifest["contributes"].get("debuggers", [])):
        raise SystemExit("Missing guest debug adapter or C# breakpoints")
    commands = {command["command"] for command in manifest["contributes"]["commands"]}
    if missing_commands := required_commands - commands:
        raise SystemExit("Missing combined VSIX commands: " + ", ".join(sorted(missing_commands)))
    if (manifest["publisher"], manifest["name"]) != ("ymknr1582", "wasm-linux-containers"):
        raise SystemExit("Unexpected combined VSIX extension ID")

print("Verified combined browser VSIX:", package)
