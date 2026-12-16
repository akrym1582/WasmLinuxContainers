# Wasm Linux Containers

[日本語で読む](README.ja.md)

Run Debian 13 ARM64 without WSL, Hyper-V, or Docker Desktop. Install one VSIX in desktop VS Code, then choose where to work: your existing VS Code folder, or a separate workspace in a Chromium browser.

## Install

1. Download the combined `wasm-linux-containers-browser-*.vsix` from [GitHub Releases](https://github.com/akrym1582/WasmLinuxContainers/releases). If no VSIX is listed yet, you can [build it locally](web/README.md#package-the-browser-workspace-as-a-vsix).
2. In desktop VS Code 1.96 or later, open **Extensions** → **…** → **Install from VSIX…** and select the file.
3. Open a trusted local folder. Use the Command Palette to choose one of the commands below.

The desktop Linux workflow is documented for Windows 11 x64 and Linux x64. The browser workspace also requires a [compatible Chromium browser](web/README.md#static-hosting-and-limits). You do not need to install Node.js or start a Vite server on your computer.

## Choose where to open your project

- **Work on your own project → Start Linux in desktop VS Code.** Your open folder appears in Debian at `/work`. Keep editing it in VS Code while running Linux commands in the integrated terminal. Debian sees it as read-only by default; use **Start Linux (Choose Options)** if Debian tools need to write back. Writes to a writable `/work` change the files on your computer.
- **Open a separate workspace in your browser → Wasm Linux Containers: Open Browser Workspace.** A browser tab opens at `http://127.0.0.1:41724/` with its own editor, Debian terminal, and preview. Click **Start Debian** or **Start Debian + React Dev Container**. Linux runs locally in that tab. Opening the workspace does not copy your VS Code folder into it.

### What the browser workspace can do

Use the bundled Git in the Debian terminal to clone your own project. The sample buttons are only for trying the extension and do not copy files from your computer.

- **Files:** Click **Save file** and finish with **Stop Debian**. Reopen the same URL in the same browser profile to resume. Files are not synced to VS Code or `/work`. A different port or browser profile opens separate storage. Clearing site data can delete your work, so keep a copy of important files elsewhere.
- **Editing:** The built-in editor handles UTF-8 files up to 512 KiB each. Work on other files from the Debian terminal. For your usual VS Code extensions, language tools, and debugger, use desktop VS Code.
- **Web apps:** For your own web app, [forward its guest port](web/README.md#open-a-running-guest-app-locally) to open it on this computer. The forward carries HTTP and WebSocket, including Vite updates on save. It does not expose a public URL. The sample preview still uses a manual build.
- **Connections from Debian:** When launched locally, the relay lets Debian tools reach services on private LAN IPv4 addresses (such as `192.168.1.20:8080`) and allowed public domains. It cannot reach a host service bound only to `127.0.0.1`. This is outbound access from Debian, not port forwarding into Debian. [Relay details](web/README.md#optional-outbound-relay-for-local-development)
- **Docker:** The browser can run the included React example or [start a trusted project from its own image-based Dev Container configuration](web/README.md#start-a-dev-container-for-your-own-project). Put the project inside Debian first. The browser does not mount folders from your computer and does not support Dockerfile, Compose, or automatic lifecycle commands. Docker layers are prepared again after restart.
- **Where it opens:** The workspace runs in a separate browser tab launched by desktop VS Code. It does not open in a VS Code editor tab, and this VSIX cannot be installed in `vscode.dev`. Developers can [run the workspace directly from source](web/README.md#run-locally) without VS Code.

## Browser: develop your own project

1. Open **Wasm Linux Containers: Open Browser Workspace** from desktop VS Code. Enable **Dev Containers for this boot** if your project uses one, then choose **Start Debian**.
2. Run `git clone <HTTPS-repository-URL>` in the Debian terminal. For an [image-based ARM64 Dev Container](web/README.md#start-a-dev-container-for-your-own-project), enter the cloned folder name and choose **Start Project Dev Container**.
3. After starting a project Dev Container, choose a file in **Workspace file**, edit it, and select **Save file**. For other projects, edit from the Debian terminal. Start your app from the terminal and select **Forward guest port** → **Open forwarded app** to test it locally. Use Git to commit and push your changes.

## Browser: try React/Vite in Docker

1. In the browser workspace, click **Start Debian + React Dev Container**. It boots Debian, starts Docker inside it, and prepares the bundled ARM64 React/Vite sample. Setup needs internet access for the pinned image and npm dependencies.
2. Edit `devcontainer/src/App.jsx`, click **Save file**, then **Build container preview**. The right pane shows the build in a sandboxed preview. Use **Stop Debian** before closing the VS Code window that launched it. Saved source survives a restart in the same browser profile and URL; Docker state does not.
3. For a lighter workflow without Docker, choose **Start Debian** → **Set up React/Vite**, then save changes and use **Build React preview**.

Local builds enable a restricted outbound relay by default, allowing npm, Docker Hub, and the primary HTTPS hosts for GitHub and Azure Repos. Uncheck it before boot to go offline. Static hosting has no relay. Run only trusted workspace code. See the [relay policy](web/README.md#optional-outbound-relay-for-local-development) and [shared sample guide](web/README.md#try-the-shared-react-dev-container-local-only).

## Desktop VS Code: share files, run Docker, or forward a port

![Illustration of the VS Code command palette and Debian terminal showing the shared /work folder](docs/media/start-linux.png)

_Illustration of the desktop workflow, not a screenshot._

- **Start Linux** runs a temporary Debian guest with read-only `/work`. On first use it downloads and caches a managed Node.js runtime and Debian without changing your system PATH. Run `uname -m` (expect `aarch64`) and `ls /work` to check the guest. Stop it with `sudo poweroff`.
- **Start Linux (Choose Options)** lets you make `/work` writable or keep guest data after a reboot. These are separate choices; writes to a writable `/work` go straight to the host folder.
- **Start Linux with Docker** installs Docker Engine inside Debian on first use and reuses a per-folder persistent disk. The native path is documented for Windows 11 x64 and Linux x64. See [desktop usage](docs/usage.md#docker-を使う).

To open a containerized HTTP service on the host, configure forwarding before boot:

```json
{ "wasmLinuxContainers.forwards": ["18081:8080"] }
```

Start Linux with Docker, then run `docker run --rm -p 8080:80 nginx:alpine` in Debian. Open `http://127.0.0.1:18081/` on the host. This forwards a local port, not a public endpoint. The [Docker and HTTP forwarding CI probe](https://github.com/akrym1582/WasmLinuxContainers/actions/runs/49716081612) tested the nginx path.

To open the same React/Vite sample in Microsoft Dev Containers:

1. Follow the [Remote - SSH procedure](docs/usage.md#ブラウザ版と同じ-reactvite-プロジェクトを試す) to connect to Debian with guest Docker. Open the sample folder `~/react-vite` in the SSH window.
2. Run **Dev Containers: Reopen in Container**. In the container terminal, run `npm ci`, then `npm run dev -- --host 0.0.0.0`.
3. Open port 5173 from the VS Code **Ports** view to test the actual HTTP UI and edit the source. The standard Dev Containers CLI sample is tested in CI; the combined Remote - SSH and Dev Containers GUI workflow is not yet verified.

With the ordinary native terminal commands, the VS Code language server and debugger remain on the host.

## More information

- [Browser workspace guide](web/README.md): compatible browsers, persistent storage, preview behavior, and relay controls.
- [Desktop guide](docs/usage.md): CPU/memory, file watchers, offline local builds, and Remote - SSH experiments.
- [Verification record](docs/verification.md): what's been tested on Windows and Linux and what's still unverified.
- [Distribution checklist](docs/distribution.md): building and publishing the combined VSIX.

## License

[MIT](LICENSE) applies to the original code. Bundled third-party components keep their own licenses. See [third-party materials](THIRD-PARTY-NOTICES.md) and the [distribution checklist](docs/distribution.md).
