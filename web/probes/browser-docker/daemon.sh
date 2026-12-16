#!/bin/sh
set -eu
base=/tmp/wlc-docker-lab/engine
export PATH="$base/usr/bin:$base/usr/sbin:/usr/sbin:/usr/bin:/bin"
export LD_LIBRARY_PATH="$base/usr/lib/aarch64-linux-gnu"
exec "$base/usr/sbin/dockerd" --config-file /run/wlc-docker.json
