#!/usr/bin/env python3
"""Validate a reviewed combined-browser release; never publish or write repository state."""

import argparse
import hashlib
import json
import re
import subprocess
import tempfile
import xml.etree.ElementTree as ET
from pathlib import Path
from urllib.parse import urlsplit
from zipfile import ZipFile

REPOSITORY = "akrym1582/WasmLinuxContainers"
EVIDENCE = {
    "LICENSE", "THIRD-PARTY-NOTICES.md", "release/CORRESPONDING-SOURCE.template.md",
    "release/browser-source-inputs.json", "docs/audit/debian-sources.json",
    "package.json", "package-lock.json", "web/package.json", "web/package-lock.json",
    "web/probes/browser-docker/debs.lock", "web/git-debs.lock",
    "web/scripts/prepare-assets.mjs", "web/scripts/bundle-entry.mjs",
    "web/scripts/prepare-devcontainer.sh", "web/scripts/prepare-git.sh",
    "web/probes/browser-docker/prepare-assets.sh", "scripts/package-browser.mts",
    ".vscodeignore", "web/vite.config.mjs", "web/licenses",
    "docs/audit/roslyn-assets.json", "docs/audit/roslyn.md", "scripts/audit-roslyn.py",
    "scripts/verify-browser-vsix.py",
    "scripts/stage-roslyn.mts", "web/roslyn/BrowserMembers.csproj",
    "web/roslyn/Program.cs", "web/roslyn/global.json", "web/roslyn/packages.lock.json",
}
COMPONENTS = {
    "unkernel", "linux", "alpine-busybox", "virgl", "emscripten-llvm",
    "naga-crates", "wland", "xwayland-satellite",
    "browser-npm", "guest-graphics",
}
SOURCE_HOSTS = {
    "github.com", "codeload.github.com", "raw.githubusercontent.com", "cdn.kernel.org",
    "busybox.net", "gitlab.alpinelinux.org", "gitlab.freedesktop.org",
    "chromium.googlesource.com", "storage.googleapis.com", "static.crates.io",
    "kojipkgs.fedoraproject.org", "nodejs.org", "registry.npmjs.org",
}


def require(condition, message):
    if not condition:
        raise ValueError(message)


def no_duplicates(pairs):
    result = dict(pairs)
    require(len(result) == len(pairs), "Duplicate key in release JSON")
    return result


def read_json(path):
    return json.loads(path.read_text(encoding="utf-8"), object_pairs_hook=no_duplicates)


def digest(path):
    with path.open("rb") as data:
        return hashlib.file_digest(data, "sha256").hexdigest()


def valid_digest(value):
    return isinstance(value, str) and re.fullmatch(r"[0-9a-f]{64}", value) is not None


def file_spec(size, sha):
    return type(size) is int and 0 < size < 2**31 and valid_digest(sha)


def asset_names(version):
    return {
        f"wasm-linux-containers-browser-{version}.vsix",
        f"wasm-linux-containers-debian-sources-{version}.tar.gz",
        f"wasm-linux-containers-other-sources-{version}.tar.gz",
    }


def review_data(path):
    require(path.is_file(), f"Missing reviewed browser redistribution record: {path}")
    data = read_json(path)
    require(
        isinstance(data, dict) and set(data) == {"format", "evidence"}
        and data["format"] == "wlc-browser-redistribution-v2",
        "Only a reviewed combined-browser dependency record is accepted",
    )
    evidence = data["evidence"]
    require(
        isinstance(evidence, dict) and set(evidence) == EVIDENCE and all(map(valid_digest, evidence.values())),
        "Incomplete or invalid browser release evidence record",
    )
    return evidence


def expected_download(version, name):
    return f"https://github.com/{REPOSITORY}/releases/download/v{version}/{name}"


def checked_file(path, source):
    require(
        path.is_file() and not path.is_symlink() and path.resolve().is_relative_to(source.resolve())
        and path.stat().st_size > 0,
        "Missing or unsafe release evidence: " + str(path),
    )
    return path


