# Rebuild the local corresponding-source audit archives

This recipe is **audit only**. It neither authorizes redistribution nor publishes anything. The two `wlc-audit-*.tar.gz` files deliberately have different names from public release assets. Do not copy the audit inventory to `release/browser-source-inputs.json` or create a redistribution approval just because these checks pass.

## Rebuild or verify independently

Use Linux with Python 3.11+, GNU tar, gzip, and curl (curl is needed only to obtain originals). Use the exact checked-in manifests at the source audit commit. The current inventories cover 389 Debian originals, including the packaged Git runtime, and 507 other originals. The other inventory includes the exact first-party license successor archives for base-encode and seahash; these supplement rather than replace the locked crate sources. Each expected member has its exact archive path, size, SHA-256 and HTTPS origin. The tar order, permissions, timestamps, uid/gid, and gzip headers are normalized. Two builds with differing local file metadata should yield identical archives with the same GNU tar/gzip toolchain.

```sh
python3 scripts/audit-source-archives.py fetch --inputs /path/to/source-originals
python3 scripts/audit-source-archives.py pack --inputs /path/to/source-originals --archives /path/to/audit-archives
python3 scripts/audit-source-archives.py verify --archives /path/to/audit-archives
sha256sum /path/to/audit-archives/wlc-audit-*-sources.tar.gz
```

To rebuild offline, copy the verified originals from a prior run into the matching `source-originals/debian` and `source-originals/other` trees. The two trees are validated as exact sets before packing; the independent `verify` command needs neither tree nor network. Do not add notes, arbitrary downloads or generated files to either input tree. A changed remote download, stale cache, failed hash, duplicate entry or missing file stops the build. Any mirror substitution needs explicit review against the same expected bytes.

The Debian manifest distinguishes installed guest packages from the Docker engine probe binaries and preserves each `.dsc`, upstream source, Debian patch archive and signature file. The other manifest distinguishes software, pinned native Cargo registry originals, deduplicated exact upstream snapshots for original notices, and third-party runtime sources. Host-only compilers and tools referenced by upstream build instructions are not represented as redistributed package components. The checked-in manifests describe this baseline, **not** a final archive for a later feature commit.

## Incorporate Git or later payload changes

Inspect the actual proposed VSIX and guest contents first. If Git arrives solely by network at runtime, do not add the fetched package to a redistributed VSIX source inventory just for that feature; record the observed runtime acquisition separately. If a Git ELF or Debian binary is bundled, collect its exact binary architecture/version, source and source version from dpkg metadata, including binNMU suffix distinctions. Map each additional source to authenticated package indexes at the exact snapshot, preserve every matching member of the source descriptor, and verify all SHA-256s and notices. Regenerate the reviewed Debian manifest with the new scope (the audit script accepts `--debian-inventory`) and re-run both archive builds. Do not remove scope entries from the base image.

The original Debian image and native notices still need an exact coverage review; see [the combined browser audit](browser-linked-notices.md), [native starter sources](react-native-sources.md), [Debian inputs](debian-sources.md), and [unkernel build recipes](unkernel-sources.md). Four native Rust dependency notice cases and the attribution review for the discovered seahash permission text remain open; an independent Debian attribution is not an original upstream notice. Host runtime/graphics linkage, approved exact end-user build instructions, final asset hashes, and protected reviewer configuration must be reviewed separately. An audit archive's hash does not attest that an upstream binary was rebuilt byte-for-byte or that the archive is sufficient to distribute it.

## Host recipe input receipts

These were downloaded and hashed for recipe verification; they are not automatically added to the corresponding-source archive. Distinguish the host tool itself from runtime code or headers incorporated into a shipped binary.

| Host input                                         | Exact recipe/source identifier                                                                                                                                                                      | Observed original SHA-256                                          |
| -------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------ |
| Kernel LLVM, separate from Emscripten LLVM         | [`ca7933e47d3a3451d81e72ac174dcb5aa28b59d1`](https://github.com/llvm/llvm-project/commit/ca7933e47d3a3451d81e72ac174dcb5aa28b59d1); also identified in the shipped kernel WASM's producers metadata | `9dd0aba32a0c2b9e8e808e9b67502cc977f22220f67268bbfd937fa07e5ee6ce` |
| Kernel Binaryen, separate from Emscripten Binaryen | [version 133](https://github.com/WebAssembly/binaryen/tree/version_133)                                                                                                                             | `2f3e3d9edc56751499571da073a8a81943ca3fcbc08a945d2c619a7a1d4eb88b` |
| Zig compiler used for unkernel guest and wlandr    | [0.16.0](https://ziglang.org/download/0.16.0/zig-0.16.0.tar.xz); follow the upstream recipe's guest target and optimization ABI                                                                     | `43186959edc87d5c7a1be7b7d2a25efffd22ce5807c7af99067f86f99641bfdf` |
| EROFS image host tools                             | [1.9.4](https://github.com/erofs/erofs-utils/tree/v1.9.4)                                                                                                                                           | `7d135aa2550326a5acf20f53c518aea5a8900015ce50700044e40f818c31dd80` |
| LZ4 image host dependency                          | [1.10.0](https://github.com/lz4/lz4/releases/tag/v1.10.0)                                                                                                                                           | `537512904744b35e232912055ccf8ec66d768639ff3abe5788d90d792ec5f48b` |
| Zstandard image host dependency                    | [1.5.7](https://github.com/facebook/zstd/releases/tag/v1.5.7)                                                                                                                                       | `eb33e51f49a15e023950cd7825ca74a4a2b43db8354825ac24fc1b7ee09e6fa3` |

Verified recipe mapping is not a proven rebuild: the exact hosted Rust compiler for the stripped Naga and Lightning CSS outputs is not established. Rolldown embeds the exact Rust 1.100.1 compiler identity. A publisher should retain exact upstream release build instructions and make the two matching source downloads and final unpack/build notes visible beside the binary.

## Local replay results

The pre-Git, pre-successor baseline (375 Debian and 505 other originals) was packed twice independently with GNU tar 1.35 and gzip 1.13, compared byte-for-byte, and read back with the independent archive verifier. These are audit outputs, not public release asset hashes.

| Archive                           | Pinned originals |       Bytes | SHA-256                                                            |
| --------------------------------- | ---------------: | ----------: | ------------------------------------------------------------------ |
| `wlc-audit-debian-sources.tar.gz` |              375 | 456,398,436 | `b48244b5435aa51667779b2a608f237643e35e374371eefa5ba37d285451851a` |
| `wlc-audit-other-sources.tar.gz`  |              505 | 719,203,445 | `3074ba0e48d1761cae30fe0638ca32e712da6e8605999f220b50eaca9f239288` |

The verified Git-inclusive Debian inventory has 389 originals (+14), and the baseline other inventory adds two original notice successor archives. An approved source commit, final VSIX contents and release asset hashes must still be reviewed together.
