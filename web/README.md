# Wasm Linux Containers: browser workspace

This browser workspace is the project's main entry point. It runs Debian 13 ARM64 in a Web Worker: all Linux processes run inside the tab. The standard workspace needs only a static file server, not a guest network relay, host Docker, or WSL. The local Vite server can provide the optional outbound relay described below. The desktop VSIX can launch the workspace in a compatible external browser, or you can run the web app directly. The combined VSIX also has a separate experimental web extension entry.

## Package the browser workspace as a VSIX

On a Linux build machine with Node.js 24.20+, Bash, curl, dpkg-deb and network access, run from the repository root:

```sh
npm ci --ignore-scripts
npm ci --ignore-scripts --prefix web
npm run prepare:assets --prefix web
npm run prepare:git --prefix web
npm run prepare:devcontainer --prefix web
npm run build --prefix web
npm run package:browser
```

Install `wasm-linux-containers-browser.vsix` in desktop VS Code and run **Wasm Linux Containers: Open Browser Workspace**. It starts a loopback server on `http://127.0.0.1:41724/` and opens the external browser. The VSIX includes the built browser workspace, Debian image, Git runtime, and Docker Engine assets; it does not need a separately running Vite server. The native desktop commands are still included. Use a compatible Chromium browser. Stop Debian before closing the VS Code window that launched it. Close any other VS Code window already hosting the workspace if port 41724 is occupied; changing origin would make existing browser data appear missing.

The restricted local-only relay is enabled by default, just as with the local Vite server. Uncheck it before boot to keep Debian offline. Configuration with `WLC_RELAY_ALLOW` and `WLC_RELAY_LAN` is read from the environment of VS Code when starting its workspace server. For Docker, select **Enable Dev Containers for this boot** and start your own project as described below. No sample project, guest Node.js runtime, or preinstalled npm dependencies are included. Use a trusted project and do not expose the loopback relay publicly. This build bundles additional third-party artifacts; it is for local testing, not publication or redistribution. The combined VSIX is the only planned distribution package; desktop-only and offline builds are development or local-testing tools.

## Run locally

The repository contains only source. A developer preparing a build needs Node 24.20+ and internet access for setup. Opening the finished site requires only a compatible browser.

```sh
cd web
npm ci
npm run prepare:assets
npm run dev
```

Open the localhost URL printed by Vite. **Start Debian** opens a Linux shell and a persistent workspace. The first start downloads only ranges of the Debian filesystem as needed. Distro and kernel build inputs are pinned; asset preparation verifies the Debian image's size and SHA-256. If you already downloaded the pinned official image, set `WLC_DEBIAN_IMAGE` to its absolute path. The same checks apply. Generated assets stay out of Git. Only the combined browser VSIX build stages them for packaging.