def evidence_digest(source, name):
    path = source / name
    if name == "web/licenses":
        require(path.is_dir() and not path.is_symlink(), "Missing notice directory")
        files = {
            item.relative_to(path).as_posix(): digest(checked_file(item, source))
            for item in path.rglob("*") if not item.is_dir() or item.is_symlink()
        }
        require(files, "Empty notice directory")
        payload = files
    elif name in {"package.json", "package-lock.json"}:
        # A version-only release must not require reapproval of unchanged dependencies.
        payload = read_json(checked_file(path, source))
        payload.pop("version", None)
        if name == "package-lock.json":
            payload["packages"][""].pop("version", None)
    else:
        return digest(checked_file(path, source))
    return hashlib.sha256(json.dumps(payload, sort_keys=True, separators=(",", ":")).encode()).hexdigest()


def version_for(source):
    version = read_json(source / "package.json").get("version")
    require(
        isinstance(version, str) and re.fullmatch(r"(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)", version),
        "Invalid release version in package.json",
    )
    return version


def verify_evidence(evidence, source, expected_sha):
    require(re.fullmatch(r"[0-9a-f]{40}", expected_sha), "Invalid workflow revision")
    revision = subprocess.check_output(
        ["git", "-C", str(source), "rev-parse", "HEAD"], text=True,
    ).strip()
    require(revision == expected_sha, "Candidate is not the exact workflow commit")
    for path, sha in evidence.items():
        require(evidence_digest(source, path) == sha, "Changed reviewed browser evidence: " + path)


def write_source_instructions(source, version):
    notes = source / "release/CORRESPONDING-SOURCE.md"
    template = checked_file(source / "release/CORRESPONDING-SOURCE.template.md", source)
    links = [f"- [{name}]({expected_download(version, name)})"
             for name in sorted(asset_names(version)) if name.endswith(".tar.gz")]
    with notes.open("x", encoding="utf-8") as f:
        f.write(template.read_text(encoding="utf-8").rstrip() + "\n\n## Corresponding-source downloads\n\n"
                + "\n".join(links) + "\n")


# Pin reviewed packages independently of the eventual merge commit.
VSIX_PINS = {
    "0.0.10": {
        "size": 189486564, "sha256": "8bbb8a715b1b7353815552086fdc111e44e79a053df0a74c3cd5c5eb30351327",
    },
    "0.0.9": {
        "size": 189480782, "sha256": "9f05a26f29df1848ce51d0027129c2b822a41b07c6aa754386c62253b6fbf3a5",
    },
    "0.0.8": {
        "size": 175319209, "sha256": "bc2623f2e02c427e12c69bc4a4f5e691684d7d38c302167e86051f084b9a82d1",
    },
    "0.0.7": {
        "size": 175318477, "sha256": "a5b4ead3fdc1071bedb10a8ac0455aaf0f53e4bb28706c4767d0f071b02f52c8",
    },
    "0.0.6": {
        "size": 175316282, "sha256": "d9b389c17d8e6406ce815023627c1cc412ad2b5005bcb8eb7d76ad386a6d9c88",
    },
    "0.0.5": {
        "size": 175315065, "sha256": "85dc8e2e5134a12b8e959f9d988cfff15e7fc8d53b2518342863a0d134ff68cd",
    },
    "0.0.3": {
        "size": 175256166, "sha256": "e432476b7d1513046519fdbdfa96f1f84f007496d2dabbfd917afeb1730b3b88",
    },
    "0.0.4": {
        "size": 175269973, "sha256": "243fc9150e138bc4423f3bfbd99891d975c1043358db35cbc34b93c7e55cc992",
    },
}


def asset_receipt(version, source_commit, directory):
    require(directory.is_dir(), "The release payload directory is missing")
    require({item.name for item in directory.iterdir()} == asset_names(version),
            "Release payload has missing or unexpected assets")
    assets = {}
    for name in sorted(asset_names(version)):
        path = checked_file(directory / name, directory)
        size = path.stat().st_size
        require(0 < size < 2**31, "Release asset exceeds GitHub's per-file limit: " + name)
        assets[name] = {"size": size, "sha256": digest(path)}
    # 0.0.5 through 0.0.10 share the source archive with the Rolldown helpers.
    if version in VSIX_PINS:
        require(assets == {
            f"wasm-linux-containers-browser-{version}.vsix": VSIX_PINS[version],
            f"wasm-linux-containers-debian-sources-{version}.tar.gz": {
                "size": 466770854, "sha256": "3eb3d79d0bbf87ad41b6599d1a9ffaf6b89631376884a00b75979a88b2aa872b",
            },
            f"wasm-linux-containers-other-sources-{version}.tar.gz": {
                "size": 552207533, "sha256": "499f0ecba4e8a04b80fac5d2e3304403b1a09409b0eebd39de2fe10b6eaac877",
            } if version in {"0.0.5", "0.0.6", "0.0.7", "0.0.8", "0.0.9", "0.0.10"} else {
                "size": 551955015, "sha256": "91b0e180efe0ff714a55600d46407d8be588020ad4cec4afa8dd825de8d30260",
            },
        }, f"Unexpected v{version} payload size or SHA-256")
    return {"sourceCommit": source_commit, "version": version, "assets": assets}


