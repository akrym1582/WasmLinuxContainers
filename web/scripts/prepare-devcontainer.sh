#!/bin/bash
# Local, optional browser Docker assets. Checked source packages are reused from the probe.
set -euo pipefail
web=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)
probe="$web/probes/browser-docker"
mkdir -p "$web/public/devcontainer"
stage=$(mktemp -d "$web/public/devcontainer/.prepare.XXXXXXXX")
trap 'rm -rf -- "$stage"' EXIT
bash "$probe/prepare-assets.sh" "$probe/debs.lock" "$stage/engine.tgz" "$stage/notices"
node --input-type=module - "$stage" <<'JS'
import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { stat, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
const dir = process.argv[2];
const path = join(dir, 'engine.tgz');
const size = (await stat(path)).size;
if (size <= 0 || size > 96 * 1024 * 1024) throw new Error('Unexpected Docker archive size');
const hash = createHash('sha256');
for await (const chunk of createReadStream(path)) hash.update(chunk);
await writeFile(join(dir, 'runtime.json'), JSON.stringify({ size, sha256: hash.digest('hex') }) + '\n');
JS
mv -f "$stage/engine.tgz" "$web/public/devcontainer/engine.tgz"
mv -f "$stage/runtime.json" "$web/public/devcontainer/runtime.json"
rm -rf -- "$web/public/devcontainer/notices"
mv -- "$stage/notices" "$web/public/devcontainer/notices"
echo 'Prepared optional, local-only Docker engine package for the browser Dev Container.'
