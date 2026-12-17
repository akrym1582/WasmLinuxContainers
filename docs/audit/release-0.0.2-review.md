# 0.0.2 combined VSIX distribution review

This record covers the sample-free 0.0.2 payload at [PR #42](https://github.com/akrym1582/WasmLinuxContainers/pull/42), verified on head `862859e4eb96ef12689c3946c01d14779863fd40`. The product files in the resulting main tree are identical to that tested tree. This is a technical inventory and implementation of the published license and corresponding-source terms; it is not a new license grant or a bit-for-bit rebuild claim for upstream software.

## Payload and corresponding source

| Payload                         | Exact sources and notices                                                                                                                                                          |
| ------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Browser/extension libraries     | Both checked-in npm locks and the pinned dependency originals; browser copies of xterm, addon-fit and the Vite polyfill notices were compared with the original registry archives. |
| unkernel and linked WASM        | Locked unkernel source, Linux, the Alpine BusyBox recipe and sources, virglrenderer, exact Emscripten inputs, Naga sources and original runtime notices.                           |
| Debian, Git, and Docker         | One pinned ARM64 Debian image and verified Docker and Git archives. The 389 Debian originals cover the original packages, descriptions and modifications used by these payloads.   |
| Non-dpkg Debian guest programs  | Matched wlandr source plus the exact Fedora xwayland-satellite source RPM with its spec, patch and vendored sources; original notice copies accompany the package.                 |
| React/Vite starter and CI tests | No starter archive, guest Node/npm distribution, sample code or test fixture in the VSIX. User-pulled project images and installed project dependencies are not distributed here.  |

The non-Debian list is narrowed to 154 originals (ten component groups). The 352 native/JS starter inputs and one starter-only guest Node input in the earlier 507-item audit do not ship in this release. Vite's browser polyfill and the shared runtime notices are retained. Earlier technical audits describing the full starter are historical, not the shipped scope.

## Checks

- At the release candidate, the installed VSIX on desktop opened Chromium with no external Node.js on PATH. The packaged browser booted Debian, used a non-bundled ARM64 Dev Container, forwarded two ports, retained React state across HMR and source across restart, and completed a Git clone/commit/push against the CI Git fixture. This does not establish a Windows GUI guest boot or `vscode.dev` support.
- For the sample-free local audit package, the two runtime copies of the three compiled WASM files and the Debian image matched their pinned digests. Both Docker and Git archive manifests matched bytes. All 17 retained runtime and browser notice copies were verified by hash; the three web npm notices also matched their original archives. A stale starter archive or stale inlined code is rejected.
- The 389 Debian and 154 other originals were checked individually for size and SHA-256, packed, then read back and rechecked. These are input audit results, not a substitute for hashes of the exact workflow assets.
- Original notices and build information remain with their components. The kernel patches/configuration, assembly scripts, guest recipes and overlays are described in the [corresponding-source directions](../../release/CORRESPONDING-SOURCE.template.md). The audit did not rebuild the upstream binaries or independently establish every floating build-tool version.

The release workflow builds and verifies the VSIX and both archives from the same final revision, then publishes those exact files to GitHub Releases. The roster in `release/browser-redistribution.json` binds the reviewed inputs; it is not evidence that the release has already been published.
