#!/bin/sh
set -eu
export DOCKER_HOST=unix:///run/wlc-docker.sock
echo 'stage: extract immutable binaries'
mkdir -p /tmp/wlc-docker-lab/engine
tar -xzf /wlc-assets/docker-debian-arm64.tgz -C /tmp/wlc-docker-lab/engine
base=/tmp/wlc-docker-lab/engine
export PATH="$base/usr/bin:$base/usr/sbin:/usr/sbin:/usr/bin:/bin"
export LD_LIBRARY_PATH="$base/usr/lib/aarch64-linux-gnu"
cat /usr/local/libexec/kw-docker-runtime
[ ! -e /usr/bin/crun ] || exit 21
ln -s "$base/usr/bin/crun" /usr/bin/crun
cat >/run/wlc-docker.json <<'JSON'
{
 "data-root": "/tmp/wlc-docker-lab/docker",
 "exec-root": "/run/wlc-docker",
 "pidfile": "/run/wlc-docker.pid",
 "hosts": ["unix:///run/wlc-docker.sock"],
 "bridge": "none",
 "iptables": false,
 "ip6tables": false,
 "ip-forward": false,
 "ip-masq": false,
 "storage-driver": "overlay2",
 "default-cgroupns-mode": "host",
 "default-runtime": "kw-crun",
 "runtimes": {"kw-crun":{"path":"/usr/local/libexec/kw-docker-runtime"}}
}
JSON
ldd "$base/usr/bin/crun"
"$base/usr/sbin/dockerd" --version
