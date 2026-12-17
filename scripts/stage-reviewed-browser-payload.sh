#!/usr/bin/env bash
set -euo pipefail

: "${RUNNER_TEMP:?temporary artifact root required}"
: "${GITHUB_SHA:?workflow revision required}"
repo=$(git rev-parse --show-toplevel)
cd "$repo"
gate="$repo/scripts/browser-release-gate.py"
version=$(python3 "$gate" prepare --source "$repo" --revision "$GITHUB_SHA")
transfer="$RUNNER_TEMP/browser-release-assets"
[[ ! -e "$transfer" && ! -L "$transfer" ]]
stage=$(mktemp -d "$RUNNER_TEMP/browser-release.XXXXXX")
payload="$stage/assets"
mkdir "$payload"

npm ci --ignore-scripts
npm ci --ignore-scripts --prefix web
npm run prepare:assets --prefix web
npm run prepare:git --prefix web
npm run prepare:devcontainer --prefix web
npm run build --prefix web
npm run format:check
npm run lint
npm run package:browser -- --with-source-notice
python3 scripts/normalize-vsix.py wasm-linux-containers-browser.vsix
python3 scripts/verify-browser-vsix.py wasm-linux-containers-browser.vsix --with-source-notice
mv wasm-linux-containers-browser.vsix "$payload/wasm-linux-containers-browser-$version.vsix"

python3 scripts/audit-debian-sources.py fetch \
  --inventory docs/audit/debian-sources.json --output "$stage/debian-sources"
python3 "$gate" fetch-other --source "$repo" --revision "$GITHUB_SHA" --out "$stage/other-sources"
for group in debian other; do
  LC_ALL=C tar --format=gnu --sort=name --mtime=@0 --owner=0 --group=0 --numeric-owner \
    --mode='u=rwX,go=rX' -czf "$payload/wasm-linux-containers-$group-sources-$version.tar.gz" \
    -C "$stage/$group-sources" .
done
python3 "$gate" receipt --source "$repo" --revision "$GITHUB_SHA" --out "$payload" > "$stage/receipt.json"
mv "$stage/receipt.json" "$payload/receipt.json"
mv -T "$payload" "$transfer"
(
  cd "$transfer"
  sha256sum -- *.vsix *.tar.gz
)
