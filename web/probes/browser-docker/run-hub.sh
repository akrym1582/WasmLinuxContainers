#!/bin/bash
set -euo pipefail
dir=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)
web=$(cd -- "$dir/../.." && pwd)
test -e "$web/public/debian.erofs" && test -e "$web/public/runtime/web.mjs" || {
  echo "Run npm run prepare:assets in web/ first." >&2
  exit 1
}
temp=$(mktemp -d)
trap 'rm -rf -- "$temp"' EXIT
bash "$dir/prepare-assets.sh" "$dir/debs.lock" "$temp/docker-debian-arm64.tgz"
timeout --kill-after=15 440 node "$dir/hub.mjs" "$temp/docker-debian-arm64.tgz"
