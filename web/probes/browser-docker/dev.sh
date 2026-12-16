#!/bin/sh
set -eu
cd /tmp/wlc-docker-lab/fixture
export PATH="/tmp/wlc-docker-lab/engine/usr/bin:/tmp/wlc-docker-lab/engine/usr/sbin:/usr/sbin:/usr/bin:/bin"
export LD_LIBRARY_PATH=/tmp/wlc-docker-lab/engine/usr/lib/aarch64-linux-gnu
export DOCKER_HOST=unix:///run/wlc-docker.sock
# No host OS sockets; this namespace only shares loopback with the Debian
# guest, which has no net option. A random test page maps no arbitrary ports.
docker run --name wlc-vite-dev --rm --pull never --network host --user 1000:1000 \
  --mount type=bind,source=/tmp/wlc-docker-lab/fixture/project,target=/work \
  --mount type=bind,source=/tmp/wlc-docker-lab/fixture/node/bin/node,target=/usr/local/bin/node,readonly \
  --workdir /work wlc-node:local \
  /usr/local/bin/node node_modules/vite/bin/vite.js --host 127.0.0.1 --port 5173 --strictPort
