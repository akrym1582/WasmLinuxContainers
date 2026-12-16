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
    test -e /etc/ssh/sshd_not_to_be_run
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
# Do not replace an administrator's OpenSSH installation or service policy.
if dpkg-query -W openssh-server >/dev/null 2>&1 ||
   [[ -e /etc/ssh/sshd_config || -e /etc/ssh/sshd_not_to_be_run ||
      -L /etc/ssh/sshd_config || -L /etc/ssh/sshd_not_to_be_run ||
      -e /usr/sbin/policy-rc.d || -L /usr/sbin/policy-rc.d ]]; then
  echo 'SSH is only set up in a fresh test guest; existing configuration was not replaced.' >&2
  exit 1
fi
install -d -m 755 /etc/ssh
# Debian's SysV SSH script honors this marker; leave it for the disposable
# guest's lifetime, including if package installation is interrupted.
( set -o noclobber; : > /etc/ssh/sshd_not_to_be_run )
(
  umask 022
  set -o noclobber
  cat > /usr/sbin/policy-rc.d <<'POLICY'
#!/bin/sh
case "$1" in
  ssh|sshd|ssh.service|sshd.service|ssh.socket) exit 101 ;;
esac
exit 0
POLICY
)
cleanup() {
  # On a partial package install, keep the persistent SSH startup mask.
  rm -f /usr/sbin/policy-rc.d
}
trap cleanup EXIT
chmod 755 /usr/sbin/policy-rc.d
DEBIAN_FRONTEND=noninteractive apt-get install -y openssh-server
update-rc.d ssh disable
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
