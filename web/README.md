# Wasm Linux Containers: browser workspace

This browser workspace is the project's main entry point. It runs Debian 13 ARM64 in a Web Worker: all Linux processes run inside the tab. The standard workspace needs only a static file server, not a guest network relay, host Docker, or WSL. The local Vite server can provide the optional outbound relay described below. The desktop VSIX can launch the workspace in a compatible external browser, or you can run the web app directly. The VSIX does not install into `vscode.dev` or embed the workspace in a VS Code Webview.

## Package the browser workspace as a VSIX

On a Linux build machine with Node.js 24.20+, Bash, curl, dpkg-deb and network access, run from the repository root:

```sh
npm ci --ignore-scripts
npm ci --ignore-scripts --prefix web
npm run prepare:assets --prefix web
npm run prepare:git --prefix web
npm run prepare:react --prefix web
npm run prepare:devcontainer --prefix web
npm run build --prefix web
npm run package:browser
```

Install `wasm-linux-containers-browser.vsix` in desktop VS Code and run **Wasm Linux Containers: Open Browser Workspace**. It starts a loopback server on `http://127.0.0.1:41724/` and opens the external browser. The VSIX includes the built browser workspace, Debian image, React/Vite starter and Docker Engine assets; it does not need a separately running Vite server. The native desktop commands are still included. Use a compatible Chromium browser. Stop Debian before closing the VS Code window that launched it. Close any other VS Code window already hosting the workspace if port 41724 is occupied; changing origin would make existing browser data appear missing.

The restricted local-only relay is enabled by default, just as with the local Vite server. Uncheck it before boot to keep Debian offline. Configuration with `WLC_RELAY_ALLOW` and `WLC_RELAY_LAN` is read from the environment of VS Code when starting its workspace server. Click **Start Debian + React Dev Container** to boot straight into the Docker workflow; the pinned image and lockfile dependencies still download during setup. Use a trusted project and do not expose the loopback relay publicly. This build bundles additional third-party artifacts; it is for local testing, not publication or redistribution. The combined VSIX is the only planned distribution package; desktop-only and offline builds are development or local-testing tools.

## Run locally

The repository contains only source. A developer preparing a build needs Node 24.20+ and internet access for setup. Opening the finished site requires only a compatible browser.

```sh
cd web
npm ci
npm run prepare:assets
npm run prepare:react  # optional: include the React/Vite starter
npm run dev
```

Open the localhost URL printed by Vite. **Start Debian** opens a Linux shell and a persistent workspace. The first start downloads only ranges of the Debian filesystem as needed. Distro and kernel build inputs are pinned; asset preparation verifies the Debian image's size and SHA-256. If you already downloaded the pinned official image, set `WLC_DEBIAN_IMAGE` to its absolute path. The same checks apply. Generated assets stay out of Git. Only the combined browser VSIX build stages them for packaging.

1. Edit and **Save file** to write `~/workspace/index.html` onto the guest disk.
2. Click **Start sample server**, which runs a Perl HTTP server inside Debian. It binds only to guest loopback. Click **Refresh preview** after making another change.
3. Try `uname -m` or `ls` in the actual terminal. If you change `index.html` in the shell, choose **Reload file** in the editor.
4. Use **Stop Debian** to flush and close the persistent disk. Start again in the same browser profile to resume. Only one tab may own the disk at a time.

The editor handles UTF-8 source files up to 512 KiB each. Other workspace files can be created or edited in the shell. Edits are not automatically merged between the shell and the editor. Unsaved editor text is not yet in Debian.

## Develop a React/Vite starter

1. Prepare the optional starter asset as shown above and choose **Start Debian**.
2. Choose **Set up React/Vite**. The browser downloads a separate ~61 MiB archive from the site only on first setup. It contains pinned Node.js 24.24.0 for Linux ARM64 and the lockfile's React 19.3.1/Vite 8.4.4 dependencies. Setup writes `~/workspace/react` to the guest disk and runs the first Vite build there. It never overwrites an existing project folder.
3. Pick `react/src/App.jsx`, `main.jsx`, or `style.css` in the editor. Use **Save file**, then **Build React preview**. The page reloads the preview after a successful build; React state resets. The old preview stays visible if a build fails, and the Vite error appears under it.
4. Add more modules using the Linux terminal and import them from the starter. To run the normal Vite production build there, use:

   ```sh
   cd ~/workspace/react
   export PATH="$PWD/.node/bin:$PATH"
   npm run build
   ```

