"""Exercise release sequencing against isolated fake APIs. No remote operations."""

import contextlib
import hashlib
import importlib.util
import io
import json
import tempfile
import unittest
from pathlib import Path
from unittest import mock

location = Path(__file__).with_name("publish-reviewed-browser-release.py")
spec = importlib.util.spec_from_file_location("publish_reviewed_release", location)
module = importlib.util.module_from_spec(spec)
spec.loader.exec_module(module)


class FakePublisher(module.Publisher):
    def __init__(self, record):
        self.record = record
        self.current_main = "a" * 40
        self.current_tag = None
        self.entry = None
        self.writes = []
        self.probed = []
        self.check_range_headers = True
        self.move_main_on_tag_lookup = False
        self.publish_after_first_upload = False

    def command(self, args):
        if args[:2] == ["git", "ls-remote"]:
            refs = args[3:]
            if refs == ["refs/heads/main"]:
                return self.current_main + "\trefs/heads/main\n"
            if self.move_main_on_tag_lookup:
                self.current_main = "d" * 40
            if self.current_tag:
                return self.current_tag + "\trefs/tags/v0.0.2\n"
            return ""
        if args[:2] == ["curl", "--proto"]:
            self.probed.append(args[-1])
            asset = self.record["assets"][args[-1].split("/")[-1]]
            Path(args[args.index("-D") + 1]).write_text(
                f"HTTP/2 206\nContent-Range: bytes 0-0/{asset['size']}\n"
                if self.check_range_headers else "HTTP/2 206\n", encoding="ascii",
            )
            Path(args[args.index("-o") + 1]).write_bytes(b"x")
            return "206"
        if args[:2] == ["gh", "api"]:
            if args[2] == "-X":
                self.writes.append("create-tag")
                self.current_tag = self.record["sourceCommit"]
                return "{}"
            if args[2] == "--paginate":
                return json.dumps([[self.entry] if self.entry else []])
        if args[:3] == ["gh", "release", "create"]:
            self.writes.append("create-draft")
            notes = Path(args[args.index("--notes-file") + 1]).read_text()
            self.entry = {"id": 1, "tag_name": "v0.0.2", "draft": True, "body": notes, "assets": []}
            return ""
        if args[:3] == ["gh", "release", "upload"]:
            name = Path(args[4]).name
            self.writes.append("upload:" + name)
            row = self.record["assets"][name]
            self.entry["assets"].append({
                "name": name, "state": "uploaded", "digest": "sha256:" + row["sha256"],
                "size": row["size"], "browser_download_url": module.gate.expected_download("0.0.2", name),
            })
            if self.publish_after_first_upload:
                self.entry["draft"] = False
            return ""
        if args[:3] == ["gh", "release", "edit"]:
            for asset in self.entry["assets"]:
                asset["browser_download_url"] = module.gate.expected_download("0.0.2", asset["name"])
            self.writes.append("publish-draft")
            self.entry["draft"] = False
            return ""
        raise AssertionError(args)


