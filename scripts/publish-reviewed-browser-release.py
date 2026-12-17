#!/usr/bin/env python3
"""Publish only an already-verified, immutable browser release payload to GitHub Releases."""

import argparse
import importlib.util
import json
import os
import re
import subprocess
import tempfile
import time
from pathlib import Path

spec = importlib.util.spec_from_file_location(
    "browser_release_gate", Path(__file__).with_name("browser-release-gate.py")
)
gate = importlib.util.module_from_spec(spec)
spec.loader.exec_module(gate)

REPOSITORY = gate.REPOSITORY
RESUME_SOURCE = "47497456be0160ba83d2db3c1fd295c7e84569ab"
RESUME_RECEIPT = "273b10846442adc39e5d958701a965f6d65871134f08c3504499ccde5be33faf"
RESUME_RELEASE = 485689043


class Publisher:
    def command(self, args):
        return subprocess.check_output(args, text=True)

    def remote_refs(self, *refs):
        lines = self.command(["git", "ls-remote", "origin", *refs]).splitlines()
        return dict(line.split("\t", 1)[::-1] for line in lines if line)

    def assert_current_main(self, workflow_sha):
        gate.require(
            self.remote_refs("refs/heads/main").get("refs/heads/main") == workflow_sha,
            "main changed after this workflow started; rerun from the reviewed main revision",
        )

    def tag_commit(self, tag):
        ref = f"refs/tags/{tag}"
        candidates = self.remote_refs(ref, ref + "^{}")
        if not candidates:
            return None
        gate.require(ref in candidates, "Unexpected tag lookup result")
        return candidates.get(ref + "^{}", candidates[ref])

    def ensure_tag(self, tag, source_commit, workflow_sha):
        existing = self.tag_commit(tag)
        if existing is None:
            self.assert_current_main(workflow_sha)
            self.command([
                "gh", "api", "-X", "POST", f"repos/{REPOSITORY}/git/refs",
                "-f", f"ref=refs/tags/{tag}", "-f", f"sha={source_commit}",
            ])
        gate.require(self.tag_commit(tag) == source_commit, "The existing release tag does not point to the reviewed source; not moving it")

    def release(self, tag):
        result = json.loads(self.command([
            "gh", "api", "--paginate", "--slurp", f"repos/{REPOSITORY}/releases?per_page=100",
        ]))
        matches = [entry for page in result for entry in page if entry.get("tag_name") == tag]
        gate.require(len(matches) <= 1, "Unexpected multiple releases for the exact tag")
        return matches[0] if matches else None

    def verify_download(self, item, approved):
        # Only use the fixed repository API, never send a token to an asset-supplied URL.
        asset_id = item["id"]
        gate.require(type(asset_id) is int and asset_id > 0, "Invalid asset ID")
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp, "asset")
            with path.open("xb") as out:
                subprocess.run([
                    "gh", "api", "-H", "Accept: application/octet-stream",
                    f"repos/{REPOSITORY}/releases/assets/{asset_id}",
                ], stdout=out, check=True, timeout=300)
            gate.require(path.stat().st_size == approved["size"] and gate.digest(path) == approved["sha256"],
                         "Downloaded asset differs from approved payload; not replacing it")

    def missing_assets(self, release, record):
        assets = release["assets"]
        names = [entry["name"] for entry in assets]
        gate.require(len(names) == len(set(names)), "Existing release has ambiguous duplicate assets")
        gate.require(set(names) <= set(record["assets"]), "Existing release has unexpected assets")
        for item in assets:
            name = item["name"]
            approved = record["assets"][name]
            expected = gate.expected_download(record["version"], name)
            url = item.get("browser_download_url", "")
            # GitHub uses a temporary untagged path until a draft becomes public.
            draft_url = release["draft"] is True and re.fullmatch(
                rf"https://github\.com/{re.escape(REPOSITORY)}/releases/download/untagged-[0-9a-f]+/{re.escape(name)}", url,
            )
            gate.require(
                item["state"] == "uploaded" and item.get("size") == approved["size"]
                and (url == expected or draft_url)
                and item.get("digest") in (None, "", "sha256:" + approved["sha256"]),
                f"Existing asset is incomplete or differs from the approved payload: {name}; not replacing it",
            )
            if not item.get("digest"):
                self.verify_download(item, approved)
        return sorted(set(record["assets"]) - set(names))

    def snapshot(self, tag, notes, record, release_id, required, public=False):
        # Wait only on reads. Never repeat a write on a stale response.
        for attempt in range(7):
            if attempt:
                time.sleep(5)
            release = self.release(tag)
            if release is None:
                continue
            gate.require(release_id is None or release["id"] == release_id, "Release identity changed")
            release_id = release["id"]
            if (release.get("body") or "").strip() != notes or (public and release["draft"] is not False):
                continue
            if public and any(item.get("browser_download_url") != gate.expected_download(record["version"], item["name"])
                              for item in release["assets"]):
                continue
            if any(item["state"] != "uploaded" for item in release["assets"]):
                continue
            missing = self.missing_assets(release, record)
            if not required.intersection(missing):
                return release, missing
        raise ValueError("Timed out waiting for exact release notes, uploaded assets and publication state")

    def anonymous_download(self, url, size):
        with tempfile.TemporaryDirectory() as tmp:
            body = Path(tmp, "sample")
            headers = Path(tmp, "headers")
            status = self.command([
                "curl", "--proto", "=https", "--proto-redir", "=https", "-fsSL",
                "--retry", "3", "--retry-all-errors", "--connect-timeout", "10",
                "--max-time", "40", "--range", "0-0", "--max-filesize", "1",
                "-D", str(headers), "-o", str(body), "-w", "%{http_code}", url,
            ])
            gate.require(
                status == "206" and body.stat().st_size == 1 and
                re.search(rf"(?im)^Content-Range: bytes 0-0/{size}\s*$", headers.read_text(encoding="latin1")),
                "Published asset's anonymous range and declared size could not be verified: " + url,
            )

    def publish(self, record, source, payload, workflow_sha, tag, resume=False):
        self.assert_current_main(workflow_sha)
        if resume:
            gate.require(tag == "v0.0.2" and record["sourceCommit"] == RESUME_SOURCE
                         and self.tag_commit(tag) == RESUME_SOURCE, "Existing v0.0.2 tag required")
        else:
            self.ensure_tag(tag, record["sourceCommit"], workflow_sha)
        instructions = source / "release/CORRESPONDING-SOURCE.md"
        notes = instructions.read_text(encoding="utf-8").strip()
        release = None if resume else self.release(tag)
        if not resume and release is None:
            self.assert_current_main(workflow_sha)
            gate.require(self.tag_commit(tag) == record["sourceCommit"], "Release tag changed")
            self.command([
                "gh", "release", "create", tag, "--repo", REPOSITORY,
                "--draft", "--verify-tag", "--title", f"Wasm Linux Containers {tag}",
                "--notes-file", str(instructions),
            ])
        release_id = RESUME_RELEASE if resume else (release["id"] if release else None)
        required = {"wasm-linux-containers-browser-0.0.2.vsix"} if resume else set()
        release, missing = self.snapshot(tag, notes, record, release_id, required)
        release_id = release["id"]
        required.update(set(record["assets"]) - set(missing))
        gate.require(not missing or release["draft"], "Published release is incomplete; refusing to change it")
        for name in missing:
            current, remaining = self.snapshot(tag, notes, record, release_id, required)
            required.add(name)
            if name not in remaining:
                continue
            gate.require(current["draft"] is True, "Release is already public; not uploading missing assets")
            self.assert_current_main(workflow_sha)
            gate.require(self.tag_commit(tag) == record["sourceCommit"], "Release tag changed")
            self.command(["gh", "release", "upload", tag, str(payload / name), "--repo", REPOSITORY])
        required = set(record["assets"])
        release, _ = self.snapshot(tag, notes, record, release_id, required)
        self.assert_current_main(workflow_sha)
        gate.require(self.tag_commit(tag) == record["sourceCommit"], "Release tag changed")
        if release["draft"]:
            self.command(["gh", "release", "edit", tag, "--repo", REPOSITORY, "--draft=false"])
        self.snapshot(tag, notes, record, release_id, required, public=True)
        gate.require(self.tag_commit(tag) == record["sourceCommit"], "Published release tag differs from approved source")
        print(f"GitHub Release {tag} is public with all approved asset digests.")
        for name, item in sorted(record["assets"].items()):
            self.anonymous_download(gate.expected_download(record["version"], name), item["size"])
        print("All three public download URLs, including both corresponding source archives, responded with the expected size.")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--receipt", required=True, type=Path)
    parser.add_argument("--source", required=True, type=Path)
    parser.add_argument("--payload", required=True, type=Path)
    parser.add_argument("--resume-0-0-2", dest="resume", action="store_true")
    args = parser.parse_args()
    try:
        gate.require(
            os.environ.get("GITHUB_REPOSITORY") == REPOSITORY
            and os.environ.get("GITHUB_REF") == "refs/heads/main",
            "The publisher only runs for this repository's main branch",
        )
        revision = os.environ.get("GITHUB_SHA", "")
        source_revision = revision
        if args.resume:
            gate.require(os.environ.get("GITHUB_EVENT_NAME") == "workflow_dispatch"
                         and gate.digest(args.receipt) == RESUME_RECEIPT,
                         "Recovery requires the original v0.0.2 build receipt and manual dispatch")
            source_revision = RESUME_SOURCE
        evidence = gate.review_data(args.source / "release/browser-redistribution.json")
        gate.verify_evidence(evidence, args.source, source_revision)
        version = gate.version_for(args.source)
        gate.source_inputs(args.source / "release/browser-source-inputs.json")
        gate.write_source_instructions(args.source, version)
        record = gate.read_json(args.receipt)
        gate.require(
            isinstance(record, dict) and record.get("sourceCommit") == source_revision
            and record.get("version") == version,
            "The build receipt does not match this run's commit and version",
        )
        gate.verify_assets(record, args.source, args.payload)
        Publisher().publish(record, args.source, args.payload, revision, f"v{version}", resume=args.resume)
    except (ValueError, OSError, KeyError, TypeError, subprocess.SubprocessError) as exc:
        parser.exit(1, f"GitHub Release halted or verification incomplete: {exc}\n")


if __name__ == "__main__":
    main()
