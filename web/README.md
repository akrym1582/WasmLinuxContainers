# Wasm Linux Containers: browser workspace

This experimental browser workspace runs Debian 13 ARM64 in a Web Worker. All Linux processes run inside the tab. Once static files are served, there is no application server, WebSocket relay, separate local runtime, Docker, or WSL. This is a separate app, not an installable `vscode.dev` extension.

## Run locally

The repository contains only source. A developer preparing a build needs Node 24.20+ and internet access for setup. Opening the finished site requires only a compatible browser.

```sh
cd web
npm ci
npm run prepare:assets
npm run dev
```

Open the localhost URL printed by Vite. **Start Debian** opens a Linux shell and a persistent workspace. The first start downloads only ranges of the Debian filesystem as needed. Distro and kernel build inputs are pinned; asset preparation verifies the Debian image's size and SHA-256. If you already downloaded the pinned official image, set `WLC_DEBIAN_IMAGE` to its absolute path. The same checks apply. Generated assets stay out of Git and the desktop VSIX.

1. Edit and **Save file** to write `~/workspace/index.html` onto the guest disk.
2. Click **Start sample server**, which runs a Perl HTTP server inside Debian. It binds only to guest loopback. Click **Refresh preview** after making another change.
3. Try `uname -m` or `ls` in the actual terminal. If you change `index.html` in the shell, choose **Reload file** in the editor.
4. Use **Stop Debian** to flush and close the persistent disk. Start again in the same browser profile to resume. Only one tab may own the disk at a time.

The editor handles one UTF-8 file, up to 512 KiB. Other workspace files can be created or edited in the shell. Edits are not automatically merged between the shell and the editor. Unsaved editor text is not yet in Debian.

## Static hosting and limits

Run `npm run build` after preparing assets to assemble `dist/`. Serve it on HTTPS (or localhost for local tests), including support for byte ranges on `debian.erofs` and correct MIME types for JavaScript modules and `.wasm`. The local dev and preview servers set COOP/COEP; a static host can set the same headers. The site's application code and disk image should be served from the same origin. You must resolve redistribution requirements for the generated payload before hosting it for others; see [distribution notes](../docs/distribution.md). This project does not auto-deploy the browser workspace.

The browser must support WebAssembly JSPI, Web Workers, Web Locks and Origin Private File System (OPFS). Storage is tied to the site origin and browser profile. It is not a backup, and site-data deletion, private browsing, or browser storage eviction can remove it. Use a dedicated origin and keep important files elsewhere.

Guest networking is disabled by default; package managers cannot reach external registries. This MVP does not precache every asset for a disconnected cold start. The preview issues a bounded HTTP request for `/` on guest port `5173` through vsock, not a host-level port forward. It builds a sandboxed passive HTML view with no guest scripts, linked assets, styles, forms, external navigation, or HMR. It is not a React/Vite dev-server preview, even though the separate feasibility test ran React/Vite inside browser-hosted Debian. Imports, exports, .NET, and general framework tooling are future work.

## Test the production-style browser build

```sh
npm ci
npm run prepare:assets
npm run build
npx playwright install chromium
npm run test:e2e
```

For an existing JSPI-compatible Chromium binary, set `PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH`. The test serves real build output from localhost and boots real Debian, then checks file edits, a shell write, safe preview, multi-tab exclusion and persistence after a page reload. It blocks external browser requests.
