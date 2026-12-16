"""Regression tests for the combined-browser-only release gate."""

import hashlib
import importlib.util
import json
import subprocess
import tempfile
import unittest
from pathlib import Path
from zipfile import ZipFile

location = Path(__file__).with_name("browser-release-gate.py")
spec = importlib.util.spec_from_file_location("browser_release_gate", location)
gate = importlib.util.module_from_spec(spec)
spec.loader.exec_module(gate)


class TestBrowserReleaseGate(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.root = Path(self.temp.name)
        self.path = self.root / "approval.json"
        self.version = "0.0.2"
        self.vsix = "wasm-linux-containers-browser-0.0.2.vsix"
        self.record = {
            "format": "wlc-browser-redistribution-v1",
            "sourceCommit": "a" * 40,
            "version": self.version,
            "evidence": {name: "a" * 64 for name in gate.EVIDENCE},
            "assets": {name: {"size": 12, "sha256": "b" * 64}
                       for name in gate.asset_names(self.version)},
        }

    def save(self, record):
        self.path.write_text(json.dumps(record), encoding="utf-8")

    def test_missing_and_old_standard_record_fail_closed(self):
        with self.assertRaisesRegex(ValueError, "Missing reviewed browser"):
            gate.record_data(self.path)
        self.save({"runtimeLockSha256": "a" * 64, "files": {}})
        with self.assertRaisesRegex(ValueError, "combined-browser"):
            gate.record_data(self.path)

    def test_record_requires_both_exact_source_archives_and_review(self):
        self.save(self.record)
        self.assertEqual(gate.record_data(self.path), self.record)
        self.record["assets"].pop("wasm-linux-containers-debian-sources-0.0.2.tar.gz")
        self.save(self.record)
        with self.assertRaisesRegex(ValueError, "asset names"):
            gate.record_data(self.path)

    def test_non_debian_input_scope_and_url_are_checked_without_fetching(self):
        rows = [
            {"component": name, "filename": "source.tgz", "size": 5, "sha256": "a" * 64,
             "url": "https://github.com/example/source/fixture.tar.gz"}
            for name in sorted(gate.COMPONENTS)
        ]
        self.save({"format": "wlc-other-source-inputs-v1", "files": rows})
        self.assertEqual(len(gate.source_inputs(self.path)), len(gate.COMPONENTS))
        self.save({"format": "wlc-other-source-inputs-v1", "files": rows[1:]})
        with self.assertRaisesRegex(ValueError, "every required component"):
            gate.source_inputs(self.path)
        rows[0]["url"] = "https://github.com@untrusted.example/source.tgz"
        self.save({"format": "wlc-other-source-inputs-v1", "files": rows})
        with self.assertRaisesRegex(ValueError, "not permitted"):
            gate.source_inputs(self.path)

    def test_audit_inventory_can_be_reviewed_without_broadening_redox_scope(self):
        audit = gate.read_json(location.parent.parent / "docs/audit/other-source-audit.json")
        fields = ("component", "filename", "size", "sha256", "url")
        rows = [{field: row[field] for field in fields} for row in audit["files"]]
        candidate = {"format": "wlc-other-source-inputs-v1", "files": rows}
        self.save(candidate)
        self.assertEqual(gate.source_inputs(self.path), rows)
        redox = next(row for row in rows if row["filename"] == "seahash-license-source.tar.gz")
        url = redox["url"]
        redox["url"] = url.replace("3088c5c912b70b586d27bf553fbe964e025a2c89", "main")
        self.save(candidate)
        with self.assertRaisesRegex(ValueError, "not permitted"):
            gate.source_inputs(self.path)
        redox["url"] = url
        redox["component"] = "guest-graphics"
        self.save(candidate)
        with self.assertRaisesRegex(ValueError, "not permitted"):
            gate.source_inputs(self.path)

    def test_review_record_requires_explicit_git_package_lock(self):
        self.record["evidence"].pop("web/git-debs.lock")
        self.save(self.record)
        with self.assertRaisesRegex(ValueError, "evidence"):
            gate.record_data(self.path)

    def test_checks_git_source_version_and_evidence_content(self):
        source = self.root / "source"
        source.mkdir()
        for key in gate.EVIDENCE:
            f = source / key
            f.parent.mkdir(parents=True, exist_ok=True)
            text = "synthetic " + key
            if key == "release/CORRESPONDING-SOURCE.md":
                text += "\n" + "\n".join(
                    f"[{name}]({gate.expected_download(self.version, name)})"
                    for name in gate.asset_names(self.version) if name.endswith(".tar.gz")
                )
            f.write_text(text, encoding="utf-8")
            self.record["evidence"][key] = gate.digest(f)
        (source / "package.json").write_text('{"version":"0.0.2"}', encoding="utf-8")
        subprocess.run(["git", "init", "-q", str(source)], check=True)
        subprocess.run(["git", "-C", str(source), "add", "."], check=True)
        subprocess.run(
            ["git", "-C", str(source), "-c", "user.name=Fixture", "-c",
             "user.email=fixture@example.invalid", "commit", "-qm", "Fixture evidence"],
            check=True,
        )
        self.record["sourceCommit"] = subprocess.check_output(
            ["git", "-C", str(source), "rev-parse", "HEAD"], text=True,
        ).strip()
        gate.verify_evidence(self.record, source)
        (source / "THIRD-PARTY-NOTICES.md").write_text("different", encoding="utf-8")
        with self.assertRaisesRegex(ValueError, "changed reviewed browser evidence"):
            gate.verify_evidence(self.record, source)

    def test_source_instructions_require_both_exact_public_links(self):
        release = self.root / "release"
        release.mkdir()
        instructions = release / "CORRESPONDING-SOURCE.md"
        links = [
            f"[{name}]({gate.expected_download(self.version, name)})"
            for name in gate.asset_names(self.version) if name.endswith(".tar.gz")
        ]
        instructions.write_text("\n".join(links), encoding="utf-8")
        gate.verify_source_instructions(self.record, self.root)
        instructions.write_text(links[0], encoding="utf-8")
        with self.assertRaisesRegex(ValueError, "must link to the exact public source asset"):
            gate.verify_source_instructions(self.record, self.root)

    def test_payload_rejects_embedded_review_control_even_if_digest_matches(self):
        out = self.root / "payload"
        out.mkdir()
        for name in self.record["assets"]:
            asset = out / name
            if name == self.vsix:
                with ZipFile(asset, "w") as z:
                    z.writestr("extension/release/browser-redistribution.json", "{}")
            else:
                asset.write_bytes(b"synthetic source")
            self.record["assets"][name] = {"size": asset.stat().st_size, "sha256": gate.digest(asset)}
        with self.assertRaisesRegex(ValueError, "must not embed release review controls"):
            gate.verify_assets(self.record, self.root, out)

    def test_checks_exact_payload_and_embedded_corresponding_source(self):
        out = self.root / "payload"
        out.mkdir()
        evidence = self.root / "release"
        evidence.mkdir()
        (evidence / "CORRESPONDING-SOURCE.md").write_text("Synthetic instructions\n", encoding="utf-8")
        for name in self.record["assets"]:
            asset = out / name
            if name == self.vsix:
                with ZipFile(asset, "w") as z:
                    z.writestr("extension/release/CORRESPONDING-SOURCE.md", "Synthetic instructions\n")
                    z.writestr("extension/package.json", json.dumps({
                        "name": "wasm-linux-containers",
                        "publisher": "ymknr1582",
                        "version": self.version,
                    }))
            else:
                asset.write_bytes(b"synthetic source")
            self.record["assets"][name] = {"size": asset.stat().st_size, "sha256": gate.digest(asset)}
        gate.verify_assets(self.record, self.root, out)
        source = out / "wasm-linux-containers-other-sources-0.0.2.tar.gz"
        source.write_bytes(b"tampered source!")
        with self.assertRaisesRegex(ValueError, "changed exact release asset"):
            gate.verify_assets(self.record, self.root, out)
        contents = b"another artifact"
        source.write_bytes(contents)
        self.record["assets"][source.name]["sha256"] = hashlib.sha256(contents).hexdigest()
        (evidence / "CORRESPONDING-SOURCE.md").write_text("Different instructions\n", encoding="utf-8")
        with self.assertRaisesRegex(ValueError, "reviewed corresponding-source"):
            gate.verify_assets(self.record, self.root, out)


if __name__ == "__main__":
    unittest.main()
