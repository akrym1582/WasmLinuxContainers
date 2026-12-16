"""Assemble or independently verify the two local browser source audit archives."""

import argparse
import hashlib
import json
import os
import re
import subprocess
import tarfile
import tempfile
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from urllib.parse import quote, urlsplit

ROOT = Path(__file__).resolve().parent.parent
DEBIAN = ROOT / "docs/audit/debian-sources.json"
OTHER = ROOT / "docs/audit/other-source-audit.json"
NAME = re.compile(r"[A-Za-z0-9][A-Za-z0-9._+~-]*\Z")
HASH = re.compile(r"[a-f0-9]{64}\Z")
HOSTS = {
    "busybox.net", "cdn.kernel.org", "codeload.github.com", "github.com",
    "gitlab.freedesktop.org", "gitlab.redox-os.org", "kojipkgs.fedoraproject.org",
    "nodejs.org", "raw.githubusercontent.com", "registry.npmjs.org",
    "snapshot.debian.org", "static.crates.io",
}
ARCHIVES = {group: f"wlc-audit-{group}-sources.tar.gz" for group in ("debian", "other")}


def require(ok, message):
    if not ok:
        raise ValueError(message)


def read_json(path):
    def unique(pairs):
        values = dict(pairs)
        require(len(pairs) == len(values), "Duplicate key in " + str(path))
        return values
    return json.loads(path.read_bytes(), object_pairs_hook=unique)


def match(path, pattern):
    return isinstance(path, str) and pattern.fullmatch(path)


def clean_path(path):
    return isinstance(path, str) and all(match(part, NAME) for part in path.split("/"))


def add(expected, path, size, sha, url):
    require(clean_path(path), f"Unsafe source path: {path}")
    require(path not in expected, f"Duplicate source path: {path}")
    require(type(size) is int and 0 < size < 2**31 and match(sha, HASH), f"Invalid original metadata: {path}")
    require(isinstance(url, str) and not any(c.isspace() for c in url), f"Invalid source URL: {path}")
    target = urlsplit(url)
    require(
        target.scheme == "https" and target.hostname in HOSTS
        and not target.username and not target.password and target.port is None and not target.fragment,
        f"Unexpected audit source host: {path}",
    )
    expected[path] = (size, sha, url)


def load_expected(debian_inventory, other_inventory):
    debian, other = {}, {}
    data = read_json(debian_inventory)
    require(data["format"] == "wlc-debian-source-inventory-v1", "Invalid Debian inventory")
    snapshot = data["snapshot"]
    require(re.fullmatch(r"[0-9]{8}T[0-9]{6}Z", snapshot), "Invalid Debian snapshot")
    require(match(data["guestImageSha256"], HASH), "Invalid pinned Debian guest digest")
    package_ids = set()
    for package in data["packages"]:
        archive, directory = package["archive"], package["directory"]
        prefix = {"debian": "pool/main/", "debian-security": "pool/updates/main/"}.get(archive)
        scopes = package["scope"]
        require(
            prefix and clean_path(directory) and directory.startswith(prefix)
            and scopes and set(scopes) <= {"debian-guest", "browser-docker", "linux-git"},
            "Invalid Debian archive layout or scope",
        )
        key = (package["package"], package["version"])
        require(key not in package_ids, f"Duplicate Debian source identity: {key}")
        package_ids.add(key)
        require(sum(item["name"].endswith(".dsc") for item in package["files"]) == 1, f"Expected one .dsc for {key}")
        for item in package["files"]:
            require(match(item["name"], NAME), "Invalid Debian source filename")
            path = f"{archive}/{directory}/{item['name']}"
            add(debian, path, item["size"], item["sha256"],
                f"https://snapshot.debian.org/archive/{archive}/{snapshot}/{quote(directory + '/' + item['name'])}")
    data = read_json(other_inventory)
    require(data["format"] == "wlc-other-source-audit-v1", "Invalid other source inventory")
    for item in data["files"]:
        require(match(item["component"], NAME) and match(item["filename"], NAME), "Invalid source component or filename")
        add(other, f"{item['component']}/{item['filename']}", item["size"], item["sha256"], item["url"])
    require(debian and other, "Both inventories must contain original files")
    return {"debian": debian, "other": other}


def local_files(directory):
    require(directory.is_dir() and not directory.is_symlink(), f"Not an ordinary directory: {directory}")
    names = set()
    for path in directory.rglob("*"):
        require(not path.is_symlink(), f"Unexpected staging symlink: {path}")
        if path.is_dir():
            continue
        require(path.is_file(), f"Unexpected special file: {path}")
        names.add(path.relative_to(directory).as_posix())
    return names


def verify_bytes(stream, member, sha):
    require(hashlib.file_digest(stream, "sha256").hexdigest() == sha, f"Audit hash mismatch: {member}")


