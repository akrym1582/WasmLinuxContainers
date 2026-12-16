#!/usr/bin/env python3
"""Publish only an already-verified, immutable browser release payload to GitHub Releases."""

import argparse
import importlib.util
import json
import os
import re
import subprocess
import tempfile
from pathlib import Path

spec = importlib.util.spec_from_file_location(
    "browser_release_gate", Path(__file__).with_name("browser-release-gate.py")
)
gate = importlib.util.module_from_spec(spec)
spec.loader.exec_module(gate)

REPOSITORY = gate.REPOSITORY
ENVIRONMENT = "browser-release"


class Publisher:
    def command(self, args):
        return subprocess.check_output(args, text=True)

    def check_environment(self):
        data = json.loads(self.command(["gh", "api", f"repos/{REPOSITORY}/environments/{ENVIRONMENT}"]))
        gate.require(data.get("name") == ENVIRONMENT, "A preconfigured browser-release environment is required")
        gate.require(
            any(
                rule.get("type") == "required_reviewers"
                and isinstance(rule.get("reviewers"), list) and rule["reviewers"]
                for rule in data.get("protection_rules", [])
            ),
            "The browser-release environment must have a nonempty required-reviewers rule",
        )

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

    def missing_assets(self, release, record):
        assets = release["assets"]
        names = [entry["name"] for entry in assets]
        gate.require(len(names) == len(set(names)), "Existing release has ambiguous duplicate assets")
        gate.require(set(names) <= set(record["assets"]), "Existing release has unexpected assets")
        for item in assets:
            name = item["name"]
            approved = record["assets"][name]
            gate.require(
                item["state"] == "uploaded"
                and item.get("digest") == "sha256:" + approved["sha256"]
                and item["size"] == approved["size"]
                and item["browser_download_url"] == gate.expected_download(record["version"], name),
                f"Existing asset is incomplete or differs from the approved payload: {name}; not replacing it",
            )
        return sorted(set(record["assets"]) - set(names))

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

    def publish(self, record, source, payload, workflow_sha, tag):
        self.check_environment()
        self.assert_current_main(workflow_sha)
        self.ensure_tag(tag, record["sourceCommit"], workflow_sha)
        instructions = source / "release/CORRESPONDING-SOURCE.md"
        notes = instructions.read_text(encoding="utf-8").strip()
        release = self.release(tag)
        if release is None:
            self.assert_current_main(workflow_sha)
            gate.require(self.tag_commit(tag) == record["sourceCommit"], "Release tag changed")
            self.command([
                "gh", "release", "create", tag, "--repo", REPOSITORY,
                "--draft", "--verify-tag", "--title", f"Wasm Linux Containers {tag}",
                "--notes-file", str(instructions),
            ])
            release = self.release(tag)
        gate.require(release is not None and (release["body"] or "").strip() == notes, "Draft/release notes differ from the reviewed source instructions")
        missing = self.missing_assets(release, record)
        gate.require(not missing or release["draft"], "Published release is incomplete; refusing to change it")
        for name in missing:
            self.assert_current_main(workflow_sha)
            gate.require(self.tag_commit(tag) == record["sourceCommit"], "Release tag changed")
            current = self.release(tag)
            gate.require(
                current is not None and (current["body"] or "").strip() == notes,
                "Release notes changed during transfer",
            )
            if name not in self.missing_assets(current, record):
                continue
            gate.require(current["draft"] is True, "Release is already public; not uploading missing assets")
            self.command(["gh", "release", "upload", tag, str(payload / name), "--repo", REPOSITORY])
        release = self.release(tag)
        gate.require(
            release is not None and (release["body"] or "").strip() == notes
            and not self.missing_assets(release, record),
            "Draft is missing exact approved assets or source instructions",
        )
        self.check_environment()
        self.assert_current_main(workflow_sha)
        gate.require(self.tag_commit(tag) == record["sourceCommit"], "Release tag changed")
        if release["draft"]:
            self.command(["gh", "release", "edit", tag, "--repo", REPOSITORY, "--draft=false"])
        release = self.release(tag)
        gate.require(
            release is not None and release["draft"] is False
            and (release["body"] or "").strip() == notes
            and not self.missing_assets(release, record),
            "Published release is not yet verified",
        )
        gate.require(self.tag_commit(tag) == record["sourceCommit"], "Published release tag differs from approved source")
        print(f"GitHub Release {tag} is public with all approved asset digests.")
        for name, item in sorted(record["assets"].items()):
            self.anonymous_download(gate.expected_download(record["version"], name), item["size"])
        print("All three public download URLs, including both corresponding source archives, responded with the expected size.")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("mode", choices=("check-environment", "publish"))
    parser.add_argument("--record", type=Path)
    parser.add_argument("--source", type=Path)
    parser.add_argument("--payload", type=Path)
    parser.add_argument("--tag")
    args = parser.parse_args()
    try:
        gate.require(
            os.environ.get("GITHUB_REPOSITORY") == REPOSITORY
            and os.environ.get("GITHUB_REF") == "refs/heads/main",
            "The publisher only runs for this repository's main branch",
        )
        service = Publisher()
        if args.mode == "check-environment":
            service.check_environment()
            return
        revision = os.environ.get("GITHUB_SHA", "")
        gate.require(re.fullmatch(r"[0-9a-f]{40}", revision), "Missing immutable workflow commit")
        gate.require(args.record is not None and args.source is not None and args.payload is not None, "Approved payload details are required")
        record = gate.record_data(args.record)
        gate.require(args.tag == f"v{record['version']}", "Explicit tag does not match the reviewed browser release")
        gate.verify_evidence(record, args.source)
        gate.source_inputs(args.source / "release/browser-source-inputs.json")
        gate.verify_assets(record, args.source, args.payload)
        service.publish(record, args.source, args.payload, revision, args.tag)
    except (ValueError, OSError, KeyError, TypeError, subprocess.SubprocessError) as exc:
        parser.exit(1, f"GitHub Release halted or verification incomplete: {exc}\n")


if __name__ == "__main__":
    main()
