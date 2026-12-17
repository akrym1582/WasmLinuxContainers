#!/usr/bin/env python3
"""Recreate the Debian-only source inventory from pinned artifacts, or verify saved sources."""

import argparse
import csv
import hashlib
import json
import lzma
import re
import subprocess
import sys
import tempfile
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path, PurePosixPath
from urllib.parse import quote

SNAPSHOT = "20261116T000000Z"
EROFS_SHA256 = "15c80aff5089bf6cbcd82964bcecafa1bea5086aa526170bcbd4974b947cdf78"
RELEASES = {
    "trixie": (
        "debian",
        "0584fba32e13e0ab8285fb16c27adea1ec03a73669c18702821094fd6ca86675",
    ),
    "trixie-updates": (
        "debian",
        "5abd14276db149bdebbf10107692f7dbd400e50847d746c71802488042c71412",
    ),
    "trixie-security": (
        "debian-security",
        "787ce8d47494fb7cc048bfb42bf46fa8672f3fb9dede9b02e4120a128bfcb732",
    ),
}
DEBIAN_LOCK = Path(__file__).resolve().parent.parent / "web/probes/browser-docker/debs.lock"
GIT_LOCK = DEBIAN_LOCK.parents[2] / "git-debs.lock"


def digest(path):
    with path.open("rb") as contents:
        return hashlib.file_digest(contents, "sha256").hexdigest()


def fetch(url, target, sha, size=None):
    if target.is_file() and digest(target) == sha and (size is None or target.stat().st_size == size):
        return
    target.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.NamedTemporaryFile(dir=target.parent, prefix=".source-", delete=False) as f:
        partial = Path(f.name)
    try:
        args = ["curl", "--proto", "=https", "--proto-redir", "=https", "-fsSL",
                "--connect-timeout", "15", "--retry", "2", "--max-time", "180"]
        if size is not None:
            args += ["--max-filesize", str(size)]
        subprocess.run(args + [url, "-o", str(partial)], check=True)
        if (size is not None and partial.stat().st_size != size) or digest(partial) != sha:
            raise RuntimeError("Downloaded source does not match the pin: " + url)
        partial.replace(target)
    finally:
        partial.unlink(missing_ok=True)


def index(cache, suite):
    archive, release_sha = RELEASES[suite]
    base = f"https://snapshot.debian.org/archive/{archive}/{SNAPSHOT}/dists/{suite}"
    data = cache / suite
    release = data / "InRelease"
    fetch(base + "/InRelease", release, release_sha)
    sha_section = release.read_text(encoding="utf-8").split("\nSHA256:\n", 1)[1]
    for line in sha_section.splitlines():
        if not line.startswith(" "):
            break
        sha, size, path = line.split()
        if path == "main/source/Sources.xz":
            sources = data / "Sources.xz"
            fetch(base + "/" + path, sources, sha, int(size))
            return sources
    raise RuntimeError("Pinned release has no source index for " + suite)


def stanzas(path):
    fields = {}
    key = None
    with lzma.open(path, "rt", encoding="utf-8") as contents:
        for line0 in contents:
            line = line0.rstrip("\n")
            if not line:
                if fields:
                    yield fields
                fields = {}
                key = None
            elif line[0] in " \t" and key:
                fields[key] += "\n" + line.strip()
            else:
                key, value = line.split(":", 1)
                fields[key] = value.strip()
        if fields:
            yield fields


def read_guest(erofs, dump):
    if digest(erofs) != EROFS_SHA256:
        raise RuntimeError("The Debian guest image does not match the exact audit pin")
    with tempfile.TemporaryDirectory() as tmp:
        status = Path(tmp, "status")
        with status.open("wb") as output:
            subprocess.run(
                [dump, "--cat", "--path=/var/lib/dpkg/status", str(erofs)],
                stdout=output, check=True,
            )
        result = subprocess.check_output(
            ["dpkg-query", "--admindir=" + tmp, "-W", "-f=${source:Package}\t${source:Version}\t${db:Status-Abbrev}\n"],
            text=True,
        )
    rows = [line.split("\t") for line in result.splitlines()]
    return {tuple(row[:2]) for row in rows if row[2].startswith("ii")}


def read_docker(notices):
    expected = {tuple(line.split()) for line in DEBIAN_LOCK.read_text().splitlines() if line}
    with notices.open(encoding="utf-8") as contents:
        rows = list(csv.DictReader(contents, delimiter="\t"))
    if len(rows) != len(expected) or {(r["deb_sha256"], r["deb_path"]) for r in rows} != expected:
        raise RuntimeError("Docker notices don't match the exact Debian ARM64 pins")
    return {(row["source"], row["source_version"]) for row in rows}


def read_git(notices):
    expected = {tuple(line.split("\t")) for line in GIT_LOCK.read_text().splitlines()}
    with notices.open(encoding="utf-8") as contents:
        rows = list(csv.DictReader(contents, delimiter="\t"))
    fields = ("package", "version", "architecture", "deb_sha256", "deb_path")
    if len(rows) != len(expected) or {tuple(row[f] for f in fields) for row in rows} != expected:
        raise RuntimeError("Git notices don't match the exact Debian pins")
    return {(row["source"], row["source_version"]) for row in rows}


