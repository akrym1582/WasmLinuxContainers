#!/bin/sh
set -eu
base=/tmp/wlc-docker-lab/engine
export DOCKER_HOST=unix:///run/wlc-docker.sock
export PATH="$base/usr/bin:$base/usr/sbin:/usr/sbin:/usr/bin:/bin"
export LD_LIBRARY_PATH="$base/usr/lib/aarch64-linux-gnu"
if ! timeout 90 sh -c 'until v=$(docker version --format "{{.Server.Version}}" 2>/dev/null) && test -n "$v"; do sleep 1; done; printf "DOCKER_SERVER=%s\n" "$v"'; then
  echo Docker daemon did not start >&2; exit 22
fi
echo 'stage: image'
mkdir -p /tmp/wlc-docker-lab/fixture/rootfs/bin
cp "$base/usr/bin/busybox" /tmp/wlc-docker-lab/fixture/rootfs/bin/
ln -sf busybox /tmp/wlc-docker-lab/fixture/rootfs/bin/sh
tar -C /tmp/wlc-docker-lab/fixture/rootfs -cf - . | docker import - wlc-smoke:local
echo 'stage: container'
docker run --rm --pull never --network none wlc-smoke:local /bin/busybox sh -c '/bin/busybox uname -m && echo DOCKER_CONTAINER_OK'
