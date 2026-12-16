#!/bin/sh
# Run only in the disposable Chromium Debian VM.
set -eu
export PATH="/tmp/wlc-docker-lab/engine/usr/bin:/tmp/wlc-docker-lab/engine/usr/sbin:/usr/sbin:/usr/bin:/bin"
export LD_LIBRARY_PATH=/tmp/wlc-docker-lab/engine/usr/lib/aarch64-linux-gnu
export DOCKER_HOST=unix:///run/wlc-docker.sock
if ! timeout 90 sh -c 'until v=$(docker version --format "{{.Server.Version}}" 2>/dev/null) && test -n "$v"; do sleep 1; done; printf "DOCKER_SERVER=%s\n" "$v"'; then
  echo Docker daemon did not start >&2; exit 22
fi
ref=$1
digest=${ref##*@}
if docker image inspect "$ref" >/dev/null 2>&1; then
  echo "This disposable guest unexpectedly already has the Hub image" >&2
  exit 23
fi
echo 'Docker Hub: pulling official BusyBox ARM64'
timeout 180 docker pull --platform linux/arm64 "$ref"
test "$(docker image inspect --format '{{.Os}}/{{.Architecture}}' "$ref")" = linux/arm64
docker image inspect --format '{{range .RepoDigests}}{{println .}}{{end}}' "$ref" | grep -F "$digest"
result=$(timeout 30 docker run --rm --pull never --network none "$ref" /bin/busybox uname -m)
test "$result" = aarch64
printf 'DOCKER_HUB_ARM64_PULL_RUN_OK %s\n' "$result"
