#!/bin/sh
set -eu
cd /tmp/wlc-docker-lab/fixture
export PATH="/tmp/wlc-docker-lab/engine/usr/bin:/tmp/wlc-docker-lab/engine/usr/sbin:/usr/sbin:/usr/bin:/bin"
export LD_LIBRARY_PATH=/tmp/wlc-docker-lab/engine/usr/lib/aarch64-linux-gnu
export DOCKER_HOST=unix:///run/wlc-docker.sock
if [ ! -d project ]; then
  echo 'stage: extract pinned Node + Vite workspace'
  tar -xzf /wlc-react-assets/react-starter.tgz -C .
  echo 'stage: derive Debian Node container root filesystem'
  (
    unset LD_LIBRARY_PATH
    ldd node/bin/node
    find project/node_modules -type f -name '*.node' -exec ldd {} \;
  ) | awk 'BEGIN{RS="\n"} /not found/{print > "/dev/stderr"; bad=1} {for(i=1;i<=NF;i++) if($i~/^\//) print $i} END{exit bad}' | sort -u |
   while IFS= read -r lib; do cp -L --parents -- "$lib" rootfs; done
  mkdir -p rootfs/usr/local/bin rootfs/tmp
  chmod 1777 rootfs/tmp
  touch rootfs/usr/local/bin/node
  tar -C rootfs -cf - . | docker import - wlc-node:local
  chown -R 1000:1000 project
fi
echo 'stage: build Vite in Docker'
# No host namespace, external network, Docker socket or arbitrary mounts.
docker run --rm --pull never --network none --user 1000:1000 \
  --mount type=bind,source=/tmp/wlc-docker-lab/fixture/project,target=/work \
  --mount type=bind,source=/tmp/wlc-docker-lab/fixture/node/bin/node,target=/usr/local/bin/node,readonly \
  --workdir /work --env NODE_ENV=production wlc-node:local \
  /usr/local/bin/node node_modules/vite/bin/vite.js build --config vite.preview.mjs --emptyOutDir
echo VITE_BUILD_IN_DOCKER_OK