def source_inputs(path):
    data = read_json(path)
    require(
        isinstance(data, dict) and set(data) == {"format", "files"}
        and data["format"] == "wlc-other-source-inputs-v1"
        and isinstance(data["files"], list),
        "Invalid reviewed non-Debian source inputs",
    )
    seen = set()
    for row in data["files"]:
        require(
            isinstance(row, dict) and set(row) == {"component", "filename", "size", "sha256", "url"},
            "Invalid non-Debian source file record",
        )
        component, filename, size, sha, url = (row[k] for k in ("component", "filename", "size", "sha256", "url"))
        require(isinstance(component, str) and component in COMPONENTS, "Unknown source component")
        require(isinstance(filename, str) and re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9._+~-]{0,180}", filename), "Unsafe source filename")
        require((component, filename) not in seen and file_spec(size, sha), "Duplicate or invalid source file")
        require(isinstance(url, str) and not any(c.isspace() for c in url), "Malformed source URL")
        uri = urlsplit(url)
        require(
            uri.scheme == "https" and not uri.username and not uri.password
            and uri.port is None and not uri.fragment
            and uri.hostname in SOURCE_HOSTS,
            "Source URL is not permitted by the local release verifier",
        )
        seen.add((component, filename))
    require({c for c, _ in seen} == COMPONENTS, "The non-Debian source input set does not cover every required component")
    return data["files"]


def download_other_sources(source, out):
    rows = source_inputs(source / "release/browser-source-inputs.json")
    out.mkdir(parents=True, exist_ok=False)
    for row in rows:
        target = out / row["component"] / row["filename"]
        target.parent.mkdir(parents=True, exist_ok=True)
        with tempfile.NamedTemporaryFile(dir=target.parent, delete=False) as tmp:
            stage = Path(tmp.name)
        try:
            subprocess.run([
                "curl", "--proto", "=https", "--proto-redir", "=https", "-fsSL",
                "--connect-timeout", "15", "--retry", "2",
                "--max-time", "900" if row["size"] >= 128 * 1024**2 else "300",
                "--max-filesize", str(row["size"]), row["url"], "-o", str(stage),
            ], check=True)
            require(
                stage.stat().st_size == row["size"] and digest(stage) == row["sha256"],
                "Changed non-Debian source: " + row["filename"],
            )
            stage.replace(target)
        finally:
            stage.unlink(missing_ok=True)


def verify_assets(record, source, directory):
    require(record == asset_receipt(record["version"], record["sourceCommit"], directory),
            "Release assets differ from the verified build receipt")
    verify_vsix(record["version"], source, directory)


