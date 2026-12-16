# Wasm Linux Containers

[日本語で読む](README.ja.md)

**Run Debian 13 ARM64 from desktop VS Code, or develop in a browser workspace. One VSIX gives you both.** No WSL, Hyper-V, or Docker Desktop required.

## Install and choose how to work

1. Build `wasm-linux-containers-browser.vsix` on Linux using the [build guide](web/README.md#package-the-browser-workspace-as-a-vsix). The build needs Node.js 24.20+ and internet access. There is no published VSIX yet.
2. In desktop VS Code 1.96+, open Extensions → **…** → **Install from VSIX…** and select the file.
3. Open a trusted local folder and use the Command Palette to choose a workflow:

| Command                                           | What opens                                                                                           | Where your files live                                                                                                                   |
| ------------------------------------------------- | ---------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| **Start Linux**                                   | A Debian shell in the VS Code integrated terminal                                                    | Your local folder is shared with Debian at `/work`. You continue editing on the host in VS Code.                                        |
| **Wasm Linux Containers: Open Browser Workspace** | An editor, Debian terminal, and preview in an external Chromium browser at `http://127.0.0.1:41724/` | Files saved in the browser live in that browser profile and origin. They do not automatically sync with `/work` or your VS Code folder. |

The browser workspace runs Linux in a Web Worker on your device. It is not a VS Code Webview or a `vscode.dev` extension. You can also [run the workspace directly from source](web/README.md#run-locally) without VS Code. Using the bundled VSIX does not require installing Node.js on your system or starting Vite separately.

## Browser: try React/Vite in Docker

1. In the browser workspace, click **Start Debian + React Dev Container**. It boots Debian, starts Docker inside it, and prepares the bundled ARM64 React/Vite sample. Setup needs internet access for the pinned image and npm dependencies.
2. Edit `devcontainer/src/App.jsx`, click **Save file**, then **Build container preview**. The right pane shows the build in a sandboxed preview. Use **Stop Debian** before closing the VS Code window that launched it. Saved source survives a restart in the same browser profile and URL; Docker state does not.
3. For a lighter workflow without Docker, choose **Start Debian** → **Set up React/Vite**, then save changes and use **Build React preview**.

Local builds enable a restricted outbound relay by default, including npm and Docker Hub. Uncheck it before boot to go offline. Static hosting has no relay. Run only trusted workspace code. See the [relay policy](web/README.md#optional-outbound-relay-for-local-development) and [shared sample guide](web/README.md#try-the-shared-react-dev-container-local-only).

The browser Docker workflow is for the supplied sample, not arbitrary project import or Compose. The preview rebuilds on demand: it does not provide HMR, proxy arbitrary HTTP backends, or expose a local app publicly.

## Desktop VS Code: share files, run Docker, or forward a port

![Illustration of the VS Code command palette and Debian terminal showing the shared /work folder](docs/media/start-linux.png)

_Illustration of the desktop workflow, not a screenshot._

- **Start Linux** runs a temporary Debian guest with read-only `/work`. On first use it downloads and caches a managed Node.js runtime and Debian without changing your system PATH. Run `uname -m` (expect `aarch64`) and `ls /work` to check the guest. Stop it with `sudo poweroff`.
- **Start Linux (Choose Options)** lets you make `/work` writable or keep guest data after a reboot. These are separate choices; writes to a writable `/work` go straight to the host folder.
- **Wasm Linux Containers: Start Linux with Docker** installs Docker Engine inside Debian on first use and reuses a per-folder persistent disk. The native path is documented for Windows 11 x64 and Linux x64. See [desktop usage](docs/usage.md#docker-を使う).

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
- [Distribution checklist](docs/distribution.md): the combined VSIX is the only release candidate. Verification builds it without uploading it; GitHub Releases and Marketplace publication are not yet available.

## License

[MIT](LICENSE) applies to the original code. Bundled third-party components keep their own licenses. See [third-party materials](THIRD-PARTY-NOTICES.md) and the [distribution checklist](docs/distribution.md).