Use the terminal to create or clone a project. The optional blank `index.html` editor creates a file only when you save it. For a read-only HTML preview, start your own HTTP server on guest loopback port 5173 and choose **Refresh preview**. For live pages, use [port forwarding](#open-a-running-guest-app-locally) in the VSIX-launched workspace. **Stop Debian** flushes the disk so it can be reopened in the same browser profile.

## Optional outbound relay for local development

In the local Vite app and the bundled VSIX, **Enable outbound relay for this boot** is checked by default when a restricted relay is available. Uncheck it before starting Debian to stay offline. Start the local dev server with `npm run dev` and open `http://127.0.0.1:5173` (not the hostname `localhost`). When enabled, the default allowlist permits the public npm registry, the [Docker Hub registry, token and image layer delivery endpoints](https://docs.docker.com/desktop/enterprise/allow-list/#domain-urls-to-allow), GitHub (`github.com`), and Azure Repos (`dev.azure.com`). These last two entries permit network access to the primary Git-over-HTTPS hosts; the relay neither signs in to these providers nor stores credentials. SSH, separate identity hosts, and organization-specific or older hostnames are not enabled by these entries.

```sh
WLC_RELAY_ALLOW='registry.npmjs.org' npm run dev
```

Set `WLC_RELAY_ALLOW` to a comma-separated list of exact domains to **replace** the defaults, as above, or set it to an empty string to disable the relay server entirely. An entry such as `*.example.org` allows subdomains but not `example.org`; specify both if needed. To let a trusted project reach any public domain, pass `WLC_RELAY_ALLOW='*'` on its own and confirm at boot. The wildcard starts unchecked and still requires confirmation for each boot. Other selections stay in effect while the page is open; reloading restores the default. Restart the local server to change its allowlist.

The same checkbox also enables TCP connections to **literal private LAN IPv4 addresses** (RFC1918: `10.0.0.0/8`, `172.16.0.0/12`, `192.168.0.0/16`) on any TCP port. For example, `curl http://192.168.1.20:8080` from Debian works if the local machine can already reach that server. This includes your own machine's LAN-addressed listeners, not its `127.0.0.1`. Start the server with `WLC_RELAY_LAN=0 npm run dev` to keep access to the public allowlist but disable LAN access. Only run trusted workspace code when the relay is enabled. Static deployments stay offline.

- The relay is available only on a local Vite dev or preview server or the packaged workspace’s loopback server. It refuses non-loopback binding and requires the page's exact origin and an unguessable per-launch endpoint. Static hosting remains offline; do not expose this local service through a public reverse proxy.
- Public DNS names remain limited to TCP port 80 or 443. Names resolving to any private, link-local or other special-use IP are refused even with `*`. The LAN exception is for RFC1918 IPv4 literals only. Public IP literals, IPv6, loopback, link-local (including cloud metadata), carrier-grade NAT, UDP, and other special-use destinations remain blocked. The server checks the allowlist and resolves each connection, then dials the checked IP. It does not terminate guest TLS. HTTP is not encrypted; use HTTPS for tokens or private data. The relay does not inspect encrypted URLs or limit what content an allowed site serves.
- Registry redirects need their own allowed domains. The Docker Hub probe below only covers an anonymous pull of an official ARM64 image. Authenticated registries and a remote shared relay are not part of this change. Do not assume every tool or registry will work. No connection payloads or credentials are written to relay logs.

Tests: `npm run test:relay` runs deterministic policy tests. With prepared assets and a built site, run the browser test against the public npm registry and both Git hosts:

```sh
WLC_TEST_EGRESS=1 npm run test:e2e -- test/egress.spec.mjs
```

## Older Docker proof of concept

The [browser Docker probe](probes/browser-docker/README.md) runs a fixed React/Vite fixture inside Docker in the browser's Debian VM. It is for local verification only; it does not install or enable Docker in the normal browser workspace. An optional public-registry pull probe is separate from the offline proof and is not a general container networking guarantee. This legacy probe does not demonstrate support for arbitrary Dev Containers.

## Static hosting and limits

Run `npm run build` after preparing assets to assemble `dist/`. Serve it on HTTPS (or localhost for local tests), including support for byte ranges on `debian.erofs` and correct MIME types for JavaScript modules and `.wasm`. The local dev and preview servers set COOP/COEP; a static host can set the same headers. Serve application code and the disk image from the same origin. You must resolve redistribution requirements for the generated payload before hosting it for others; see [distribution notes](../docs/distribution.md). This project does not auto-deploy the browser workspace.

The browser must support WebAssembly JSPI, Web Workers, Web Locks and Origin Private File System (OPFS). Storage is tied to the site origin and browser profile. It is not a backup, and site-data deletion, private browsing, or browser storage eviction can remove it. Use a dedicated origin and keep important files elsewhere.

Without the optional local relay, package managers cannot reach external registries. This MVP does not precache every asset for a disconnected cold start. The **HTML** preview issues a bounded HTTP request for `/` on guest port `5173` through vsock, not a host-level port forward. It builds a sandboxed passive HTML view with no guest scripts, linked assets, styles, forms, external navigation, or HMR. Project import/export, arbitrary npm/apt installs, .NET and general framework tooling are future work.

## Test the production-style browser build

```sh
npm ci
npm run prepare:assets
npm run build
npx playwright install chromium
npm run test:e2e
```

For an existing JSPI-compatible Chromium binary, set `PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH`. The test serves real build output from localhost and boots real Debian, then checks file edits, a shell write, safe preview, multi-tab exclusion and persistence after a page reload. The separate project test installs development tools from the project image and npm, then verifies the Vite frontend, separate API port, state-preserving HMR and file persistence.

## Start a Dev Container for your own project

Put a trusted project folder under `~/workspace` inside Debian (for example,
from a Git checkout using the bundled Git). This does not read or mount a
folder from your PC. Before starting Debian, enable **Dev Containers for
this boot**, then start Debian. Enter the folder name under **Project
directory in Debian**, then choose **Start Project Dev Container**. The
terminal opens in that container and changes to the checkout persist in
the browser disk across Debian restarts.

The browser supports an image-based subset of `.devcontainer/devcontainer.json`:
`image` (a trusted Linux ARM64 image with `/bin/sh` and `/bin/sleep`),
`workspaceFolder` (under `/work`, `/workspace`, or `/workspaces`),
`remoteUser` (must resolve to UID/GID 1000), `name`, and one optional
numeric `forwardPorts` entry. The VSIX-launched workspace preselects it
for **Forward guest port** without starting the forward automatically. The image registry must be reachable through the configured
relay. Start app commands yourself in the terminal; there is no automatic
dependency install, lifecycle execution, Compose, Dockerfile build,
arbitrary mount, or privileged setting. Container image layers and the
container's own temporary files are not saved. Use **Workspace file** to open and save supported project text files (up to
512 KiB) in the browser editor. Use **Refresh project files** to update the
list; Git-tracked files are preferred when Git is available. The editor
does not follow links or show hidden files, dependency/build directories, or
arbitrary binary files. If the terminal or container changes a file since
you opened it, copy your unsaved edits and reload before saving. Start the app in its terminal,
select **Forward guest port** → **Open forwarded app**, then save changes in
the editor. A Vite app can update through its live WebSocket. On a
browser-hosted filesystem, Vite may need polling
(`CHOKIDAR_USEPOLLING=true CHOKIDAR_INTERVAL=300`) to detect changes.

## Open a running guest app locally

The VSIX-launched workspace can forward a guest web server without enabling
outbound networking. In the Debian terminal, start the server listening on
guest loopback (for example, run Vite with `--host 127.0.0.1` on port 5173).
Enter its port and click **Forward guest port**, then **Open forwarded app**.
Repeat for another guest port (for example a Vite frontend and API) to run up
to four forwards at once. Each has a separate temporary local address. For
browser JavaScript that needs the API, prefer your development server's
same-origin proxy, such as Vite forwarding `/api` within Debian. Pages on
one forwarded origin cannot make arbitrary requests to another.
This opens a separate local origin with a temporary port and forwards HTTP and
WebSocket traffic. Stop individual forwards from the list, or stop Debian
or reload the workspace to close them all. Do not
run untrusted applications. This feature does not expose the app to the LAN or
Internet, does not share browser cookies, and is unavailable on static hosting.

## Web extension development builds

Use **Open in Debian** to open Explorer and the terminal together. **Debian Launch Options** offers **Terminal only** and **Open Debian Folder**. The combined build starts one 2048 MiB VM with OPFS and Web Locks. Files are limited to 4 MiB. Save changes and back up databases before stopping. A storage denial blocks startup.

**Import Public GitHub Snapshot** creates a new folder and a local baseline commit. Commit changes locally and review the file list in **Publish Committed Snapshot Changes**. The public repository API path checks the expected branch SHA atomically. On conflict, import into a different folder and reconcile. Authenticated updates remain unverified. No guest Git HTTP transport is configured.

For trusted projects, **Restore Guest npm Dependencies** fetches pinned ARM64 tools and SHA-512 lockfile packages on demand. **Run Guest Vite** and **Preview Guest Port** share the selected loopback port. The script-only iframe supports a subset of Vite modules. Cyclic imports and arbitrary WebSockets are unsupported.

**Manage Guest Compose Project** accepts the pinned ARM64 Compose plugin and verified Linux ARM64 image archives. Use a self-contained image project with an internal default network. It rejects host mounts, privileged mode and published ports. Each service gets a loopback DNS responder for its project's current service addresses. Rerun up after recreating a service. Docker state is temporary. Use backup and restore for small trusted PostgreSQL dumps. See [verification and limitations](../docs/verification.md#web-development-checks).

### Guest .NET in the review build

The combined VSIX web entry owns the Debian session. The standalone editor does not start these services. `dotnet.mjs` stages pinned imports and executes trusted projects. `tool-pipe.mjs` frames JSON on non-PTY streams. The Web extension translates virtual editor locations and limits debugging to a fresh launch. Run `node --test web/unit/*.test.mjs` at the repository root. See [guest setup](../docs/usage.md#guest-dotnet) and [isolated integration steps](../docs/verification.md#guest-dotnet-tests). Never stage SDK, NuGet, debugger or test payloads under public or dist.

For **Browser C# members**, build the combined VSIX from the repository root with .NET SDK 10.0.405 and access to NuGet for the pinned browser runtime and compiler. The hosted Linux x64 package job can bootstrap that SDK by verified digest. Users do not need a host SDK. The guest still needs its own ARM64 SDK. Only the combined web extension loads this Worker. It uses a snapshot of trusted Debug compiler inputs, plus open C# buffers, for member lookup. It skips analyzer and generator execution. Restart it after changing project settings, dependencies or files from the terminal. See [setup and limits](../docs/usage.md#browser-members).
