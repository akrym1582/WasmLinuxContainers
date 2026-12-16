#!/usr/bin/env python3
"""Validate a reviewed combined-browser release; never publish or write repository state."""

import argparse
import hashlib
import json
import re
import subprocess
import tempfile
from pathlib import Path
from urllib.parse import urlsplit
from zipfile import ZipFile

REPOSITORY = "akrym1582/WasmLinuxContainers"
EVIDENCE = {
    "LICENSE", "THIRD-PARTY-NOTICES.md", "release/CORRESPONDING-SOURCE.md",
    "release/browser-source-inputs.json", "docs/audit/debian-sources.json",
    "package-lock.json", "web/package-lock.json", "web/react-starter/package-lock.json",
    "web/probes/browser-docker/debs.lock", "web/git-debs.lock",
}
COMPONENTS = {
    "unkernel", "linux", "alpine-busybox", "virgl", "emscripten-llvm",
    "naga-crates", "wland", "xwayland-satellite", "guest-node-npm",
    "browser-npm", "react-starter-npm", "guest-graphics",
}
SOURCE_HOSTS = {
    "github.com", "codeload.github.com", "raw.githubusercontent.com", "cdn.kernel.org",
    "busybox.net", "gitlab.alpinelinux.org", "gitlab.freedesktop.org",
    "chromium.googlesource.com", "storage.googleapis.com", "static.crates.io",
    "kojipkgs.fedoraproject.org", "nodejs.org", "registry.npmjs.org",
}


# The Redox origin is only needed for the two audited Seahash archives.
SEAHASH_SOURCE_URLS = {
    "redox-os-seahash-94b632aeac099031c373599313d5b5f0acbbaec0.tar.gz": (
        "https://gitlab.redox-os.org/redox-os/seahash/-/archive/"
        "94b632aeac099031c373599313d5b5f0acbbaec0/seahash-94b632aeac099031c373599313d5b5f0acbbaec0.tar.gz"
    ),
    "seahash-license-source.tar.gz": (
        "https://gitlab.redox-os.org/api/v4/projects/redox-os%2Fseahash/"
        "repository/archive.tar.gz?sha=3088c5c912b70b586d27bf553fbe964e025a2c89"
    ),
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


def record_data(path):
    require(path.is_file(), f"Missing reviewed browser redistribution record: {path}")
    data = read_json(path)
    require(
        isinstance(data, dict) and set(data) == {
            "format", "sourceCommit", "version", "evidence", "assets",
        } and data["format"] == "wlc-browser-redistribution-v1",
        "Only a reviewed combined-browser release record is accepted",
    )
    commit, version = data["sourceCommit"], data["version"]
    require(isinstance(commit, str) and re.fullmatch(r"[0-9a-f]{40}", commit), "Invalid source commit")
    require(
        isinstance(version, str) and re.fullmatch(r"(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)", version),
        "Invalid release version",
    )
    evidence = data["evidence"]
    require(
        isinstance(evidence, dict) and set(evidence) == EVIDENCE and all(map(valid_digest, evidence.values())),
        "Incomplete or invalid browser release evidence record",
    )
    assets = data["assets"]
    require(isinstance(assets, dict) and set(assets) == asset_names(version), "Incorrect browser release asset names")
    for item in assets.values():
        require(
            isinstance(item, dict) and set(item) == {"size", "sha256"}
            and file_spec(item["size"], item["sha256"]),
            "Invalid exact browser release asset size or SHA-256",
        )
    return data


def expected_download(version, name):
    return f"https://github.com/{REPOSITORY}/releases/download/v{version}/{name}"


def verify_source_instructions(record, source):
    relative = "release/CORRESPONDING-SOURCE.md"
    instructions = (source / relative).read_text(encoding="utf-8")
    version = record["version"]
    for name in asset_names(version):
        if name.endswith(".tar.gz"):
            url = expected_download(version, name)
            require(
                f"]({url})" in instructions,
                f"{relative} must link to the exact public source asset: {url}",
            )


def verify_evidence(record, source):
    revision = subprocess.check_output(
        ["git", "-C", str(source), "rev-parse", "HEAD"], text=True,
    ).strip()
    require(revision == record["sourceCommit"], "Candidate is not the reviewed source commit")
    for path, sha in record["evidence"].items():
        evidence = source / path
        require(
            evidence.is_file() and not evidence.is_symlink()
            and evidence.resolve().is_relative_to(source.resolve())
            and evidence.stat().st_size > 0 and digest(evidence) == sha,
            "Missing or changed reviewed browser evidence: " + path,
        )
    manifest = read_json(source / "package.json")
    require(manifest.get("version") == record["version"], "Candidate package version does not match approval")
    verify_source_instructions(record, source)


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
            and (uri.hostname in SOURCE_HOSTS or (
                component == "react-starter-npm" and SEAHASH_SOURCE_URLS.get(filename) == url
            )),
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
                "--connect-timeout", "15", "--retry", "2", "--max-time", "300",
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
    require(directory.is_dir(), "The release payload directory is missing")
    require({item.name for item in directory.iterdir()} == set(record["assets"]), "Release payload has missing or unexpected assets")
    for name, row in record["assets"].items():
        path = directory / name
        require(
            not path.is_symlink() and path.is_file()
            and path.stat().st_size == row["size"] and digest(path) == row["sha256"],
            "Missing or changed exact release asset: " + name,
        )
    with ZipFile(directory / f"wasm-linux-containers-browser-{record['version']}.vsix") as vsix:
        names = vsix.namelist()
        require(len(names) == len(set(names)), "Duplicate VSIX archive entries")
        require(
            not {"extension/release/" + name for name in (
                "redistribution.json", "browser-redistribution.json", "browser-source-inputs.json",
            )}.intersection(names),
            "The VSIX must not embed release review controls",
        )
        manifest = json.loads(vsix.read("extension/package.json"), object_pairs_hook=no_duplicates)
        require(
            manifest.get("name") == "wasm-linux-containers"
            and manifest.get("publisher") == "ymknr1582"
            and manifest.get("version") == record["version"],
            "The VSIX identity and version must match the browser release record",
        )
        require(
            vsix.read("extension/release/CORRESPONDING-SOURCE.md")
            == (source / "release/CORRESPONDING-SOURCE.md").read_bytes(),
            "The VSIX does not contain the reviewed corresponding-source instructions",
        )


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("mode", choices=("select", "evidence", "fetch-other", "payload"))
    parser.add_argument("--record", required=True, type=Path)
    parser.add_argument("--source", type=Path)
    parser.add_argument("--out", type=Path)
    args = parser.parse_args()
    try:
        record = record_data(args.record)
        if args.mode == "select":
            print("source=" + record["sourceCommit"])
            print("version=" + record["version"])
            return
        require(args.source is not None, "--source is required")
        verify_evidence(record, args.source)
        source_inputs(args.source / "release/browser-source-inputs.json")
        if args.mode == "evidence":
            print("Reviewed browser record matches the candidate evidence")
        elif args.mode == "fetch-other":
            require(args.out is not None, "--out is required")
            download_other_sources(args.source, args.out)
        else:
            require(args.out is not None, "--out is required")
            verify_assets(record, args.source, args.out)
            print("Exact combined browser VSIX and both source archives verified")
    except (ValueError, OSError, KeyError, TypeError, subprocess.SubprocessError) as exc:
        parser.exit(1, f"Browser release blocked: {exc}\n")


if __name__ == "__main__":
    main()