class TestReviewedPublisher(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.source = Path(temp.name)
        self.payload = self.source / "payload"
        source_instructions = self.source / "release/CORRESPONDING-SOURCE.md"
        source_instructions.parent.mkdir()
        source_instructions.write_text("Reviewed corresponding-source instructions.")
        assets = {
            n: {"sha256": "b" * 64, "size": 15}
            for n in module.gate.asset_names("0.0.2")
        }
        self.record = {"sourceCommit": "c" * 40, "version": "0.0.2", "assets": assets}
        self.service = FakePublisher(self.record)

    def publish(self):
        with contextlib.redirect_stdout(io.StringIO()):
            self.service.publish(self.record, self.source, self.payload, "a" * 40, "v0.0.2")

    def recovery_draft(self):
        self.service.current_tag = self.record["sourceCommit"] = module.RESUME_SOURCE
        name = "wasm-linux-containers-browser-0.0.2.vsix"
        asset = {"name": name, "state": "uploaded", "id": 123, "digest": "sha256:" + "b" * 64,
                 "size": 15, "browser_download_url": module.gate.expected_download("0.0.2", name)
                 .replace("/v0.0.2/", "/untagged-2aac8668ffea96b704d6/")}
        self.service.entry = {
            "id": module.RESUME_RELEASE, "tag_name": "v0.0.2", "draft": True,
            "body": "Reviewed corresponding-source instructions.", "assets": [asset],
        }
        return asset

    def resume(self):
        with contextlib.redirect_stdout(io.StringIO()):
            self.service.publish(self.record, self.source, self.payload, "a" * 40, "v0.0.2", resume=True)

    @mock.patch.object(module.time, "sleep")
    def test_resume_waits_for_notes_and_upload_then_adds_only_sources(self, sleep):
        self.recovery_draft()
        entry = self.service.entry
        with mock.patch.object(self.service, "release", side_effect=[
            None, dict(entry, body=None), entry, entry, dict(entry, assets=entry["assets"][:1]),
            entry, entry, entry,
        ]):
            self.resume()
        self.assertEqual(sleep.call_count, 3)
        self.assertEqual(self.service.writes, [
            "upload:wasm-linux-containers-debian-sources-0.0.2.tar.gz",
            "upload:wasm-linux-containers-other-sources-0.0.2.tar.gz", "publish-draft",
        ])
        self.assertEqual(len(self.service.probed), 3)

    @mock.patch.object(module.time, "sleep")
    def test_recovery_timeout_never_writes(self, sleep):
        for fault in ("notes", "partial", "missing", "absent"):
            with self.subTest(fault=fault):
                asset = self.recovery_draft()
                if fault == "notes":
                    self.service.entry["body"] = "Other notes"
                elif fault == "partial":
                    asset["state"] = "starter"
                elif fault == "missing":
                    self.service.entry["assets"] = []
                else:
                    self.service.entry = None
                with self.assertRaisesRegex(ValueError, "Timed out"):
                    self.resume()
                self.assertEqual(self.service.writes, [])

    def test_recovery_refuses_moved_or_missing_tag_and_replaced_release(self):
        for tag in (None, "d" * 40, module.RESUME_SOURCE):
            self.recovery_draft()
            self.service.current_tag = tag
            self.service.entry["id"] += 1
            with self.assertRaisesRegex(ValueError, "tag required|identity changed"):
                self.resume()
            self.assertEqual(self.service.writes, [])

    def test_draft_exceptions_never_cover_public_urls_or_wrong_bytes(self):
        for change in ({"size": 14}, {"digest": "sha256:" + "a" * 64},
                       {"browser_download_url": "https://example.com/file"}, {}):
            self.recovery_draft().update(change)
            self.service.entry["draft"] = bool(change)
            with self.assertRaisesRegex(ValueError, "not replacing"):
                self.resume()
            self.assertEqual(self.service.writes, [])

    def test_no_digest_requires_full_matching_authenticated_download(self):
        asset = self.recovery_draft()
        asset["digest"] = None
        self.record["assets"][asset["name"]]["sha256"] = hashlib.sha256(b"x" * 15).hexdigest()
        for data in (b"x" * 14, b"y" * 15, b"x" * 15):
            def download(args, stdout, **kwargs):
                self.assertEqual(args[-1], f"repos/{module.REPOSITORY}/releases/assets/123")
                self.assertIn("Accept: application/octet-stream", args)
                stdout.write(data)
            with mock.patch.object(module.subprocess, "run", side_effect=download):
                if data == b"x" * 15:
                    self.resume()
                    self.assertEqual(len(self.service.probed), 3)
                else:
                    with self.assertRaisesRegex(ValueError, "Downloaded asset differs"):
                        self.resume()
                    self.assertEqual(self.service.writes, [])

    def test_recovery_rejects_another_receipt_before_remote_access(self):
        receipt = self.source / "receipt.json"
        receipt.write_text(json.dumps(self.record))
        with mock.patch.dict(module.os.environ, GITHUB_REPOSITORY=module.REPOSITORY,
                             GITHUB_REF="refs/heads/main", GITHUB_EVENT_NAME="workflow_dispatch"), \
             mock.patch("sys.argv", ["publish", "--resume-0-0-2", "--receipt", str(receipt),
                                     "--source", str(self.source), "--payload", str(self.payload)]), \
             mock.patch.object(module.Publisher, "command") as command, \
             contextlib.redirect_stderr(io.StringIO()) as error, self.assertRaises(SystemExit):
            module.main()
        self.assertIn("original v0.0.2 build receipt", error.getvalue())
        command.assert_not_called()

    def test_moved_main_stops_before_writes(self):
        self.service.current_main = "b" * 40
        with self.assertRaisesRegex(ValueError, "main changed"):
            self.publish()
        self.assertEqual(self.service.writes, [])

    def test_main_change_during_tag_lookup_stops_before_create(self):
        self.service.move_main_on_tag_lookup = True
        with self.assertRaisesRegex(ValueError, "main changed"):
            self.publish()
        self.assertEqual(self.service.writes, [])

    def test_externally_published_partial_draft_is_not_modified(self):
        self.service.publish_after_first_upload = True
        with self.assertRaisesRegex(ValueError, "already public"):
            self.publish()
        self.assertEqual(sum(item.startswith("upload:") for item in self.service.writes), 1)
        self.assertNotIn("publish-draft", self.service.writes)

    def test_existing_different_tag_never_moves(self):
        self.service.current_tag = "d" * 40
        with self.assertRaisesRegex(ValueError, "not moving"):
            self.publish()
        self.assertEqual(self.service.writes, [])

    def test_exact_draft_completes_all_three_assets_then_anonymous_gets(self):
        self.publish()
        self.assertEqual(self.service.writes[:2], ["create-tag", "create-draft"])
        self.assertEqual(self.service.writes[-1], "publish-draft")
        self.assertEqual(len(self.service.writes), 6)
        self.assertEqual(len(self.service.probed), 3)
        self.assertEqual(sum(url.endswith(".tar.gz") for url in self.service.probed), 2)
        self.service.writes.clear()
        self.publish()
        self.assertEqual(self.service.writes, [])

    def test_existing_wrong_asset_is_not_overwritten(self):
        self.service.current_tag = self.record["sourceCommit"]
        name = next(iter(self.record["assets"]))
        self.service.entry = {
            "id": 1, "tag_name": "v0.0.2", "draft": True,
            "body": "Reviewed corresponding-source instructions.",
            "assets": [{"name": name, "state": "uploaded", "digest": "sha256:wrong"}],
        }
        with self.assertRaisesRegex(ValueError, "not replacing"):
            self.publish()
        self.assertEqual(self.service.writes, [])

    def test_anonymous_probe_failure_is_reported_not_hidden(self):
        self.service.check_range_headers = False
        with self.assertRaisesRegex(ValueError, "anonymous range"):
            self.publish()
        self.assertEqual(self.service.writes[-1], "publish-draft")


if __name__ == "__main__":
    unittest.main()