def verify_tree(directory, expected):
    require(local_files(directory) == set(expected), f"Missing or extra original files under {directory}")
    for name, (size, sha, _) in sorted(expected.items()):
        path = directory / name
        require(path.stat().st_size == size, f"Audit original size mismatch: {name}")
        with path.open("rb") as source:
            verify_bytes(source, name, sha)


def verify_archive(path, expected):
    seen, seen_dirs = set(), set()
    directories = {"."} | {str(part) for name in expected for part in Path(name).parents}
    with tarfile.open(path, mode="r|gz") as archive:
        for member in archive:
            name = member.name.removeprefix("./")
            require(member.uid == member.gid == member.mtime == 0, f"Non-normalized audit metadata: {name}")
            if member.isdir():
                require(name in directories and name not in seen_dirs and member.mode == 0o755,
                        f"Unexpected audit directory: {name}")
                seen_dirs.add(name)
                continue
            require(member.isfile() and name in expected and name not in seen and member.mode == 0o644,
                    f"Unexpected or duplicate audit member: {name}")
            size, sha, _ = expected[name]
            require(member.size == size, f"Audit member size mismatch: {name}")
            verify_bytes(archive.extractfile(member), name, sha)
            seen.add(name)
    require(seen == set(expected) and seen_dirs == directories, f"Archive has missing sources: {path}")
    with path.open("rb") as stream:
        return hashlib.file_digest(stream, "sha256").hexdigest()


def fetch(directory, expected):
    verify_path = directory.resolve()
    directory.mkdir(parents=True, exist_ok=True)
    local_files(directory)  # Do not use a source cache containing links.
    def one(entry):
        name, (size, sha, url) = entry
        target = directory / name
        require(target.resolve().is_relative_to(verify_path), f"Unsafe input target: {target}")
        if not target.exists():
            target.parent.mkdir(parents=True, exist_ok=True)
            with tempfile.NamedTemporaryFile(dir=target.parent) as stage:
                subprocess.run(
                    ["curl", "--proto", "=https", "--proto-redir", "=https", "-fsSL", "--retry", "2",
                     "--connect-timeout", "20", "--max-time", "900" if size >= 128 * 1024**2 else "300",
                     "--max-filesize", str(size), "-o", stage.name, url],
                    check=True,
                )
                require(Path(stage.name).stat().st_size == size, f"Downloaded source size mismatch: {name}")
                verify_bytes(stage, name, sha)
                os.link(stage.name, target)

    with ThreadPoolExecutor(max_workers=8) as pool:
        list(pool.map(one, sorted(expected.items())))
    verify_tree(directory, expected)


def pack(directory, output, expected):
    require(not output.resolve().is_relative_to(directory.resolve()), "Archive output cannot be inside its source tree")
    verify_tree(directory, expected)
    # Whitelist only expected member and parent paths; directory timestamps,
    # permission bits, traversal order and compression headers cannot leak.
    tar_args = ["tar", "--format=gnu", "--sort=name", "--mtime=@0", "--owner=0", "--group=0", "--numeric-owner",
                "--mode=a-x,u=rw,go=r,a+X", "-cf", "-", "-C", str(directory), "."]
    env = {"PATH": os.defpath, "LC_ALL": "C", "TZ": "UTC"}
    with tempfile.TemporaryDirectory(dir=output.parent) as temp:
        staged = Path(temp) / output.name
        with staged.open("xb") as archive:
            with subprocess.Popen(tar_args, stdout=subprocess.PIPE, env=env) as tar:
                subprocess.run(["gzip", "-n", "-6"], stdin=tar.stdout, stdout=archive, check=True, env=env)
                require(tar.wait() == 0, f"Could not create TAR from {directory}")
        verify_archive(staged, expected)
        os.link(staged, output)  # Never overwrite another result.


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("command", choices=["fetch", "pack", "verify"])
    parser.add_argument("--inputs", type=Path)
    parser.add_argument("--archives", type=Path)
    parser.add_argument("--debian-inventory", type=Path, default=DEBIAN)
    parser.add_argument("--other-inventory", type=Path, default=OTHER)
    args = parser.parse_args()
    if args.command != "verify" and args.inputs is None:
        parser.error("--inputs is required for fetch or pack")
    if args.command != "fetch" and args.archives is None:
        parser.error("--archives is required for pack or verify")

    expected = load_expected(args.debian_inventory, args.other_inventory)
    if args.command == "pack":
        args.archives.mkdir(parents=True, exist_ok=True)
    for group, files in expected.items():
        if args.command == "fetch":
            fetch(args.inputs / group, files)
            print(f"{group}: {len(files)} source originals verified (audit only)")
            continue
        archive = args.archives / ARCHIVES[group]
        if args.command == "pack":
            pack(args.inputs / group, archive, files)
        sha = verify_archive(archive, files)
        print(f"{group}: {len(files)} source originals, {archive.stat().st_size} bytes, SHA-256 {sha} (audit only)")


if __name__ == "__main__":
    main()
