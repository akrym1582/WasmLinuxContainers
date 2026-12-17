# Sources for the Wasm Linux Containers combined VSIX

This extension's original code is available from the release tag and is MIT-licensed. The licenses of the included third-party programs, libraries, and runtimes are unchanged. See the packaged `THIRD-PARTY-NOTICES.md` and the original notices in `out/browser-web/licenses/`. The downloaded user project, npm dependencies installed for that project, and container images pulled by the user are not part of this VSIX.

## Debian, Git, and Docker

Unpack the Debian source archive. It retains the original files in `debian/` and `debian-security/` with their pool structure. The release tag contains `docs/audit/debian-sources.json`, which identifies the exact `.dsc`, sources and Debian changes for each source package, including the Docker and Git overlay packages. Use `dpkg-source -x path/to/package.dsc` in a Debian build environment. Install the package's declared build dependencies and use its `debian/rules` or `dpkg-buildpackage`. The installed Debian binaries are ARM64 or architecture-independent, as identified in the inventory.

The base image also includes two programs outside Debian package management:

- **wlandr:** use `wland/wland-source.tar.gz` with Zig 0.16.0 and `zig build release` on the pinned upstream source for the ARM64 link-only build. The MPL-2.0-covered source is in that archive; the upstream file in the VSIX documents its MPL-2.0, MIT and other scopes.
- **xwayland-satellite:** use the Fedora ARM64 source RPM in `xwayland-satellite/`. Its spec, patches, upstream source and included vendored Rust sources describe the original build. Use the Fedora 43 ARM64 RPM build tools and the included spec. Sources of the MPL-2.0-covered portion and its vendored dependencies are in the RPM; its original notices accompany the VSIX.

## Linux kernel, unkernel, and WebAssembly components

The other source archive retains original component paths. Use `release/browser-source-inputs.json` at the release tag for the exact filename, source URL, size and checksum of each input. A Cargo `.crate` is a compressed source archive.

Start with `unkernel/unkernel-source.tgz` from [the exact upstream tag](https://github.com/pithings/unkernel/tree/v0.3.0-261211-8c60aa6), commit `8c60aa603a3e57e385b2abc7217702faf9a6cf81`. Follow the **build** steps in its [pinned workflow](https://github.com/pithings/unkernel/blob/v0.3.0-261211-8c60aa6/.github/workflows/release.yml), not its publication steps. It specifies Ubuntu 24.04, clang/lld/llvm 22, Zig 0.16.0, Node 26 and pnpm 12.14.0. Starting at the unkernel source root:

```sh
./setup.sh --check
export KW_RELEASE=1
kernel/build.sh toolchain
kernel/build.sh kernel
kernel/build.sh smp
pnpm install --frozen-lockfile
export KW_SMP=1
kernel/build.sh datadisk
kernel/build.sh base
kernel/build.sh distro
gl/wasm/build.sh
rustup target add wasm32-unknown-unknown
vk/build.sh naga
```

The archive contains the exact Linux 7.3.8 source, the Alpine BusyBox source, packaging recipe and patches, the virglrenderer source, separate Emscripten runtime inputs, guest graphics headers and pinned Naga crate and Vulkan header sources. The unkernel archive contains the patches, kernel configurations, guest assembly scripts, WebAssembly glue and build definitions. The image recipe uses the exact Debian pins in `guest/distro/debian/pins.sh`. The two Debian overlays are packaged from original pinned binaries by `npm run prepare:devcontainer --prefix web` and `npm run prepare:git --prefix web`; building those binaries from source is described above.

The release tag also contains the exact component details in `docs/audit/unkernel-sources.md`, `docs/audit/debian-image-non-dpkg.md`, and the host build input pins under “Host recipe input receipts” in `docs/audit/source-archive-recipe.md`. These descriptions provide build inputs and instructions, not an assertion that an offline or byte-for-byte rebuild of upstream binaries was performed.

## Build the extension and browser workbench

From the Wasm Linux Containers **release tag**, follow the combined VSIX instructions in `web/README.md` on Linux. Use the checked-in root and web lockfiles without changing dependency resolution. `browser-npm/` contains the pinned browser and extension dependency originals. The tag includes `src/browser.ts`, `src/github.ts` and the guest workspace modules in `web/src/`. The packaging step runs `web/scripts/bundle-entry.mjs` with locked Vite and Rolldown to generate `out/browser.js`. Its CommonJS helpers come from `browser-npm/rolldown-1.5.0-runtime-base.js` in the other source archive, alongside `rolldown-1.5.0.tgz` and its notices. Building the extension integrates the upstream binaries rather than recompiling them. No React/Vite starter, guest Node/npm bundle, or test fixture is included in this VSIX.

In the original Debian image the gzip package notice points to `/usr/share/common-licenses/GFDL-3` for a GFDL 1.3+ documentation license. The original notice is unchanged; the GFDL 1.3 text is available in that image at `/usr/share/common-licenses/GFDL-1.3`.

## Browser C# member lookup

The release tag includes the Worker and guest bridge in `web/src/roslyn-*.mjs`, application and lockfile in `web/roslyn`, and SDK 10.0.405 build recipe in `scripts/stage-roslyn.mts`. See `docs/audit/roslyn.md` and `docs/audit/roslyn-assets.json` for the exact upstream source revisions, signed runtime and compiler inputs, Webcil reconstruction and hashes. License texts and supplemental notices are under `out/browser-web/roslyn/` in the VSIX.
