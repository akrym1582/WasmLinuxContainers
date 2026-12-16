# Combined browser VSIX release

Dispatch **Publish browser VSIX to GitHub Releases** on `main`. The action uses the existing exact `main` commit and version in `package.json`; it does not bump versions, run Marketplace publishing, or require a GitHub Environment. A release has one combined VSIX and two separate corresponding-source archives.

## Review once per bundled input change

The first review, and subsequent changes to covered inputs, require a normal review of the licenses, notices and corresponding source for what actually ships. Hashing unreviewed files is not approval. Reuse the record for application-only/version-only releases.

- `release/browser-source-inputs.json`: reviewed non-Debian source list (`wlc-other-source-inputs-v1`). Each file has `component`, `filename`, `url`, `size`, and `sha256`. The Debian sources are listed separately in `docs/audit/debian-sources.json`.
- `release/CORRESPONDING-SOURCE.template.md`: reviewed license/source instructions and build steps. The action renders version-specific download links from this template. The rendered file goes into the VSIX and GitHub release notes; the template itself does not ship.
- `release/browser-redistribution.json`: `{"format":"wlc-browser-redistribution-v2","evidence":{...}}`, with one digest per covered input defined in `scripts/browser-release-gate.py`. Use the helper below **after** review to calculate the digest map; review the resulting record in the same PR as changed evidence. Do not generate this record automatically in CI. Prior terminal-only records and v1 browser records are not accepted.

```sh
python3 -B - <<'PY'
import importlib.util
import json
from pathlib import Path

root = Path.cwd()
spec = importlib.util.spec_from_file_location("gate", root / "scripts/browser-release-gate.py")
gate = importlib.util.module_from_spec(spec)
spec.loader.exec_module(gate)
print(json.dumps({
    "format": "wlc-browser-redistribution-v2",
    "evidence": {name: gate.evidence_digest(root, name) for name in sorted(gate.EVIDENCE)},
}, indent=2))
PY
```

The root package and lock hash ignore only release-version fields. The rest of the evidence includes locked dependencies, the runtime and guest packaging inputs, notices, and source audit files. A missing, invalid or changed record fails before build or upload. Downloaded corresponding-source files are checked against their pinned size and SHA-256.

## Build and publish the same files

A read-only build job tests, packages and verifies the VSIX once, builds the two source archives and records their sizes and SHA-256. The write job receives that run's files, checks the receipt, verifies the embedded source instructions again, and publishes only those bytes. It does not rebuild them. Tags may only point at the dispatched commit, may never move, and existing release assets are not replaced. The release draft only goes public once all three files match, and the job then checks their downloads anonymously.

**Verify browser VSIX candidate** remains available for build-only checks. It does not upload artifacts or publish.
