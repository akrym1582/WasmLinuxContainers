#!/bin/bash
set -euo pipefail
echo "WLC stage dns"
getent hosts deb.debian.org >/dev/null
echo "WLC stage openssh"
sudo apt-get -o APT::Update::Error-Mode=any update
sudo env DEBIAN_FRONTEND=noninteractive apt-get install -y openssh-server
sudo mkdir -p /run/sshd
umask 077
if [[ ! -f "$HOME/wlc_host" ]]; then
  ssh-keygen -q -t ed25519 -N '' -f "$HOME/wlc_host"
fi
if [[ ${1:-} == manual ]]; then
  read -r -p "Paste client Ed25519 public key: " public_key
  [[ "$public_key" == ssh-ed25519\ * ]]
  printf '%s\n' "$public_key" > "$HOME/wlc_keys"
else
  install -m 600 /work/client.pub "$HOME/wlc_keys"
fi
ssh-keygen -lf "$HOME/wlc_keys"
cat > "$HOME/wlc_sshd" <<CONFIG
HostKey $HOME/wlc_host
PidFile $HOME/wlc.pid
ListenAddress 127.0.0.1
Port 2222
AllowUsers user
AuthorizedKeysFile $HOME/wlc_keys
UsePAM yes
AuthenticationMethods publickey
PasswordAuthentication no
KbdInteractiveAuthentication no
PermitRootLogin no
AllowTcpForwarding local
Subsystem sftp internal-sftp
CONFIG
if [[ ${1:-} == manual ]]; then
  ssh-keygen -lf "$HOME/wlc_host.pub"
  exec sudo /usr/sbin/sshd -D -e -f "$HOME/wlc_sshd"
fi
sudo /usr/sbin/sshd -f "$HOME/wlc_sshd"
cp "$HOME/wlc_host.pub" /work/host.pub
echo "WLC stage listening"
for i in {1..90}; do
  if test -e /work/verified; then
    echo "WLC passed ssh"
    exit 0
  fi
  sleep 1
done
exit 1
