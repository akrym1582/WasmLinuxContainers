#!/bin/bash
set -euo pipefail
echo "WLC stage disk"
test "$(df -Pk / | awk 'NR==2 {print $4}')" -gt 2097152
echo "WLC stage dns"
getent hosts deb.debian.org >/dev/null
echo "WLC stage apt"
sudo apt-get -o APT::Update::Error-Mode=any update
echo "WLC stage setup"
docker version >/dev/null 2>&1 || test -x /usr/sbin/dockerd
echo "WLC stage daemon"
for attempt in {1..10}; do
  if docker version --format '{{.Server.Version}}' | grep -Eq '^[0-9]'; then break; fi
  sleep 2
done
docker version --format '{{.Server.Version}}' | grep -Eq '^[0-9]'
echo "WLC stage busybox-pull"
docker pull busybox
echo "WLC stage busybox-run"
test "$(docker run --rm busybox echo docker-ok)" = docker-ok
echo "WLC stage nginx-pull"
docker pull nginx:alpine
echo "WLC stage nginx-run"
docker run --name wlc-nginx --rm -d -p 8080:80 nginx:alpine
trap 'docker stop wlc-nginx' EXIT
echo "WLC stage http"
for i in {1..90}; do
  if test -e /work/http-ok; then
    echo "WLC passed docker"
    exit 0
  fi
  sleep 1
done
exit 1
