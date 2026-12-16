#!/bin/bash
set -euo pipefail
trap 'echo "WLC stage ssh-failed-line-$LINENO"' ERR

assert_stock_ssh_off() {
  local listeners
  listeners=$(ss -H -ltn 'sport = :22')
  if [[ -n "$listeners" ]] || compgen -G '/etc/rc[2-5].d/S*ssh' > /dev/null; then
    echo 'Stock SSH must not listen on port 22 or be enabled for boot.' >&2
    return 1
  fi
}

case ${1:-} in
  restart)
    test ! -e /etc/init.d/ssh
    test -x /etc/ssh/wlc-disabled-ssh-init
    assert_stock_ssh_off
    if pgrep -x sshd >/dev/null; then exit 1; fi
    echo "WLC passed ssh-restart"
    exit ;;
  manual)
    if mountpoint -q /data; then
      echo 'Use a disposable guest: start Linux without a persistent disk.' >&2
      exit 1
    fi ;;
  ssh) ;; # The automated probe owns a fresh, disposable disk.
  *) exit 2 ;;
esac

assert_stock_ssh_off
echo "WLC stage dns"
getent hosts deb.debian.org >/dev/null
echo "WLC stage openssh"
sudo apt-get -o APT::Update::Error-Mode=any update
sudo -n bash -se <<'INSTALL'
set -euo pipefail
# Only this Debian SysV fixture is supported. Do not reconfigure an existing
# SSH daemon or modify an administrator's service-start policy.
if [[ -d /run/systemd/system ]]; then
  echo 'This test requires the Debian SysV guest, not systemd.' >&2
  exit 1
fi
for existing in /usr/sbin/sshd /etc/init.d/ssh /etc/ssh/sshd_config \
  /etc/ssh/wlc-disabled-ssh-init; do
  if [[ -e "$existing" || -L "$existing" ]]; then
    echo "Existing SSH file left untouched: $existing" >&2
    exit 1
  fi
done
install -d -m 755 /etc/ssh
# The package postinstall only registers/starts the SysV service if its
# init script is executable at /etc/init.d/ssh. Divert it before apt runs,
# so the fixture never installs the default boot entry or starts port 22.
dpkg-divert --local --add --rename \
  --divert /etc/ssh/wlc-disabled-ssh-init /etc/init.d/ssh
DEBIAN_FRONTEND=noninteractive apt-get install -y openssh-server
test ! -e /etc/init.d/ssh
test -x /etc/ssh/wlc-disabled-ssh-init
INSTALL
assert_stock_ssh_off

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
assert_stock_ssh_off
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
