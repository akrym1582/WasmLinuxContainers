#!/bin/bash
set -euo pipefail
dir=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)
web=$(cd -- "$dir/../.." && pwd)
work=$(mktemp -d)
server=
cleanup() {
  if [ -n "$server" ]; then kill "$server" 2>/dev/null || true; fi
  rm -rf -- "$work"
}
trap cleanup EXIT
: "${WLC_PROBE_PORT:=4291}"
export WLC_PROBE_PORT WLC_PROBE_ORIGIN="http://127.0.0.1:$WLC_PROBE_PORT"
for asset in runtime debian.erofs react-starter.tgz; do
  test -e "$web/public/$asset" || { echo "Run npm run prepare:assets and node scripts/prepare-react.mjs in web/ first." >&2; exit 1; }
  ln -s -- "$web/public/$asset" "$work/$asset"
done
for source in index.html probe.mjs prepare.sh daemon.sh smoke.sh vite.sh dev.sh; do
  cp -- "$dir/$source" "$work/"
done
bash "$dir/prepare-assets.sh" "$dir/debs.lock" "$work/docker-debian-arm64.tgz"
(cd "$work"; exec python3 "$dir/serve.py" > server.log 2>&1) &
server=$!
for ((i=0;i<100;i++)); do
  kill -0 "$server" 2>/dev/null || { cat "$work/server.log" >&2; exit 1; }
  if curl --noproxy '*' -fsS "$WLC_PROBE_ORIGIN/" >/dev/null 2>&1; then break; fi
  sleep .1
done
timeout --kill-after=15 420 node "$dir/full.mjs"