The terminal build writes a regular `dist/` directory inside Debian. The in-page preview instead uses a bounded JavaScript/CSS bundle built with `vite.preview.mjs`. It doesn't run a Vite development server, proxy arbitrary HTTP, or support HMR, server-side apps, or external resources. Only run code you trust: a preview executes the project's scripts in a sandboxed frame, not in the workspace page, and isn't a security boundary for importing unknown projects. Neither Node nor npm needs to be installed on the end user's device.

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

## Try the shared React Dev Container (local only)

This opt-in workflow reads the same [`devcontainer.json`](react-starter/.devcontainer/devcontainer.json) as the desktop [VS Code procedure](../docs/usage.md#ブラウザ版と同じ-reactvite-プロジェクトを試す). It is limited to the bundled, digest-pinned ARM64 Node/React/Vite sample: no project import, arbitrary images, lifecycle hooks, Features, Dockerfile or Compose. No Docker Desktop or host Docker Engine is needed for this browser workflow.

On a Linux build machine with Bash, `curl`, `dpkg-deb`, and Node.js, prepare the local, optional Docker assets:

```sh
npm run prepare:assets
npm run prepare:devcontainer
npm run dev
```

1. At `http://127.0.0.1:5173` (or the VSIX workspace URL), press **Start Debian + React Dev Container**. The default allowlist covers npm and Docker Hub. To start Debian first and set up Docker later, select **Enable Dev Containers for this boot** and then use **Start Debian** → **Start React Dev Container**.
2. Wait for setup to finish. Docker runs inside Debian, pulls the pinned image, installs lockfile dependencies, and starts Vite on the Debian guest's loopback port 5173. The workspace checks that it serves transformed JSX; it does not open a host port.
3. Edit `devcontainer/src/App.jsx` or CSS, **Save file**, then **Build container preview**. This renders a Vite build made inside the container in the browser's sandboxed preview, not a live HMR tunnel. The source files remain in the browser profile after **Stop Debian**; the Docker layers and dependencies are temporary and are fetched again in a new Debian session. Use the editor (or the Debian filesystem) to change source; the container mounts that source read-only.
4. **Dev Container shell** opens a non-root shell in the running container. Use distinct, trusted browser origins for real projects; the local relay is not a public service.

These artifacts are for local verification only, not for redistribution. To run the integration test after building and installing Playwright Chromium, use `WLC_TEST_DEVCONTAINER=1 npm run test:e2e -- test/devcontainer-browser.spec.mjs`.

## Older Docker proof of concept

The [browser Docker probe](probes/browser-docker/README.md) runs a fixed React/Vite fixture inside Docker in the browser's Debian VM. It is for local verification only; it does not install or enable Docker in the normal browser workspace. Use the separate opt-in workflow above to test the shared Dev Container. An optional public-registry pull probe is separate from the offline proof and is not a general container networking guarantee. This legacy probe does not demonstrate support for arbitrary Dev Containers.

## Static hosting and limits

Run `npm run build` after preparing assets to assemble `dist/`. Serve it on HTTPS (or localhost for local tests), including support for byte ranges on `debian.erofs` and correct MIME types for JavaScript modules and `.wasm`. The local dev and preview servers set COOP/COEP; a static host can set the same headers. Serve application code, the disk image and the optional React archive from the same origin. Serve `react-starter.tgz` as gzip (or generic binary); it is already compressed. You must resolve redistribution requirements for the generated payload before hosting it for others; see [distribution notes](../docs/distribution.md). This project does not auto-deploy the browser workspace.

The browser must support WebAssembly JSPI, Web Workers, Web Locks and Origin Private File System (OPFS). Storage is tied to the site origin and browser profile. It is not a backup, and site-data deletion, private browsing, or browser storage eviction can remove it. Use a dedicated origin and keep important files elsewhere.

Without the optional local relay, package managers cannot reach external registries. This MVP does not precache every asset for a disconnected cold start. The **HTML** preview issues a bounded HTTP request for `/` on guest port `5173` through vsock, not a host-level port forward. It builds a sandboxed passive HTML view with no guest scripts, linked assets, styles, forms, external navigation, or HMR. Project import/export, arbitrary npm/apt installs, .NET and general framework tooling are future work.

## Test the production-style browser build

```sh
npm ci
npm run prepare:assets
npm run prepare:react
npm run build
npx playwright install chromium
npm run test:e2e
```

For an existing JSPI-compatible Chromium binary, set `PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH`. The test serves real build output from localhost and boots real Debian, then checks file edits, a shell write, safe preview, multi-tab exclusion and persistence after a page reload. A second test installs and builds in the real guest, interacts with React, edits and rebuilds a component, checks a Vite error, and verifies the source persists. The tests block external browser requests.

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
you opened it, copy your unsaved edits and reload before saving. The sample
rebuild preview does not run this checkout. Start the app in its terminal,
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
