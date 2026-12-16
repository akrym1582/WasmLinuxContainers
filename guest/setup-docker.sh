#!/bin/sh
# Run as Debian's ordinary user. The bundled Docker shim invokes sudo itself.
set -eu
export DEBIAN_FRONTEND=noninteractive LC_ALL=C
unset DOCKER_CONTEXT DOCKER_HOST DOCKER_TLS_VERIFY DOCKER_CERT_PATH
fail() { printf 'Docker setup failed: %s\n' "$*" >&2; exit 1; }

mountpoint -q /data && grep -qx 'upper=data' /run/kw-base ||
    fail 'The persistent data disk is not mounted. Check the boot log.'
[ -x /usr/local/bin/docker ] || fail 'The Debian image is missing the unkernel Docker shim.'

if [ ! -x /usr/bin/docker ] || [ ! -x /usr/sbin/dockerd ] || [ ! -x /usr/bin/crun ]; then
    free_kib=$(df -Pk /data | awk 'NR == 2 {print $4}')
    [ "${free_kib:-0}" -ge 2097152 ] ||
        fail 'Allow at least 2 GiB of free space on the guest data disk before installing.'
    printf '%s\n' 'Docker: checking Debian package access...'
    timeout 15 getent ahostsv4 deb.debian.org >/dev/null ||
        fail 'Debian DNS is unavailable (deb.debian.org). Check the approved network; retry the command after sudo poweroff.'
    timeout 180 sudo -n apt-get -o Acquire::Retries=0 -o Acquire::http::Timeout=15 \
        -o Acquire::https::Timeout=15 -o APT::Update::Error-Mode=any update ||
        fail 'Debian apt update failed. Check guest network access and the apt output above.'
fi

printf '%s\n' 'Docker: preparing the guest engine (first install may take several minutes)...'
version=$(timeout 600 /usr/local/bin/docker --host unix:///run/docker.sock version --format '{{.Server.Version}}') ||
    fail 'The local Docker server did not answer. Check the install output and /var/log/docker.log.'
case "$version" in
    [0-9]*) printf 'Docker ready: server %s\n' "$version" ;;
    *) fail 'The local Docker server returned no version.' ;;
esac
