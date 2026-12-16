# Debian material source audit

This is a reproducible inventory, not a release approval. It covers the pinned Debian guest and the Debian packages repacked into the browser Docker engine. It does not cover unkernel/WASM, [programs added outside dpkg](debian-image-non-dpkg.md), Node.js/npm, or browser dependencies.

The guest's `/var/lib/dpkg/status` contains **151 installed binary packages**, mapping to **106 source package/version pairs**. The Docker engine's seven binary packages map to **six source package/version pairs**. All 112 unique source versions are present in the exact Debian snapshot dated 2026-11-16. See the [source inventory](debian-sources.json) for archive paths, file sizes, and SHA-256 values. The inventory lists 375 original Debian source files, totaling 456,993,475 bytes (about 436 MiB).

The archive metadata is pinned against the [unkernel Debian image inputs](https://github.com/pithings/unkernel/blob/v0.3.0-261211-8c60aa6/guest/distro/debian/pins.sh). The generator checks the guest image hash, reads the installed source identities, checks the Docker archive pins, and checks each `Sources.xz` against the SHA-256 from the hash-pinned `InRelease`. The snapshot timestamp, package name, and exact source version are all part of the result, including Debian version epochs and source versions that differ from binary rebuild versions.

## Regenerate

After preparing `web/public/debian.erofs` and the browser Docker assets using the [browser build guide](../../web/README.md#package-the-browser-workspace-as-a-vsix), use Linux with Python 3.11+, curl, dpkg-query, and dump.erofs (tested with erofs-utils 1.8.6):

```sh
python3 scripts/audit-debian-sources.py inventory \
  --erofs web/public/debian.erofs \
  --docker-notices web/public/devcontainer/notices/packages.tsv \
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

The command saves each original file at its archive-relative path and checks its size and SHA-256. It never uploads or publishes anything. The audit retrieved and verified all 375 files against the inventory. Keep this source set separate from the VSIX. Before a public binary release, review how to make the complete corresponding source available, including the separate non-Debian components, and verify access to the exact release files. The [distribution checklist](../distribution.md) tracks the remaining requirements.
