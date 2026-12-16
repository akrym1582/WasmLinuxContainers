#!/bin/bash
# Build the offline Git supplement for the pinned Debian ARM64 guest.
set -euo pipefail
cd -- "$(dirname -- "$0")/.."
temp=$(mktemp -d)
trap 'rm -rf -- "$temp"' EXIT
archive=${WLC_DEBIAN_ARCHIVE:-https://deb.debian.org/debian}
case "$archive" in
  https://deb.debian.org/debian|https://snapshot.debian.org/archive/debian/*) ;;
  *) echo "Unsupported Debian archive URL" >&2; exit 2 ;;
esac
mkdir -p "$temp/debs" "$temp/root" "$temp/out/notices"
printf 'package\tversion\tarchitecture\tsource\tsource_version\tdeb_sha256\tdeb_path\tcopyright_sha256\n' > "$temp/out/notices/packages.tsv"
while IFS=$'\t' read -r package version arch hash path; do
  [[ "$package" =~ ^[a-z0-9][a-z0-9+.-]*$ && -n "$version" && "$arch" =~ ^(arm64|all)$ ]]
  [[ "$hash" =~ ^[0-9a-f]{64}$ && "$path" =~ ^pool/main/[a-z0-9]+/[a-z0-9+.-]+/[a-zA-Z0-9+._~%-]+\.deb$ && "$path" != *..* ]]
  file="$temp/debs/${path##*/}"
  [[ ! -e "$file" ]]
  curl --proto '=https' -fsSL --retry 2 --max-time 120 "$archive/$path" -o "$file"
  printf '%s  %s\n' "$hash" "$file" | sha256sum --check
  [[ "$(dpkg-deb -f "$file" Package)" == "$package" ]]
  [[ "$(dpkg-deb -f "$file" Version)" == "$version" ]]
  [[ "$(dpkg-deb -f "$file" Architecture)" == "$arch" ]]
  dpkg-deb -x "$file" "$temp/root"
done < git-debs.lock

source_re='^([a-z0-9][a-z0-9+.-]*)([[:space:]]+\(([^()[:space:]]+)\))?$'
while IFS=$'\t' read -r package version arch hash path; do
  field=$(dpkg-deb -f "$temp/debs/${path##*/}" Source)
  [[ "${field:-$package}" =~ $source_re ]]
  source=${BASH_REMATCH[1]}
  source_version=${BASH_REMATCH[3]:-$version}
  notice=$(realpath -e -- "$temp/root/usr/share/doc/$package/copyright")
  [[ "$notice" == "$temp/root/usr/share/doc/"* && -f "$notice" && -s "$notice" ]]
  target="$temp/out/notices/$package.copyright"
  cp -- "$notice" "$target"
  notice_hash=$(sha256sum "$target" | cut -d' ' -f1)
  printf '%s\t%s\t%s\t%s\t%s\t%s\t%s\t%s\n' \
    "$package" "$version" "$arch" "$source" "$source_version" "$hash" "$path" "$notice_hash" >> "$temp/out/notices/packages.tsv"
done < git-debs.lock
LC_ALL=C tar --format=gnu --sort=name --mtime=@0 --owner=0 --group=0 --numeric-owner \
  -czf "$temp/out/packages.tgz" -C "$temp/debs" .
read -r sha _ < <(sha256sum "$temp/out/packages.tgz")
printf '{"format":"wlc-debian-git-v1","size":%s,"sha256":"%s"}\n' "$(wc -c < "$temp/out/packages.tgz")" "$sha" > "$temp/out/runtime.json"

# No generated packages are committed, and only a complete staged directory appears.
mkdir -p public
stage=$(mktemp -d public/.git-runtime-XXXXXX)
trap 'rm -rf -- "$temp" "$stage"' EXIT
cp -a "$temp/out/." "$stage/"
rm -rf -- public/git-runtime
mv -- "$stage" public/git-runtime