def verify_vsix(version, source, directory):
    with ZipFile(directory / f"wasm-linux-containers-browser-{version}.vsix") as vsix:
        names = vsix.namelist()
        require(len(names) == len(set(names)), "Duplicate VSIX archive entries")
        require(
            not {"extension/release/" + name for name in (
                "redistribution.json", "browser-redistribution.json", "browser-source-inputs.json",
                "CORRESPONDING-SOURCE.template.md",
            )}.intersection(names),
            "The VSIX must not embed release review controls",
        )
        if version in VSIX_PINS:
            xml = ET.fromstring(vsix.read("extension.vsixmanifest"))
            identity = xml.find("./{*}Metadata/{*}Identity")
            require(identity is not None and identity.get("Publisher") == "ymknr1582"
                    and identity.get("Id") == "wasm-linux-containers" and identity.get("Version") == version
                    and xml.find(".//{*}Property[@Id='Microsoft.VisualStudio.Code.PreRelease']") is None,
                    f"Expected the stable v{version} VSIX identity")
            for path in ("extension/readme.md", "extension/README.ja.md"):
                text = vsix.read(path).decode()
                for name in asset_names(version):
                    if name.endswith(".tar.gz"):
                        require(f"]({expected_download(version, name)})" in text,
                                "Missing corresponding-source link in " + path)
        manifest = json.loads(vsix.read("extension/package.json"), object_pairs_hook=no_duplicates)
        require(
            manifest.get("name") == "wasm-linux-containers"
            and manifest.get("publisher") == "ymknr1582"
            and manifest.get("version") == version,
            "The VSIX identity and version must match the workflow source",
        )
        if version in {"0.0.4", "0.0.5", "0.0.6", "0.0.7", "0.0.8", "0.0.9", "0.0.10"}:
            require(manifest.get("main") == "./out/extension.js" and manifest.get("browser") == "./out/browser.js"
                    and {"extension/out/extension.js", "extension/out/browser.js",
                         "extension/out/browser-web/vscode-worker.mjs",
                         "extension/out/browser-web/vscode-image.mjs"}.issubset(names),
                    f"Expected the combined v{version} desktop and web terminal")
        if version in {"0.0.5", "0.0.6", "0.0.7", "0.0.8", "0.0.9", "0.0.10"}:
            modules = {"workspace", "compose", "guest-queue", "devcontainer-runtime",
                       "devcontainer", "development", "preview-client", "vite-socket"}
            require(all(f"extension/out/browser-web/{module}.mjs" in names for module in modules),
                    "Missing web development module")
        if version in {"0.0.6", "0.0.7", "0.0.8", "0.0.9", "0.0.10"}:
            require("extension/out/windows-terminal.js" in names, "Missing Windows terminal bridge")
        if version in {"0.0.7", "0.0.8", "0.0.9", "0.0.10"}:
            require("extension/out/windows-diagnostic.js" in names, "Missing Windows startup diagnostic")
        if version in {"0.0.8", "0.0.9", "0.0.10"}:
            image = "extension/out/browser-web/debian.erofs"
            require([name for name in names if name.endswith(".erofs") or vsix.getinfo(name).file_size == 77791232]
                    == [image], "Expected one bundled Debian image")
            require(vsix.getinfo(image).file_size == 77791232 and hashlib.sha256(vsix.read(image)).hexdigest()
                    == "15c80aff5089bf6cbcd82964bcecafa1bea5086aa526170bcbd4974b947cdf78",
                    "Unexpected bundled Debian image")
            require("extension/out/offline.js" in names, "Missing desktop image verifier")
        if version in {"0.0.9", "0.0.10"}:
            require(f"blob/v{version}/README.ja.md".encode() in vsix.read("extension/readme.md"),
                    "Missing versioned Japanese README link")
            prefix = "extension/out/browser-web/roslyn/"
            inventory = read_json(source / "docs/audit/roslyn-assets.json")["files"]
            require({n.removeprefix(prefix) for n in names if n.startswith(prefix)} == set(inventory),
                    "Unexpected browser Roslyn asset list")
            for name, row in inventory.items():
                require(vsix.getinfo(prefix + name).file_size == row["bytes"]
                        and hashlib.sha256(vsix.read(prefix + name)).hexdigest() == row["sha256"],
                        "Unexpected browser Roslyn asset: " + name)
        require(
            vsix.read("extension/release/CORRESPONDING-SOURCE.md")
            == (source / "release/CORRESPONDING-SOURCE.md").read_bytes(),
            "The VSIX does not contain the reviewed corresponding-source instructions",
        )


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("mode", choices=("prepare", "fetch-other", "receipt"))
    parser.add_argument("--source", required=True, type=Path)
    parser.add_argument("--revision", required=True)
    parser.add_argument("--out", type=Path)
    args = parser.parse_args()
    try:
        evidence = review_data(args.source / "release/browser-redistribution.json")
        verify_evidence(evidence, args.source, args.revision)
        version = version_for(args.source)
        if args.mode == "prepare":
            source_inputs(args.source / "release/browser-source-inputs.json")
            write_source_instructions(args.source, version)
            print(version)
        elif args.mode == "fetch-other":
            require(args.out is not None, "--out is required")
            download_other_sources(args.source, args.out)
        else:
            require(args.out is not None, "--out is required")
            record = asset_receipt(version, args.revision, args.out)
            verify_vsix(version, args.source, args.out)
            print(json.dumps(record, sort_keys=True))
    except (ValueError, OSError, KeyError, TypeError, subprocess.SubprocessError) as exc:
        parser.exit(1, f"Browser release blocked: {exc}\n")


if __name__ == "__main__":
    main()