def inventory(args):
    guest = read_guest(args.erofs, args.dump)
    docker = read_docker(args.docker_notices)
    git = read_git(args.git_notices)
    if len(guest) != 106 or len(docker) != 6 or len(git) != 6:
        raise RuntimeError("Unexpected source metadata count for the guest, Docker, or Git")
    requested = guest | docker | git
    matches = {}
    for suite, (archive, _) in RELEASES.items():
        for row in stanzas(index(args.cache, suite)):
            key = (row["Package"], row["Version"])
            if key not in requested or key in matches:
                continue
            files = []
            for line in row["Checksums-Sha256"].splitlines():
                if line:
                    sha, size, name = line.split()
                    files.append({"name": name, "sha256": sha, "size": int(size)})
            if sum(f["name"].endswith(".dsc") for f in files) != 1:
                raise RuntimeError("Invalid source descriptor list for " + repr(key))
            matches[key] = {
                "package": key[0],
                "version": key[1],
                "scope": [
                    scope for scope, group in (("debian-guest", guest), ("browser-docker", docker), ("linux-git", git))
                    if key in group
                ],
                "archive": archive,
                "suite": suite,
                "directory": row["Directory"],
                "files": sorted(files, key=lambda f: f["name"]),
            }
    if missing := sorted(requested - matches.keys()):
        raise RuntimeError("Missing exact corresponding source versions: " + repr(missing))
    payload = {
        "format": "wlc-debian-source-inventory-v1",
        "snapshot": SNAPSHOT,
        "guestImageSha256": EROFS_SHA256,
        "packages": [matches[key] for key in sorted(matches)],
    }
    args.output.write_text(json.dumps(payload, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    print(f"{len(guest)} guest + {len(docker)} Docker + {len(git)} Git source versions mapped")


def verify_sources(args):
    payload = json.loads(args.inventory.read_text(encoding="utf-8"))
    if (
        payload.get("format") != "wlc-debian-source-inventory-v1"
        or payload.get("snapshot") != SNAPSHOT
        or payload.get("guestImageSha256") != EROFS_SHA256
    ):
        raise RuntimeError("Unsupported source inventory")
    packages = payload["packages"]
    by_scope = {
        scope: {
            (package["package"], package["version"])
            for package in packages if scope in package["scope"]
        }
        for scope in ("debian-guest", "browser-docker", "linux-git")
    }
    if (
        len(by_scope["debian-guest"]) != 106 or len(by_scope["browser-docker"]) != 6
        or len(by_scope["linux-git"]) != 6 or len(packages) != 116
        or len(packages) != len(set.union(*by_scope.values()))
    ):
        raise RuntimeError("Missing pinned source package entries")
    requests = {}
    for package in packages:
        directory = PurePosixPath(package["directory"])
        prefix = ("pool", "updates", "main") if package["archive"] == "debian-security" else ("pool", "main")
        if (
            RELEASES[package["suite"]][0] != package["archive"]
            or directory.is_absolute() or ".." in directory.parts
            or directory.parts[:len(prefix)] != prefix
        ):
            raise RuntimeError("Unexpected Debian source archive path")
        if sum(file["name"].endswith(".dsc") for file in package["files"]) != 1:
            raise RuntimeError("Missing source descriptor for " + package["package"])
        for file in package["files"]:
            name = file["name"]
            size, sha = file["size"], file["sha256"]
            if (
                PurePosixPath(name).name != name or name in {".", ".."}
                or not re.fullmatch(r"[a-f0-9]{64}", sha) or not (0 < size < 2**31)
            ):
                raise RuntimeError("Invalid file metadata in source inventory")
            relative = directory / name
            archive = package["archive"]
            url = f"https://snapshot.debian.org/archive/{archive}/{SNAPSHOT}/{quote(str(relative))}"
            key = (archive, relative)
            if key in requests and requests[key] != (url, sha, size):
                raise RuntimeError("Conflicting hashes for " + str(relative))
            requests[key] = (url, sha, size)
    def check(entry):
        (archive, relative), (url, sha, size) = entry
        target = args.output / archive / relative
        try:
            fetch(url, target, sha, size)
        except (subprocess.CalledProcessError, RuntimeError) as error:
            # The live pool may still carry the exact file pinned by the snapshot.
            fallback = f"https://deb.debian.org/{archive}/{quote(str(relative))}"
            print(f"{error}; retrying {fallback}", file=sys.stderr)
            fetch(fallback, target, sha, size)
        return size
    workers = min(12, max(1, args.workers))
    with ThreadPoolExecutor(max_workers=workers) as pool:
        total = sum(pool.map(check, sorted(requests.items())))
    print(f"Verified {len(requests)} source files ({total} bytes); no upload performed")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    commands = parser.add_subparsers(dest="command", required=True)
    make = commands.add_parser("inventory", help="Create source inventory from the verified guest inputs")
    make.add_argument("--erofs", type=Path, required=True)
    make.add_argument("--docker-notices", type=Path, required=True)
    make.add_argument("--git-notices", type=Path, required=True)
    make.add_argument("--dump", default="dump.erofs")
    make.add_argument("--cache", type=Path, required=True)
    make.add_argument("--output", type=Path, required=True)
    verify = commands.add_parser("fetch", help="Download and verify the corresponding source artifacts")
    verify.add_argument("--inventory", type=Path, required=True)
    verify.add_argument("--output", type=Path, required=True)
    verify.add_argument("--workers", type=int, default=8)
    args = parser.parse_args()
    (inventory if args.command == "inventory" else verify_sources)(args)


if __name__ == "__main__":
    main()
