#!/usr/bin/env bash
set -euo pipefail

tag=${1:?tag required}
artifact=${2:?VSIX path required}
name=${artifact##*/}
: "${GH_REPO:?repository required}"
[[ "$tag" =~ ^v[0-9]+\.[0-9]+\.[0-9]+$ ]]
[[ "$name" == "wasm-linux-containers-${tag#v}.vsix" ]]
[[ -s "$artifact" ]]
digest="sha256:$(sha256sum "$artifact" | cut -d' ' -f1)"

lookup() {
  gh api --paginate --slurp "repos/$GH_REPO/releases?per_page=100" |
    jq -c --arg tag "$tag" '[.[][] | select(.tag_name == $tag)] | if length <= 1 then .[0] else error("multiple releases with the same tag") end'
}
asset_for() {
  jq -c --arg name "$name" '[.assets[] | select(.name == $name)] | if length <= 1 then .[0] else error("multiple VSIX assets with the same name") end' <<< "$release"
}
verify_asset() {
  if [[ "$(jq -r '.state' <<< "$asset")" != "uploaded" ||
        "$(jq -r '.digest' <<< "$asset")" != "$digest" ]]; then
    echo "Existing asset $name is incomplete or differs. Inspect the release; not replacing it automatically." >&2
    return 1
  fi
}
release=$(lookup)
if [[ "$release" == null ]]; then
  gh release create "$tag" --draft --verify-tag --generate-notes --title "$tag"
  release=$(lookup)
fi
[[ "$release" != null ]]
asset=$(asset_for)
if [[ "$asset" == null ]]; then
  gh release upload "$tag" "$artifact"
  release=$(lookup)
  asset=$(asset_for)
fi
verify_asset
if [[ "$(jq -r '.draft' <<< "$release")" == true ]]; then
  gh release edit "$tag" --draft=false
fi
release=$(lookup)
[[ "$(jq -r '.draft' <<< "$release")" == false ]]
asset=$(asset_for)
verify_asset
printf 'Published %s with verified asset %s\n' "$tag" "$name"
