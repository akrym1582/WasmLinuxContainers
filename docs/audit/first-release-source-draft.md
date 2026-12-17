# First combined VSIX: source and build directions draft

**Historical full-bundle draft.** This was prepared for the earlier build with an embedded React/Vite starter. The 0.0.2 candidate drops that starter and its Node/npm/native dependency archive; use the reviewed candidate inventory, not starter-specific notes below, to determine the scope of a release.

**For review only.** This document does not approve redistribution. The public release record is not supplied by it. The VSIX release and its two source archives must ultimately describe the same exact commit. Do not substitute a nearby upstream version or a binary-only mirror for corresponding source.

## What to unpack

- The Debian source archive contains files under `debian/` and `debian-security/` in their original pool layout. Use the checked-in [Debian inventory](debian-sources.json) to locate each exact `.dsc` and its accompanying archives. On an appropriately configured Debian build system, `dpkg-source -x path/to/package.dsc` extracts the package with Debian changes; install its declared build dependencies and follow `debian/rules` (or use the standard Debian package build via `dpkg-buildpackage`). Build for the package's architecture; the shipped guest binaries are ARM64, with architecture-independent packages where applicable. [Guest, Docker and Git mapping](debian-sources.md).
- The other source archive uses component directories such as `unkernel/`, `linux/`, `alpine-busybox/`, and `react-starter-npm/`. Use the [pinned audit inventory](other-source-audit.json) to find the exact archive for each original. A Cargo `.crate` is a compressed source archive. Preserve the original bytes alongside any review notes.

## Build the guest and WebAssembly components

Use the [exact unkernel release tag](https://github.com/pithings/unkernel/tree/v0.3.0-261211-8c60aa6), commit `8c60aa603a3e57e385b2abc7217702faf9a6cf81`. Follow the **build** steps of the [pinned upstream workflow](https://github.com/pithings/unkernel/blob/v0.3.0-261211-8c60aa6/.github/workflows/release.yml), not its publish steps. It documents Ubuntu 24.04, clang/lld/llvm 22, Zig 0.16.0, Node 26, and pnpm 12.14.0. From the unkernel source root, the release build runs these stages:

```sh
./setup.sh --check
kernel/build.sh toolchain
kernel/build.sh kernel
kernel/build.sh smp
pnpm install --frozen-lockfile
export KW_RELEASE=1 KW_SMP=1
kernel/build.sh datadisk
kernel/build.sh base
kernel/build.sh distro
gl/wasm/build.sh
rustup target add wasm32-unknown-unknown
vk/build.sh naga
```

The recipe applies the exact unkernel Linux 7.3.8 patches and configuration, and uses the separately patched LLVM linker. The guest image build starts from the pinned Debian input and repository snapshot in [guest/distro/debian/pins.sh](https://github.com/pithings/unkernel/blob/v0.3.0-261211-8c60aa6/guest/distro/debian/pins.sh); for Alpine BusyBox use the pinned Alpine packaging recipe, patches and checksum-verified sources in `alpine-busybox/`. virglrenderer uses the unkernel `gl/wasm` pins and patches, and Naga uses the unkernel Cargo lock and wrapper sources. Do not confuse the kernel LLVM and Binaryen host tools with the distinct Emscripten builds used for virglrenderer. [Exact source and build pins](unkernel-sources.md), [host tool download receipts](source-archive-recipe.md).

After the base bundle has been generated, `KW_RELEASE=1 guest/build.sh distro debian` builds only `vendor/build/distro/debian.erofs` when both distros are not needed. The two non-dpkg programs are separate: use [the pinned wlandr upstream](debian-image-non-dpkg.md) with Zig 0.16.0 and `zig build release` for the ARM64 link-only build; inspect the matching Fedora xwayland-satellite SRPM and use its included spec, patches and vendor archive on a Fedora 43 ARM64 build host. For the extra Debian Docker and Git overlays, use `npm run prepare:devcontainer --prefix web` and `npm run prepare:git --prefix web`, which repack the pinned original Debian binaries. These commands do not build the binaries from source.

The upstream recipe uses external inputs. These instructions do not demonstrate an offline or byte-identical rebuild, and do not establish the precise host Rust/compiler versions wherever the workflow leaves them floating.

## Build this extension and the browser workspace

From the exact Wasm Linux Containers release tag, follow [the combined VSIX build](../../web/README.md#package-the-browser-workspace-as-a-vsix) on Linux. The checkout contains the extension code, desktop and browser npm lockfiles, Docker/Git package pins, and React starter inputs. The lockfiles are required; do not replace them with fresh resolution. Packaging rebuilds the extension/browser integration around the pinned upstream binaries; it is not a rebuild of those binaries. The [React starter recipes](react-native-sources.md) identify the Node and native binding sources separately.

## Notice check on the pinned Debian image

The SHA-256-verified EROFS image was extracted without booting it. All 151 installed dpkg entries have a readable copyright document under `/usr/share/doc` after resolving directory and file links within that image. The original gzip copyright file calls its documentation license `GFDL-1.3+-no-invariant` but points to the non-existent `/usr/share/common-licenses/GFDL-3`; the image has the GFDL 1.3 text at `/usr/share/common-licenses/GFDL-1.3`. Preserve the original upstream notice and point readers to that existing text instead of editing the package's notice. This check is for the base image, not notice completeness of every binary linked into WASM or the React starter.

## Still required before the first public release

- Confirm complete notices for the actual guest and linked React starter components, including the unresolved upstream notice/attribution evidence in [the linked component audit](browser-linked-notices.md). The canonical license texts and exact manifest references are evidence, not proof of permission asserted on behalf of the upstream projects.
- Review the final source coverage, including build recipes, inputs and licenses for every component distributed in the VSIX. Then move reviewed end-user directions into `release/CORRESPONDING-SOURCE.template.md`, record exact reviewed source inputs and commit the reusable evidence record. The publisher adds the two exact versioned download links and refuses to run without reviewed evidence.
