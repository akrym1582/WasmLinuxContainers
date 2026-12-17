# Linked browser dependencies: notice audit

This is evidence for review, not approval to distribute the VSIX. It does not establish that every byte of the browser bundle can yet be redistributed.

## Originals now packaged

The combined VSIX includes the exact Emscripten, musl, compiler-rt, virglrenderer and Vulkan-Headers texts under `out/browser-web/licenses/runtime/`. The index beside them records each source archive, SHA-256, original path, and original text hash. These are copies, not license grants by this project. The Vite build output includes its module-preload polyfill; its original notice is copied from the locked Vite 8.4.4 package, alongside the previously copied original xterm notices. The package verifier checks actual ZIP entries and hashes.

The Emscripten DEPS file additionally pins LLVM `5f47feeedda059f88c30ca6f11109faa5ce5428c` (download SHA-256 `744178fda5dcae4154db63c4f90e81bf5613504e340b4f8dc81ee64e40c12d7a`) and Binaryen `a631c1445ced72a905b3303b26f148fc706647dd` (download SHA-256 `f18112c782f2ab4a596afcaf2208a22732a07983bb59d19d391bbb463149c1ca`). This verifies source snapshots, not which toolchain objects or code are in the published WASM binaries.

## Historical evidence for the removed starter

The ARM64 React/Vite starter is not bundled in the 0.0.2 candidate. The original notice findings for its linked crate sources are kept below as historical evidence, not a list of shipped components.

## ARM64 native starter bindings

Use the exact Rolldown and Lightning CSS commits in the [source-input draft](browser-source-inputs-draft.json). The locked Cargo graph was evaluated for `aarch64-unknown-linux-gnu` with Cargo 1.100.1, native `rolldown_binding` default features (including mimalloc), and native `lightningcss_node` with the package enabling `lightningcss-napi` bundler/visitor support. Both normal and build edges were examined; a second pass excluded build-only and proc-macro edges. This is conservative target-graph evidence, not a binary link map or a reproducible rebuild. Lightning CSS specifies Rust 1.92; the graph was computed with the newer toolchain and the committed lock.

| Binding       | Normal + build graph | Conservative normal without proc macro | External registry/Git |
| ------------- | -------------------: | -------------------------------------: | --------------------: |
| Rolldown      |                  289 |                                    258 |                   240 |
| Lightning CSS |                  103 |                                     71 |                    96 |

The downloaded registry originals match their Cargo.lock checksums. For packages without separate notice files in those originals, exact source repositories/commits from `.cargo_vcs_info.json` were deduplicated and 21 snapshots verified (including the exact patched Git parking_lot). Original notice files were found for 42 of the 48 reviewed cases before checking exact downstream Git history. Two of the six remaining have now been matched to original first-party license files added immediately after the exact locked source commits (see below). Four still lack a matching original standalone file. All occur in the normal target graph:

- Rolldown: `rolldown-notify-napi@0.0.3`, `typedmap@0.6.0`.
- Lightning CSS: `parcel_sourcemap@2.1.1`, `serde-detach@0.0.1`.

A crate's SPDX declaration, or a notice for a sibling crate, does not by itself establish the applicable original text. The [Debian review of rust-parcel-sourcemap](https://dfsg-new-queue.debian.org/reviews/rust-parcel-sourcemap) is independent evidence for the matching upstream version, not an original upstream file. Source archives and notices for linked native crates still need to be completed and checked against the exact distribution outputs.

### Additional upstream declarations and canonical text

The VSIX stages [exact upstream declaration pointers](../../web/licenses/rust-linked-notices.md) for typedmap, rolldown-notify-napi, parcel_sourcemap, and serde-detach. The canonical Apache-2.0 and MPL-2.0 texts are kept in the indexed notice directory and are not described as standalone license files found in the crate archives. The existing exact seahash permission text remains unchanged. Missing upstream attribution, applicable copied-source notices, and the complete release source and instructions still require review. See the [first-release source directions draft](first-release-source-draft.md).

## Remaining publication checks

Before public release, confirm notice coverage for the linked Rust, JS and WebAssembly components, and the source and build recipe for each redistributed component, including the Debian image, Alpine BusyBox, patched Linux, virgl and the shader compiler. Then assemble the two corresponding-source archives, verify all three exact artifact hashes, and include final links and unpack/build instructions in `release/CORRESPONDING-SOURCE.md` on the reviewed source commit. See the [release checklist](../distribution.md). This audit adds neither those final instructions nor a redistribution approval.

### Exact guest and SPIR-V originals

