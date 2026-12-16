set -eu
cd /work
uname -m
grep '^VERSION_ID=' /etc/os-release
test "$(od -An -tx1 input | tr -d ' \n')" = 6f6b0d0a
test ! -e /work/private
if test "$1" = first; then
  test ! -e "$HOME/.wlc"
  echo persisted > "$HOME/.wlc"
  echo guest-ok > temp
  mv temp result
  touch delete-me
  rm delete-me
  stat -c '%a %u %g' result
  command -v nc || command -v python3 || command -v busybox || true
else
  test "$(cat "$HOME/.wlc")" = persisted
  if touch readonly-test; then exit 1; fi
fi
echo "PASS-$1"
sync
