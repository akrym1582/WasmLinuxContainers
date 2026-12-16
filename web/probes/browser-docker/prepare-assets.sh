#!/bin/bash
# Optional experiment only. Uses local host networking, never Debian guest networking.
set -euo pipefail
lock=$1
out=$2
notices=${3:-}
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

if [[ -n "$notices" ]]; then
  mkdir -- "$notices"
  printf 'package\tversion\tarchitecture\tsource\tsource_version\tdeb_sha256\tdeb_path\tcopyright_sha256\n' > "$notices/packages.tsv"
  source_re='^([a-z0-9][a-z0-9+.-]*)([[:space:]]+\(([^()[:space:]]+)\))?$'
  while read -r sha path; do
    file="$temp/debs/${path##*/}"
    package=$(dpkg-deb -f "$file" Package)
    version=$(dpkg-deb -f "$file" Version)
    arch=$(dpkg-deb -f "$file" Architecture)
    source_field=$(dpkg-deb -f "$file" Source)
    [[ "$package" =~ ^[a-z0-9][a-z0-9+.-]*$ && "$arch" == arm64 && -n "$version" ]]
    [[ "${source_field:-$package}" =~ $source_re ]]
    source=${BASH_REMATCH[1]}
    source_version=${BASH_REMATCH[3]:-$version}
    notice=$(realpath -e -- "$temp/root/usr/share/doc/$package/copyright")
    [[ "$notice" == "$temp/root/usr/share/doc/"* && -f "$notice" && -s "$notice" ]]
    target="$notices/$package.copyright"
    [[ ! -e "$target" ]]
    cp -- "$notice" "$target"
    notice_sha=$(sha256sum "$target" | cut -d' ' -f1)
    printf '%s\t%s\t%s\t%s\t%s\t%s\t%s\t%s\n' \
      "$package" "$version" "$arch" "$source" "$source_version" "$sha" "$path" "$notice_sha" >> "$notices/packages.tsv"
  done < "$lock"
fi

LC_ALL=C tar --format=gnu --sort=name --mtime=@0 --owner=0 --group=0 --numeric-owner \
  -czf "$out" -C "$temp/root" usr/bin usr/sbin usr/lib/aarch64-linux-gnu
