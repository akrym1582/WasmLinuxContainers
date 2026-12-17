import hashlib
import io
import json
import os
import runpy
import tarfile
import tempfile
import unittest
from pathlib import Path

S = runpy.run_path(Path(__file__).with_name("audit-source-archives.py"))
DATA = b"immutable source archive\n"


def sha(data):
    return hashlib.sha256(data).hexdigest()


class AuditSourceArchives(unittest.TestCase):
    def test_real_inventories(self):
        inventory = S["load_expected"](S["DEBIAN"], S["OTHER"])
        self.assertGreaterEqual(len(inventory["debian"]), 375)
        self.assertGreaterEqual(len(inventory["other"]), 507)
        self.assertIn("guest-graphics/libva-2.22.0.tar.gz", inventory["other"])
        notices = S["read_json"](S["ROOT"] / "web/licenses/starter-notices.json")
        for name in ("base-encode", "seahash"):
            original = next(row for row in notices if row["filename"] == name + ".txt")
            _, digest, url = inventory["other"][f"react-starter-npm/{name}-license-source.tar.gz"]
            self.assertEqual(digest, original["sourceSha256"])
            self.assertEqual(url, original["sourceArchive"])


    def test_custom_git_source_inventory(self):
        data = S["read_json"](S["DEBIAN"])
        item = {
            "package": "test-git",
            "version": "1",
            "scope": ["linux-git"],
            "archive": "debian",
            "suite": "trixie",
            "directory": "pool/main/t/test-git",
            "files": [{"name": "test-git_1.dsc", "size": len(DATA), "sha256": sha(DATA)}],
        }
        with tempfile.TemporaryDirectory() as d:
            path = Path(d) / "debian.json"
            data["packages"].append(item)
            path.write_text(json.dumps(data))
            inventory = S["load_expected"](path, S["OTHER"])
            self.assertIn("debian/pool/main/t/test-git/test-git_1.dsc", inventory["debian"])

    def test_regular_archives_reproducible_despite_metadata(self):
        with tempfile.TemporaryDirectory() as d:
            root = Path(d)
            name = "suite/sub/source.orig.tar.gz"
            expected = {name: (len(DATA), sha(DATA), "https://github.com/example")}
            archives = []
            for index, mode in enumerate([0o700, 0o644]):
                source = root / f"input{index}"
                path = source / name
                path.parent.mkdir(parents=True)
                path.write_bytes(DATA)
                path.chmod(mode)
                os.utime(path, (85 + index, 85 + index))
                out = root / f"output{index}.tar.gz"
                S["pack"](source, out, expected)
                archives.append(out)
            self.assertEqual(archives[0].read_bytes(), archives[1].read_bytes())
            self.assertEqual(S["verify_archive"](archives[0], expected), sha(archives[0].read_bytes()))
            with self.assertRaises(FileExistsError):
                S["pack"](root / "input0", archives[0], expected)

    def test_missing_extra_symlink_and_wrong_hash_fail_closed(self):
        with tempfile.TemporaryDirectory() as d:
            source = Path(d)
            expected = {"src.tar.gz": (len(DATA), sha(DATA), "")}
            path = source / "src.tar.gz"
            with self.assertRaisesRegex(ValueError, "Missing or extra"):
                S["verify_tree"](source, expected)
            path.write_bytes(b"?" * len(DATA))
            with self.assertRaisesRegex(ValueError, "hash mismatch"):
                S["verify_tree"](source, expected)
            path.write_bytes(DATA)
            (source / "new").symlink_to(path)
            with self.assertRaisesRegex(ValueError, "symlink"):
                S["verify_tree"](source, expected)
            (source / "new").unlink()
            (source / "new").write_bytes(DATA)
            with self.assertRaisesRegex(ValueError, "Missing or extra"):
                S["verify_tree"](source, expected)

    def test_independent_archive_verifier_rejects_duplicate(self):
        with tempfile.TemporaryDirectory() as d:
            path = Path(d) / "twice.tar.gz"
            expected = {"src.tar.gz": (len(DATA), sha(DATA), "")}
            with tarfile.open(path, "w:gz") as archive:
                for _ in range(2):
                    member = tarfile.TarInfo("./src.tar.gz")
                    member.size = len(DATA)
                    archive.addfile(member, io.BytesIO(DATA))
            with self.assertRaisesRegex(ValueError, "duplicate audit member"):
                S["verify_archive"](path, expected)

    def test_bad_paths_hosts_and_duplicate_json_rejected(self):
        for path, url in [("a/../b", "https://github.com/a"), ("a/b", "https://example.com/a")]:
            with self.assertRaises(ValueError):
                S["add"]({}, path, len(DATA), sha(DATA), url)
        with tempfile.TemporaryDirectory() as d:
            path = Path(d) / "bad.json"
            path.write_text('{"files":[],"files":[]}')
            with self.assertRaisesRegex(ValueError, "Duplicate key"):
                S["read_json"](path)


if __name__ == "__main__":
    unittest.main()
