# Wasm Linux Containers

[日本語で読む](README.ja.md)

Run Debian 13 ARM64 without WSL, Hyper-V, or Docker Desktop. One VSIX includes the desktop terminal, a separate browser workspace, and an experimental web terminal.

| Where you start                    | Support                   | Where you work                                                                   |
| ---------------------------------- | ------------------------- | -------------------------------------------------------------------------------- |
| Desktop VS Code                    | Included in the VSIX      | Edit a local folder in VS Code; run Debian in the integrated terminal.           |
| Chromium opened by desktop VS Code | Included in the same VSIX | Work in a separate local browser tab with its own editor, terminal, and storage. |
| `vscode.dev`                       | Experimental              | Edit guest files in Explorer and run Debian in the integrated terminal.          |

## Install

Install **Wasm Linux Containers** (`ymknr1582.wasm-linux-containers`) from the Marketplace in desktop VS Code 1.96 or later or in [vscode.dev](https://vscode.dev/). For manual installation, [download the v0.0.7 VSIX](https://github.com/akrym1582/WasmLinuxContainers/releases/download/v0.0.7/wasm-linux-containers-browser-0.0.7.vsix) and select **Extensions** → **…** → **Install from VSIX…**.

**Corresponding source for v0.0.7** — Download [Debian, Git and Docker sources](https://github.com/akrym1582/WasmLinuxContainers/releases/download/v0.0.7/wasm-linux-containers-debian-sources-0.0.7.tar.gz) and [kernel, runtime and other sources](https://github.com/akrym1582/WasmLinuxContainers/releases/download/v0.0.7/wasm-linux-containers-other-sources-0.0.7.tar.gz) without signing in. Check out [the v0.0.7 source tag](https://github.com/akrym1582/WasmLinuxContainers/tree/v0.0.7) and follow the [build instructions](https://github.com/akrym1582/WasmLinuxContainers/releases/tag/v0.0.7) for the extension and bundled components.

### Working in vscode.dev (experimental)

Use Chromium with WebAssembly JSPI, Web Locks and embedded storage allowed for the extension host. In a trusted workspace, choose **Open Debian Folder** to edit `/home/user/workspace` in Explorer. Choose **Start Linux** for the terminal. Save files and run **Stop** before closing the tab. Reopen with the same browser profile and origin to recover files from OPFS. Clearing site data can erase them.

- Git works locally. **Import Public GitHub Snapshot** creates a local baseline. Review committed changes before **Publish Committed Snapshot Changes**, which checks the original branch SHA. Authenticated updates are unverified. Normal remote Git commands are unavailable.
- For trusted projects, **Restore Guest npm Dependencies** downloads pinned ARM64 tools and lockfile packages on demand. Use **Run Guest Vite** and **Preview Guest Port** on the same port. React hot updates work for supported projects.
- **Manage Guest Compose Project** requires the pinned ARM64 plugin and trusted Linux ARM64 image archives with independently checked hashes. Only isolated internal projects are supported. **Before stopping Debian, run backup and verify the SQL dump.** Docker data is temporary. After restart, reload the plugin and images, bring services up and restore trusted SQL into an empty PostgreSQL database.

The guest has no host filesystem access, default external relay or general LAN, SSH or TCP access. This is a limited workflow without full Dev Containers support. See [limits](web/README.md#web-extension-development-builds) and [sideload verification](docs/verification.md#web-development-checks). A fresh Marketplace install of v0.0.5 and an upgrade from v0.0.4 both retained workspace files after restart. A fresh v0.0.6 Marketplace install also retained a workspace file after reopening Chromium.

### Desktop setup

**Windows startup diagnostics in v0.0.7.** If **Start Linux** exits unexpectedly with VS Code’s built-in Node.js, run **Wasm Linux Containers: Show Log**. Check the line immediately before the exit code. It can indicate a failed Debian download, cache write or folder share. The diagnostic omits raw error output and terminal conversations. Share only the diagnostic and exit code. The cause of the reported Windows startup failure remains unknown and unresolved.

v0.0.6 addressed a blank Windows terminal when starting Debian with VS Code’s built-in Node.js. All four desktop launch commands now use that runtime by default. **Start Linux** reached an interactive Debian prompt, read a shared file and restarted on Windows Server 2025 x64 with VS Code 1.151.0 and Node.js 24.22.3. The fix remains unverified on Windows 11 and for Docker and Dev Container launches on Windows. The Linux CI probes passed for both container modes. See [verification details](docs/verification.md#desktop-v006).

Open a trusted local folder. Use the Command Palette to choose one of the commands below.

The desktop Linux workflow is documented for Windows 11 x64 and Linux x64. The browser workspace also requires a [compatible Chromium browser](web/README.md#static-hosting-and-limits). You do not need to install Node.js or start a Vite server on your computer.

## Choose where to open your project

- **Work on your own project → Start Linux in desktop VS Code.** Your open folder appears in Debian at `/work`. Keep editing it in VS Code while running Linux commands in the integrated terminal. Debian sees it as read-only by default; use **Start Linux (Choose Options)** if Debian tools need to write back. Writes to a writable `/work` change the files on your computer.
- **Open a separate workspace in your browser → Wasm Linux Containers: Open Browser Workspace.** A browser tab opens at `http://127.0.0.1:41724/` with its own editor, Debian terminal, and preview. Click **Start Debian**. Linux runs locally in that tab. Opening the workspace does not copy your VS Code folder into it.

### What the browser workspace can do

Use the bundled Git in the Debian terminal to clone your own project. No sample project or preinstalled guest Node/npm dependencies are included.

- **Files:** Click **Save file** and finish with **Stop Debian**. Reopen the same URL in the same browser profile to resume. Files are not synced to VS Code or `/work`. A different port or browser profile opens separate storage. Clearing site data can delete your work, so keep a copy of important files elsewhere.
- **Editing:** The built-in editor handles UTF-8 files up to 512 KiB each. Work on other files from the Debian terminal. For your usual VS Code extensions, language tools, and debugger, use desktop VS Code.
- **Web apps:** For your own web app, [forward its guest port](web/README.md#open-a-running-guest-app-locally) to open it on this computer. The forward carries HTTP and WebSocket, including Vite updates on save. It does not expose a public URL.
- **Connections from Debian:** When launched locally, the relay lets Debian tools reach services on private LAN IPv4 addresses (such as `192.168.1.20:8080`) and allowed public domains. It cannot reach a host service bound only to `127.0.0.1`. This is outbound access from Debian, not port forwarding into Debian. [Relay details](web/README.md#optional-outbound-relay-for-local-development)
- **Docker:** The browser can [start a trusted project from its own image-based Dev Container configuration](web/README.md#start-a-dev-container-for-your-own-project). Put the project inside Debian first. The browser does not mount folders from your computer and does not support Dockerfile, Compose, or automatic lifecycle commands. Docker layers are prepared again after restart.
- **Where it opens:** The workspace runs in a separate browser tab launched by desktop VS Code. The separate workspace and its relay are desktop features. Developers can [run the workspace directly from source](web/README.md#run-locally) without VS Code.

## Browser: develop your own project

1. Open **Wasm Linux Containers: Open Browser Workspace** from desktop VS Code. Enable **Dev Containers for this boot** if your project uses one, then choose **Start Debian**.
2. Run `git clone <HTTPS-repository-URL>` in the Debian terminal. For an [image-based ARM64 Dev Container](web/README.md#start-a-dev-container-for-your-own-project), enter the cloned folder name and choose **Start Project Dev Container**.
3. After starting a project Dev Container, choose a file in **Workspace file**, edit it, and select **Save file**. For other projects, edit from the Debian terminal. Start your app from the terminal and select **Forward guest port** → **Open forwarded app** to test it locally. Use Git to commit and push your changes.

## Browser networking

Local builds enable a restricted outbound relay by default, allowing npm, Docker Hub, and the primary HTTPS hosts for GitHub and Azure Repos. Uncheck it before boot to go offline. Static hosting has no relay. Run only trusted workspace code. See the [relay policy](web/README.md#optional-outbound-relay-for-local-development).

## Desktop VS Code: share files, run Docker, or forward a port

All four desktop **Start Linux** commands, including Docker and Dev Container, use VS Code’s built-in Node.js 24.20 or later with working WebAssembly JSPI by default. If the check fails, update VS Code. You can explicitly set `wasmLinuxContainers.nodePath` to an absolute path to a compatible executable. The extension never downloads a host Node.js runtime or falls back to an old runtime cache. The combined VSIX reuses its verified Debian image for all four commands. Only the desktop-only build downloads Debian on first use. Docker packages, container images and tools such as Node.js for Vite inside Debian are separate downloads.

To start your own image-based ARM64 `.devcontainer/devcontainer.json` in the desktop terminal, open a trusted project folder and run **Wasm Linux Containers: Start Linux with Dev Container**. This uses the same image-based configuration subset as the browser workspace. It does not attach the VS Code extension host to the container. See the [desktop project guide](docs/usage.md#自分のプロジェクトを-dev-container-で開く).

![Illustration of the VS Code command palette and Debian terminal showing the shared /work folder](docs/media/start-linux.png)

_Illustration of the desktop workflow, not a screenshot._

- **Start Linux** runs a temporary Debian guest with read-only `/work`. Run `uname -m` (expect `aarch64`) and `ls /work` to check the guest. Stop it with `sudo poweroff`.
- **Start Linux (Choose Options)** lets you make `/work` writable or keep guest data after a reboot. These are separate choices; writes to a writable `/work` go straight to the host folder.
- **Start Linux with Docker** installs Docker Engine inside Debian on first use and reuses a per-folder persistent disk. The native path is documented for Windows 11 x64 and Linux x64. See [desktop usage](docs/usage.md#docker-を使う).

To open a containerized HTTP service on the host, configure forwarding before boot:

```json
{ "wasmLinuxContainers.forwards": ["18081:8080"] }
```

Start Linux with Docker, then run `docker run --rm -p 8080:80 nginx:alpine` in Debian. Open `http://127.0.0.1:18081/` on the host. This forwards a local port, not a public endpoint. The [Docker and HTTP forwarding CI probe](https://github.com/akrym1582/WasmLinuxContainers/actions/runs/49716081612) tested the nginx path.

To open your project in Microsoft Dev Containers:

1. Follow the [Remote - SSH procedure](docs/usage.md#remote---ssh-経由で自分のプロジェクトを開く), then open your trusted project folder in that window.
2. Run **Dev Containers: Reopen in Container**. In the container terminal, install the dependencies and start your app using its project instructions.
3. Open the app’s port from the VS Code **Ports** view to test the actual HTTP UI and edit the source. The standard Dev Containers CLI sample is tested in CI; the combined Remote - SSH and Dev Containers GUI workflow is not yet verified.

With the ordinary native terminal commands, the VS Code language server and debugger remain on the host.

## Repository layout

- [`src/`](src): desktop VS Code extension, commands, native guest and terminal lifecycle, and the local browser launcher.
- [`web/`](web): browser workspace, shared Debian runtime and local relay. [`src/browser.ts`](src/browser.ts) provides the web terminal entry point.

## More information

- [Browser workspace guide](web/README.md): compatible browsers, persistent storage, preview behavior, and relay controls.
- [Desktop guide](docs/usage.md): CPU/memory, file watchers, offline local builds, and Remote - SSH experiments.
- [Verification record](docs/verification.md): what's been tested on Windows and Linux and what's still unverified.
- [Distribution checklist](docs/distribution.md): building and publishing the combined VSIX.

## License

[MIT](LICENSE) applies to the original code. Bundled third-party components keep their own licenses. See [third-party materials](THIRD-PARTY-NOTICES.md) and the [distribution checklist](docs/distribution.md).
