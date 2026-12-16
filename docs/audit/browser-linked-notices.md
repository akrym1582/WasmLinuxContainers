# Linked browser dependencies: notice audit

This is evidence for review, not approval to distribute the VSIX. It does not establish that every byte of the browser bundle can yet be redistributed.

## Originals now packaged

The combined VSIX includes the exact Emscripten, musl, compiler-rt, virglrenderer and Vulkan-Headers texts under `out/browser-web/licenses/runtime/`. The index beside them records each source archive, SHA-256, original path, and original text hash. These are copies, not license grants by this project. The Vite build output includes its module-preload polyfill; its original notice is copied from the locked Vite 8.4.4 package, alongside the previously copied original xterm notices. The package verifier checks actual ZIP entries and hashes.

The Emscripten DEPS file additionally pins LLVM `5f47feeedda059f88c30ca6f11109faa5ce5428c` (download SHA-256 `744178fda5dcae4154db63c4f90e81bf5613504e340b4f8dc81ee64e40c12d7a`) and Binaryen `a631c1445ced72a905b3303b26f148fc706647dd` (download SHA-256 `f18112c782f2ab4a596afcaf2208a22732a07983bb59d19d391bbb463149c1ca`). This verifies source snapshots, not which toolchain objects or code are in the published WASM binaries.

## ARM64 native starter bindings

Use the exact Rolldown and Lightning CSS commits in the [source-input draft](browser-source-inputs-draft.json). The locked Cargo graph was evaluated for `aarch64-unknown-linux-gnu` with Cargo 1.100.1, native `rolldown_binding` default features (including mimalloc), and native `lightningcss_node` with the package enabling `lightningcss-napi` bundler/visitor support. Both normal and build edges were examined; a second pass excluded build-only and proc-macro edges. This is conservative target-graph evidence, not a binary link map or a reproducible rebuild. Lightning CSS specifies Rust 1.92; the graph was computed with the newer toolchain and the committed lock.

| Binding       | Normal + build graph | Conservative normal without proc macro | External registry/Git |
| ------------- | -------------------: | -------------------------------------: | --------------------: |
| Rolldown      |                  289 |                                    258 |                   240 |
| Lightning CSS |                  103 |                                     71 |                    96 |

The downloaded registry originals match their Cargo.lock checksums. For packages without separate notice files in those originals, exact source repositories/commits from `.cargo_vcs_info.json` were deduplicated and 21 snapshots verified (including the exact patched Git parking_lot). Original notice files were found for 42 of the 48 reviewed cases. Exact upstream source for the following six was obtained, but an applicable original notice file has not been established. All six occur in the normal target graph, so none should be silently treated as build-only:

- Rolldown: `base-encode@0.3.1`, `rolldown-notify-napi@0.0.3`, `typedmap@0.6.0`.
- Lightning CSS: `parcel_sourcemap@2.1.1`, `seahash@4.1.0`, `serde-detach@0.0.1`.

A crate's SPDX declaration, or a notice for a sibling crate, does not by itself establish the applicable original text. The [Debian review of rust-parcel-sourcemap](https://dfsg-new-queue.debian.org/reviews/rust-parcel-sourcemap) is independent evidence for the matching upstream version, not an original upstream file. Source archives and notices for linked native crates still need to be completed and checked against the exact distribution outputs.

## Remaining publication checks

Before public release, confirm notice coverage for the linked Rust, JS and WebAssembly components, and the source and build recipe for each redistributed component, including the Debian image, Alpine BusyBox, patched Linux, virgl and the shader compiler. Then assemble the two corresponding-source archives, verify all three exact artifact hashes, and include final links and unpack/build instructions in `release/CORRESPONDING-SOURCE.md` on the reviewed source commit. See the [release checklist](../distribution.md). This audit adds neither those final instructions nor a redistribution approval.