The checked EROFS has no separate wlandr or xwayland-satellite notices. The unkernel base initramfs identifies both programs, but that summary does not reproduce the original Fedora notices. Its Debian recipe copies only the ELF from the pinned RPM. The combined VSIX preserves the pinned RPM's `LICENSE`, `LICENSE.dependencies`, and `cargo-vendor.txt`, plus the original wland license from its exact tag. These files do not change the guest image.

The same index preserves `COPYING` from libva 2.22.0, the verified exact guest VA-API header source, and `LICENSE` from rspirv commit `8afc3d0ac8e158128cd1410bb2e4b4c26ab11bb4`, the checked-out commit reported by the locked `spirv` crate. The release input inventory still needs to include these originals in the corresponding source asset.

### Original license texts matched to unchanged source

- `base-encode 0.3.1`: maintainer commit [`f39502f`](https://github.com/janispritzkau/rust-base-encode/commit/f39502f00592de42d3ebd504dd648ebdf24f3fa8) directly follows locked crate commit `41bdeb57488beec4ed63180e848ce1e99fba227d`. The exact Git diff adds LICENSE (MIT, with an explicit copyright attribution) and changes only a README badge. No Rust code or manifest changes. Preserve the original text as `base-encode.txt`.
- `seahash 4.1.0`: upstream commit [`3088c5c9`](https://gitlab.redox-os.org/redox-os/seahash/-/commit/3088c5c912b70b586d27bf553fbe964e025a2c89) directly follows the locked crate's `94b632aeac099031c373599313d5b5f0acbbaec0`. The authoritative compare reports one changed file: the added LICENSE. Preserve this original MIT permission text as `seahash.txt`. The maintainer-supplied text contains no separate copyright line; [Debian exact-version packaging](https://sources.debian.org/src/rust-seahash/4.1.0-1/) names two upstream authors, but that downstream attribution is separate from the original file and remains a publisher-review item.

The exact successor archives and original text hashes are pinned by the VSIX notice index. Keep the exact locked source archives; these successor archives supplement, not replace, those sources.

### Evidence still needed for four native crates

These are review gaps, not findings that a package has no license or that redistribution is prohibited. Each crate and its corresponding upstream Git snapshot is already retained locally and hash-verified. Do not copy a sibling crate's copyright notice, substitute a generated one as an original, or represent downstream Debian attribution as an upstream file.

| Exact Cargo package          | Verified evidence                                                                                                                                                                                                                                                                                                                                                                                                                                                            | What the publisher still needs to review or obtain                                                                                                                                                                                         |
| ---------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `rolldown-notify-napi 0.0.3` | [Exact manifest](https://github.com/notify-rs/notify/blob/5c442926c0e815b7efa6e9c57f4d2ac99a6b72b8/notify-napi/Cargo.toml) declares MIT or Apache-2.0. Its package has no separate text, and the root README's component list does not name this subcrate. Other subcrates have different license scopes. The publisher’s same-version npm TAR also lacks a notice; its attestation identifies a different commit, so it is not evidence of the locked Cargo commit’s terms. | Identify the applicable upstream notice(s) and any copied-source attribution for the exact Rust subcrate, not neighboring packages. If relying on one declared alternative, record the selected terms and why they cover the shipped code. |
| `typedmap 0.6.0`             | [Exact upstream README](https://github.com/kodieg/typedmap/blob/0168ea19785b159589adc2619bc6cac66bf9974f/README.md#license) explicitly offers Apache-2.0 or MIT and links the canonical license pages, but the relative LICENSE files are absent in that tree and the crate. The exact manifest identifies an author.                                                                                                                                                        | Review whether the explicit offer and chosen canonical terms, with the original README and any applicable notices, suffice. Do not treat the listed author as a copyright assertion or copy a third party's notice.                        |
| `parcel_sourcemap 2.1.1`     | [Independent Debian review](https://dfsg-new-queue.debian.org/reviews/rust-parcel-sourcemap) lists a supplied attribution and full Expat terms, explicitly saying the attribution is inferred from the manifest rather than present in source. The integrity-checked publisher npm 2.1.1 TAR has no notice and names a different Git commit; it does not resolve the Rust notice.                                                                                            | Record applicable license and attribution for the original crate files rather than Debian repackaging or Debian-only patches; confirm any inferred attribution before relying on it.                                                       |
| `serde-detach 0.0.1`         | [Exact published source manifest](https://docs.rs/crate/serde-detach/0.0.1/source/Cargo.toml.orig) declares MPL-2.0; the exact Git and archived Rust sources contain no separate license file.                                                                                                                                                                                                                                                                               | Confirm the exact covered files/source-availability notice, applicable MPL terms and provenance; make the accessible corresponding-source location explicit beside the binary.                                                             |
