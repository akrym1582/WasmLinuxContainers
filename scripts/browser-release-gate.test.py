"""Regression tests for the combined-browser-only release gate."""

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
        self.revision = "a" * 40
        self.record = {"format": "wlc-browser-redistribution-v2",
                       "evidence": {key: "a" * 64 for key in gate.EVIDENCE}}

    def save(self, record):
        self.path.write_text(json.dumps(record), encoding="utf-8")

    def test_missing_and_old_records_fail_closed(self):
        with self.assertRaisesRegex(ValueError, "Missing reviewed browser"):
            gate.review_data(self.path)
        for old in ({"runtimeLockSha256": "a" * 64, "files": {}},
                    {"format": "wlc-browser-redistribution-v1", "sourceCommit": self.revision}):
            self.save(old)
            with self.assertRaisesRegex(ValueError, "combined-browser"):
                gate.review_data(self.path)

    def test_review_record_is_reusable_but_requires_all_evidence(self):
        self.save(self.record)
        self.assertEqual(gate.review_data(self.path), self.record["evidence"])
        self.record["evidence"].pop("web/git-debs.lock")
        self.save(self.record)
        with self.assertRaisesRegex(ValueError, "evidence"):
            gate.review_data(self.path)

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

    def test_audit_inventory_only_accepts_shipped_source_groups(self):
        audit = gate.read_json(location.parent.parent / "docs/audit/other-source-audit.json")
        fields = ("component", "filename", "size", "sha256", "url")
        rows = [{field: row[field] for field in fields} for row in audit["files"]]
        shipped = [row for row in rows if row["component"] in gate.COMPONENTS]
        candidate = {"format": "wlc-other-source-inputs-v1", "files": shipped}
        self.save(candidate)
        self.assertEqual(gate.source_inputs(self.path), shipped)
        for group in ("react-starter-npm", "guest-node-npm"):
            omitted = next(row for row in rows if row["component"] == group)
            self.save({**candidate, "files": [*shipped, omitted]})
            with self.assertRaisesRegex(ValueError, "Unknown source component"):
                gate.source_inputs(self.path)
        self.save({**candidate, "files": [*shipped, {
            **shipped[0], "filename": "unrelated.tar.gz",
            "url": "https://gitlab.redox-os.org/example/archive.tar.gz",
        }]})
        with self.assertRaisesRegex(ValueError, "not permitted"):
            gate.source_inputs(self.path)

    def write_lock(self, source, version, dependency="1.0.0"):
        (source / "package-lock.json").write_text(json.dumps({
            "version": version, "packages": {"": {"version": version},
                                             "node_modules/example": {"version": dependency}},
        }), encoding="utf-8")

    def test_version_changes_do_not_require_a_new_dependency_review(self):
        self.write_lock(self.root, "0.0.1")
        result = gate.evidence_digest(self.root, "package-lock.json")
        self.write_lock(self.root, "0.0.2")
        self.assertEqual(result, gate.evidence_digest(self.root, "package-lock.json"))
        self.write_lock(self.root, "0.0.2", dependency="1.0.1")
        self.assertNotEqual(result, gate.evidence_digest(self.root, "package-lock.json"))

    def test_review_requires_exact_checkout_and_rejects_changed_notices(self):
        source = self.root
        for name in gate.EVIDENCE:
            f = source / name
            if name == "web/licenses":
                f = f / "notice.txt"
            f.parent.mkdir(parents=True, exist_ok=True)
            f.write_text("synthetic evidence", encoding="utf-8")
        self.write_lock(source, self.version)
        (source / "package.json").write_text('{"version":"0.0.2"}', encoding="utf-8")
        evidence = {name: gate.evidence_digest(source, name) for name in gate.EVIDENCE}
        subprocess.run(["git", "init", "-q", str(source)], check=True)
        subprocess.run(["git", "-C", str(source), "add", "."], check=True)
        subprocess.run(
            ["git", "-C", str(source), "-c", "user.name=Fixture", "-c",
             "user.email=fixture@example.invalid", "commit", "-qm", "Fixture evidence"], check=True,
        )
        revision = subprocess.check_output(["git", "-C", str(source), "rev-parse", "HEAD"], text=True).strip()
        gate.verify_evidence(evidence, source, revision)
        with self.assertRaisesRegex(ValueError, "exact workflow commit"):
            gate.verify_evidence(evidence, source, "0" * 40)
        (source / "web/licenses/notice.txt").write_text("different", encoding="utf-8")
        with self.assertRaisesRegex(ValueError, "changed reviewed browser evidence|Changed reviewed browser evidence"):
            gate.verify_evidence(evidence, source, revision)

    def test_exact_source_links_generated_from_reviewed_template(self):
        release = self.root / "release"
        release.mkdir()
        template = release / "CORRESPONDING-SOURCE.template.md"
        template.write_text("Exact rebuild instructions.\n", encoding="utf-8")
        gate.write_source_instructions(self.root, self.version)
        instructions = (release / "CORRESPONDING-SOURCE.md").read_text()
        self.assertIn(template.read_text(), instructions)
        for name in gate.asset_names(self.version):
            if name.endswith(".tar.gz"):
                self.assertIn(f"]({gate.expected_download(self.version, name)})", instructions)
        with self.assertRaises(FileExistsError):
            gate.write_source_instructions(self.root, self.version)

    def fixture_payload(self, extra=None, entries=None):
        release = self.root / "release"
        release.mkdir()
        (release / "CORRESPONDING-SOURCE.md").write_text("Synthetic instructions\n", encoding="utf-8")
        out = self.root / "assets"
        out.mkdir()
        for name in gate.asset_names(self.version):
            asset = out / name
            if name == self.vsix:
                with ZipFile(asset, "w") as z:
                    z.writestr("extension/release/CORRESPONDING-SOURCE.md", "Synthetic instructions\n")
                    z.writestr("extension/package.json", json.dumps({
                        "name": "wasm-linux-containers", "publisher": "ymknr1582", "version": self.version,
                        **(entries or {}),
                    }))
                    if extra:
                        z.writestr("extension/release/" + extra, "{}")
            else:
                asset.write_bytes(b"synthetic source")
        return out

    def test_marketplace_release_rejects_unpinned_payload_and_missing_source_links(self):
        self.version = "0.0.3"
        self.vsix = "wasm-linux-containers-browser-0.0.3.vsix"
        out = self.fixture_payload()
        with self.assertRaisesRegex(ValueError, "payload size or SHA-256"):
            gate.asset_receipt(self.version, self.revision, out)

        with ZipFile(out / self.vsix, "a") as z:
            z.writestr("extension.vsixmanifest", '<PackageManifest><Metadata><Identity Publisher="ymknr1582" '
                       'Id="wasm-linux-containers" Version="0.0.3"/></Metadata></PackageManifest>')
            z.writestr("extension/readme.md", "See GitHub Releases")
        with self.assertRaisesRegex(ValueError, "Missing corresponding-source link"):
            gate.verify_vsix(self.version, self.root, out)

    def test_004_requires_pinned_bytes_and_both_terminal_entries(self):
        self.version = "0.0.4"
        self.vsix = "wasm-linux-containers-browser-0.0.4.vsix"
        out = self.fixture_payload()
        with self.assertRaisesRegex(ValueError, "payload size or SHA-256"):
            gate.asset_receipt(self.version, self.revision, out)
        links = "\n".join(f"[source]({gate.expected_download(self.version, name)})"
                          for name in gate.asset_names(self.version) if name.endswith(".tar.gz"))
        with ZipFile(out / self.vsix, "a") as z:
            z.writestr("extension.vsixmanifest", '<PackageManifest><Metadata><Identity Publisher="ymknr1582" '
                       'Id="wasm-linux-containers" Version="0.0.4"/></Metadata></PackageManifest>')
            z.writestr("extension/readme.md", links)
            z.writestr("extension/README.ja.md", links)
        with self.assertRaisesRegex(ValueError, "desktop and web terminal"):
            gate.verify_vsix(self.version, self.root, out)

    def test_005_requires_pinned_bytes_and_web_modules(self):
        self.version = "0.0.5"
        self.vsix = "wasm-linux-containers-browser-0.0.5.vsix"
        out = self.fixture_payload(entries={"main": "./out/extension.js", "browser": "./out/browser.js"})
        with self.assertRaisesRegex(ValueError, "payload size or SHA-256"):
            gate.asset_receipt(self.version, self.revision, out)
        links = "\n".join(f"[source]({gate.expected_download(self.version, name)})"
                          for name in gate.asset_names(self.version) if name.endswith(".tar.gz"))
        with ZipFile(out / self.vsix, "a") as z:
            z.writestr("extension.vsixmanifest", '<PackageManifest><Metadata><Identity Publisher="ymknr1582" '
                       'Id="wasm-linux-containers" Version="0.0.5"/></Metadata></PackageManifest>')
            z.writestr("extension/readme.md", links)
            z.writestr("extension/README.ja.md", links)
            for path in ("extension.js", "browser.js", "browser-web/vscode-worker.mjs", "browser-web/vscode-image.mjs"):
                z.writestr("extension/out/" + path, "synthetic")
        with self.assertRaisesRegex(ValueError, "Missing web development module"):
            gate.verify_vsix(self.version, self.root, out)

    def test_006_requires_pinned_bytes_and_windows_terminal(self):
        self.check_windows_payload("0.0.6", "Missing Windows terminal bridge")

    def test_007_requires_pinned_bytes_and_windows_diagnostic(self):
        self.check_windows_payload("0.0.7", "Missing Windows startup diagnostic")

    def test_008_requires_pinned_bytes_and_shared_image(self):
        self.check_windows_payload("0.0.8", "Expected one bundled Debian image")

    def test_009_requires_pinned_bytes_and_shared_image(self):
        self.check_windows_payload("0.0.9", "Expected one bundled Debian image")

    def test_0010_requires_pinned_bytes_and_shared_image(self):
        self.check_windows_payload("0.0.10", "Expected one bundled Debian image")

    def check_windows_payload(self, version, missing):
        self.version = version
        self.vsix = f"wasm-linux-containers-browser-{version}.vsix"
        out = self.fixture_payload(entries={"main": "./out/extension.js", "browser": "./out/browser.js"})
        with self.assertRaisesRegex(ValueError, "payload size or SHA-256"):
            gate.asset_receipt(self.version, self.revision, out)
        links = "\n".join(f"[source]({gate.expected_download(self.version, name)})"
                          for name in gate.asset_names(self.version) if name.endswith(".tar.gz"))
        with ZipFile(out / self.vsix, "a") as z:
            z.writestr("extension.vsixmanifest", '<PackageManifest><Metadata><Identity Publisher="ymknr1582" '
                       f'Id="wasm-linux-containers" Version="{version}"/></Metadata></PackageManifest>')
            z.writestr("extension/readme.md", links)
            z.writestr("extension/README.ja.md", links)
            for path in ("extension.js", "browser.js", "browser-web/vscode-worker.mjs", "browser-web/vscode-image.mjs"):
                z.writestr("extension/out/" + path, "synthetic")
            for module in ("workspace", "compose", "guest-queue", "devcontainer-runtime",
                           "devcontainer", "development", "preview-client", "vite-socket"):
                z.writestr(f"extension/out/browser-web/{module}.mjs", "synthetic")
            if version in {"0.0.7", "0.0.8", "0.0.9", "0.0.10"}:
                z.writestr("extension/out/windows-terminal.js", "synthetic")
            if version in {"0.0.8", "0.0.9", "0.0.10"}:
                z.writestr("extension/out/windows-diagnostic.js", "synthetic")
        with self.assertRaisesRegex(ValueError, missing):
            gate.verify_vsix(self.version, self.root, out)

    def test_payload_must_contain_both_archives_and_no_review_controls(self):
        out = self.fixture_payload(extra="browser-redistribution.json")
        record = gate.asset_receipt(self.version, self.revision, out)
        with self.assertRaisesRegex(ValueError, "must not embed release review controls"):
            gate.verify_assets(record, self.root, out)
        (out / "wasm-linux-containers-other-sources-0.0.2.tar.gz").unlink()
        with self.assertRaisesRegex(ValueError, "missing or unexpected assets"):
            gate.asset_receipt(self.version, self.revision, out)

    def test_one_build_receipt_and_embedded_corresponding_source_are_checked(self):
        out = self.fixture_payload()
        record = gate.asset_receipt(self.version, self.revision, out)
        gate.verify_assets(record, self.root, out)
        source = out / "wasm-linux-containers-other-sources-0.0.2.tar.gz"
        source.write_bytes(b"tampered source!")
        with self.assertRaisesRegex(ValueError, "differ from the verified build receipt"):
            gate.verify_assets(record, self.root, out)
        record = gate.asset_receipt(self.version, self.revision, out)
        (self.root / "release/CORRESPONDING-SOURCE.md").write_text("Different instructions\n", encoding="utf-8")
        with self.assertRaisesRegex(ValueError, "reviewed corresponding-source"):
            gate.verify_assets(record, self.root, out)


if __name__ == "__main__":
    unittest.main()
