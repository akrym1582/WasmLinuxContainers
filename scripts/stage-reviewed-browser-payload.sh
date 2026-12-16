#!/usr/bin/env bash
set -euo pipefail

: "${RUNNER_TEMP:?temporary artifact root required}"
: "${GITHUB_SHA:?workflow revision required}"
repo=$(git rev-parse --show-toplevel)
record="$repo/release/browser-redistribution.json"
gate="$repo/scripts/browser-release-gate.py"
selection=$(python3 "$gate" select --record "$record")
source=$(sed -n 's/^source=//p' <<< "$selection")
version=$(sed -n 's/^version=//p' <<< "$selection")
if [[ -n "${CONFIRM_RELEASE_TAG:-}" && "$CONFIRM_RELEASE_TAG" != "v$version" ]]; then
  echo 'Requested tag does not match the reviewed browser release' >&2
  exit 1
fi
git -C "$repo" merge-base --is-ancestor "$source" "$GITHUB_SHA"
candidate="$RUNNER_TEMP/reviewed-browser-source"
payload="$RUNNER_TEMP/reviewed-browser-payload"
mkdir "$payload"
git -C "$repo" worktree add --detach "$candidate" "$source"
python3 "$gate" evidence --record "$record" --source "$candidate"

(
  cd "$candidate"
  npm ci --ignore-scripts
  npm ci --ignore-scripts --prefix web
  npm run prepare:assets --prefix web
  npm run prepare:git --prefix web
  npm run prepare:react --prefix web
  npm run prepare:devcontainer --prefix web
  npm run build --prefix web
  npm run package:browser
  python3 scripts/normalize-vsix.py wasm-linux-containers-browser.vsix
  python3 scripts/verify-browser-vsix.py wasm-linux-containers-browser.vsix
  mv wasm-linux-containers-browser.vsix "$payload/wasm-linux-containers-browser-$version.vsix"
)

python3 "$candidate/scripts/audit-debian-sources.py" fetch \
  --inventory "$candidate/docs/audit/debian-sources.json" --output "$RUNNER_TEMP/debian-sources"
python3 "$gate" fetch-other --record "$record" --source "$candidate" --out "$RUNNER_TEMP/other-sources"
for group in debian other; do
  LC_ALL=C tar --format=gnu --sort=name --mtime=@0 --owner=0 --group=0 --numeric-owner \
    --mode='u=rwX,go=rX' -czf "$payload/wasm-linux-containers-$group-sources-$version.tar.gz" \
    -C "$RUNNER_TEMP/$group-sources" .
done
python3 "$gate" payload --record "$record" --source "$candidate" --out "$payload"
(
  cd "$payload"
  sha256sum ./*
)
if [[ -n "${GITHUB_OUTPUT:-}" ]]; then
  printf 'source=%s\nversion=%s\npayload=%s\n' "$source" "$version" "$payload" >> "$GITHUB_OUTPUT"
fi
