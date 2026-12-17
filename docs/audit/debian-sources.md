# Debian material source audit

This is a reproducible inventory, not a release approval. It covers the pinned Debian guest and the Debian packages repacked into the browser Docker engine and Git runtime. It does not cover unkernel/WASM, [programs added outside dpkg](debian-image-non-dpkg.md), Node.js/npm, or browser dependencies.

The guest's `/var/lib/dpkg/status` contains **151 installed binary packages**, mapping to **106 source package/version pairs**. The Docker engine's seven binary packages map to **six source package/version pairs**. The 11 Git binary packages map to six source versions, two already present in the guest inventory. All 116 unique source versions are present in the exact Debian snapshot dated 2026-11-16. See the [source inventory](debian-sources.json) for archive paths, file sizes, and SHA-256 values. The inventory lists 389 original Debian source files, totaling 467,369,332 bytes (about 446 MiB).

The archive metadata is pinned against the [unkernel Debian image inputs](https://github.com/pithings/unkernel/blob/v0.3.0-261211-8c60aa6/guest/distro/debian/pins.sh). The generator checks the guest image hash, reads the installed source identities, checks the Docker and Git archive pins, and checks each `Sources.xz` against the SHA-256 from the hash-pinned `InRelease`. The snapshot timestamp, package name, and exact source version are all part of the result, including Debian version epochs and source versions that differ from binary rebuild versions.

## Regenerate

After preparing `web/public/debian.erofs` and the browser Docker and Git assets using the [browser build guide](../../web/README.md#package-the-browser-workspace-as-a-vsix), use Linux with Python 3.11+, curl, dpkg-query, and dump.erofs (tested with erofs-utils 1.8.6):

```sh
python3 scripts/audit-debian-sources.py inventory \
  --erofs web/public/debian.erofs \
  --docker-notices web/public/devcontainer/notices/packages.tsv \
  --git-notices web/public/git-runtime/notices/packages.tsv \
  --cache /tmp/wlc-debian-indexes \
  --output /tmp/wlc-debian-sources.json
cmp docs/audit/debian-sources.json /tmp/wlc-debian-sources.json
```

## Retrieve and check exact sources

```sh
python3 scripts/audit-debian-sources.py fetch \
  --inventory docs/audit/debian-sources.json \
  --output /tmp/wlc-debian-sources
```

The command tries the pinned snapshot first. If a download fails or the bytes do not match, it retries the same archive path at `https://deb.debian.org`. Both downloads use the inventory size limit. Only a file matching the exact size and SHA-256 is saved at its archive-relative path. It never uploads or publishes anything. The audit verified the original 375 files plus 14 additional files for the four new Git-related source versions. Keep this source set separate from the VSIX. Before a public binary release, review how to make the complete corresponding source available, including the separate non-Debian components, and verify access to the exact release files. The [distribution checklist](../distribution.md) tracks the remaining requirements.
