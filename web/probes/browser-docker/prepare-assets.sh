#!/bin/bash
# Optional experiment only. Uses local host networking, never Debian guest networking.
set -euo pipefail
lock=$1
out=$2
temp=$(mktemp -d)
# The tested Debian 13.7 registry remained available on the primary archive.
# When a pinned build is superseded, use Debian's immutable archive instead.
archive=${WLC_DEBIAN_ARCHIVE:-https://deb.debian.org/debian}
case "$archive" in
  https://deb.debian.org/debian|https://snapshot.debian.org/archive/debian/*) ;;
  *) echo "Unsupported Debian mirror" >&2; exit 2 ;;
esac
trap 'rm -rf -- "$temp"' EXIT
mkdir -p "$temp/debs" "$temp/root"
while read -r sha path; do
  [[ "$sha" =~ ^[0-9a-f]{64}$ && "$path" =~ ^pool/main/ && "$path" != *..* ]] || exit 3
  file="$temp/debs/${path##*/}"
  curl --proto '=https' -fsSL --retry 2 --max-time 120 "$archive/$path" -o "$file"
  printf '%s  %s\n' "$sha" "$file" | sha256sum --check
  dpkg-deb -x "$file" "$temp/root"
done < "$lock"
tar -czf "$out" -C "$temp/root" usr/bin usr/sbin usr/lib/aarch64-linux-gnu
