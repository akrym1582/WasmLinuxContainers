# Wasm Linux Containers

**[日本語版 README](README.ja.md)**

Run Debian 13 ARM64 with WebAssembly in VS Code. You can use a Linux terminal without installing WSL, Hyper-V or Docker Desktop.

## Quick start

Run **Wasm Linux Containers: Open in Debian** from the Command Palette.

In this development build, use **Debian → Debian Launch Options…** in the status bar for other modes. Before the status bar appears, search for **Debian Launch Options** in the Command Palette. Opening this menu starts nothing. Existing shortcuts still work. Published v0.0.10 lists the older launch commands directly and offers read-only first.

- **Desktop** — Open one trusted local folder. Check the path. **Open read/write** is the primary action and lets Debian change or delete the original files on your PC. Choose **Open read-only** to prevent writes. Cancel or press Esc to leave without starting Debian or saving a choice. In the integrated terminal run `cd /work`. To change your choice, run `sudo poweroff`, wait for **Stopped**, then choose **Forget Debian Folder Permission**. The guest is temporary. Your PC files and folder permission survive a restart. Files outside `/work` in Debian are discarded and you need to reinstall guest tools. To keep a guest environment, use **Debian Launch Options → Start Linux (Choose Options)** and choose persistent storage before installing tools. **Open in Debian** leaves existing disks alone.
- **[vscode.dev](https://vscode.dev/)** — Use Chromium. The Debian folder and terminal share `~/workspace` in browser storage. No PC folder is copied or mounted. Save and choose **Stop** before closing the tab. Back up files before clearing site data.
- **Resume** — Run **Open in Debian** again in the same desktop folder or browser profile and origin. An existing terminal is brought forward. Click **Debian** in the status bar to reconnect, stop or view logs. On desktop, **Terminal started** means the terminal process is attached. Wait for the shell prompt. For a supported Dev Container, stop first and select **Debian Launch Options → Start Linux with Dev Container**. **Open Browser Workspace** remains a separate desktop option.
- **For a .NET 10 project**, see [C# editing and debugging](#browser-members). Check that your build includes **Manage Guest .NET**.

**If using a persistent guest**, before closing or reloading the window, run `sudo poweroff` in the desktop Debian terminal and wait for **Stopped**. VS Code may close without asking. If a lock remains, stop the owning guest. If you cannot identify it, keep the lock and use **Debian Launch Options → Start Linux** (temporary, read-only). Only after all windows and guest processes have exited and you have backed up `data.img`, remove just the empty `active.lock` directory at the location shown. Never delete the disk image.

| Where you start                    | Support                   | Where you work                                                                   |
| ---------------------------------- | ------------------------- | -------------------------------------------------------------------------------- |
| Desktop VS Code                    | Included in the VSIX      | Edit a local folder in VS Code; run Debian in the integrated terminal.           |
| Chromium opened by desktop VS Code | Included in the same VSIX | Work in a separate local browser tab with its own editor, terminal, and storage. |
| `vscode.dev`                       | Experimental              | Edit guest files in Explorer and run Debian in the integrated terminal.          |

## Install

Install **Wasm Linux Containers** (`ymknr1582.wasm-linux-containers`) from the Marketplace in desktop VS Code 1.96 or later or in [vscode.dev](https://vscode.dev/). For manual installation, [download the v0.0.10 VSIX](https://github.com/akrym1582/WasmLinuxContainers/releases/download/v0.0.10/wasm-linux-containers-browser-0.0.10.vsix) and select **Extensions** → **…** → **Install from VSIX…**.

**Corresponding source for v0.0.10** — Download [Debian, Git and Docker sources](https://github.com/akrym1582/WasmLinuxContainers/releases/download/v0.0.10/wasm-linux-containers-debian-sources-0.0.10.tar.gz) and [kernel, runtime and other sources](https://github.com/akrym1582/WasmLinuxContainers/releases/download/v0.0.10/wasm-linux-containers-other-sources-0.0.10.tar.gz) without signing in. Check out [the v0.0.10 source tag](https://github.com/akrym1582/WasmLinuxContainers/tree/v0.0.10) and follow the [build instructions](https://github.com/akrym1582/WasmLinuxContainers/releases/tag/v0.0.10) for the extension and bundled components.

### Working in vscode.dev (experimental)

Use Chromium with WebAssembly JSPI, Web Locks and embedded storage allowed for the extension host. In a trusted workspace, choose **Open in Debian** to edit `/home/user/workspace` in Explorer. For just a shell, choose **Debian Launch Options → Terminal only**. The same menu offers **Open Debian Folder** for the previous Explorer workflow. Save files and run **Stop** before closing the tab. Reopen with the same browser profile and origin to recover files from OPFS. Clearing site data can erase them.

- Git works locally. **Import Public GitHub Snapshot** creates a local baseline. Review committed changes before **Publish Committed Snapshot Changes**, which checks the original branch SHA. Authenticated updates are unverified. Normal remote Git commands are unavailable.
- For trusted projects, **Restore Guest npm Dependencies** downloads pinned ARM64 tools and lockfile packages on demand. Use **Run Guest Vite** and **Preview Guest Port** on the same port. React hot updates work for supported projects.
- **Manage Guest Compose Project** requires the pinned ARM64 plugin and trusted Linux ARM64 image archives with independently checked hashes. Only isolated internal projects are supported. **Before stopping Debian, run backup and verify the SQL dump.** Docker data is temporary. After restart, reload the plugin and images, bring services up and restore trusted SQL into an empty PostgreSQL database.

The guest has no host filesystem access, default external relay or general LAN, SSH or TCP access. This is a limited workflow without full Dev Containers support. See [limits](web/README.md#web-extension-development-builds) and [sideload verification](docs/verification.md#web-development-checks). A fresh Marketplace install of v0.0.5 and an upgrade from v0.0.4 both retained workspace files after restart. Fresh Marketplace installs of v0.0.6 and v0.0.7 also retained a workspace file after reopening Chromium.

### Desktop setup

**Bundled Debian in v0.0.10.** Desktop and browser use the same single read-only Debian image in the VSIX. Desktop launch commands use VS Code’s built-in Node.js by default and verify the image size and SHA-256 locally. They no longer need the external distribution list or a separate Debian download. If the image is missing or damaged, reinstall the extension. Keep existing disks and caches.

Desktop disks and browser OPFS storage stay separate. The browser still fetches extension assets, and Docker images and project dependencies may require network access. If Windows **Start Linux** fails, open **Wasm Linux Containers: Show Log** and share only the diagnostic line and exit code. We tested ordinary startup on Windows Server 2025 x64. The reported Windows 11 environment and Windows Docker and Dev Container launches remain unverified. See [verification details](docs/verification.md#desktop-v008).

Open a trusted local folder. Use the Command Palette to choose one of the commands below.

The desktop Linux workflow is documented for Windows 11 x64 and Linux x64. The browser workspace also requires a [compatible Chromium browser](web/README.md#static-hosting-and-limits). You do not need to install Node.js or start a Vite server on your computer.

## Choose where to open your project

- **Work on your own project → Open in Debian in desktop VS Code.** Check the folder and choose whether Debian can write to it. Edit in VS Code and run commands in the integrated terminal at `/work`.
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

<a id="browser-members"></a>

## C# editing and debugging in vscode.dev (experimental)

1. Run **Open in Debian** and bring your own trusted C# or ASP.NET Core project into the workspace, for example with **Import Public GitHub Snapshot**. Keep the project and its libraries inside the folder. Only approve projects you trust. MSBuild can run project code in Debian.
2. Run **Manage Guest .NET** → **info**. Import ICU and the Linux ARM64 .NET 10 SDK if needed. Use **Select project** to pick the app’s `.csproj` and `net10.0`. Import the required NuGet packages, including dependencies, then choose **restore**. See [tool versions and setup](docs/usage.md#guest-dotnet).
3. Choose **Browser C# members (experimental)** and wait for the ready message. After an object or type, type a dot and press Ctrl+Space. Look for **WLC Roslyn** beside a suggestion. VS Code can show other suggestions even when this provider finds no matches. A browser Worker looks up members using the sources and references resolved in Debian, including open unsaved C# buffers. In one vscode.dev test with dependencies already restored, preparation in Debian and transfer took about 3½ minutes. The first lookup took another 1.6 seconds after the Worker started and loaded references. Rerun the command after a project, dependency or terminal change. Use **Stop C#** to cancel.
4. For definitions and diagnostics, use **Import LS** and **Start C#** instead. The guest language server can take tens of minutes to respond. For debugging, use **Import DBG**, select the runnable project, save all changes, set a breakpoint and press F5 in a Debian C# file. Choose **Build and debug** to run a fresh build in Debian.

Browser member lookup does not run analyzers or source generators. It can miss generated members. See [scope and refresh rules](docs/usage.md#browser-members) and [measurements](docs/verification.md#browser-members).

## Browser networking

Local builds enable a restricted outbound relay by default, allowing npm, Docker Hub, and the primary HTTPS hosts for GitHub and Azure Repos. Uncheck it before boot to go offline. Static hosting has no relay. Run only trusted workspace code. See the [relay policy](web/README.md#optional-outbound-relay-for-local-development).

## Desktop VS Code: share files, run Docker, or forward a port

All four desktop **Start Linux** commands, including Docker and Dev Container, use VS Code’s built-in Node.js 24.20 or later with working WebAssembly JSPI by default. If the check fails, update VS Code. You can explicitly set `wasmLinuxContainers.nodePath` to an absolute path to a compatible executable. The extension never downloads a host Node.js runtime or falls back to an old runtime cache. The combined VSIX reuses its verified Debian image for all four commands. Only the desktop-only build downloads Debian on first use. Docker packages, container images and tools such as Node.js for Vite inside Debian are separate downloads.

To start your own image-based ARM64 `.devcontainer/devcontainer.json` in the desktop terminal, open a trusted project folder and choose **Debian Launch Options → Start Linux with Dev Container**. This uses the same image-based configuration subset as the browser workspace. It does not attach the VS Code extension host to the container. See the [desktop project guide](docs/usage.md#自分のプロジェクトを-dev-container-で開く).

![Illustration of the VS Code command palette and Debian terminal showing the shared /work folder](docs/media/start-linux.png)

_Earlier desktop palette. Find Start Linux under Debian Launch Options in this build._

In **Debian Launch Options** on desktop, stop any running guest before switching modes.

- **Start Linux** ignores saved write access and runs a temporary Debian guest with read-only `/work`. Run `uname -m` (expect `aarch64`) and `ls /work` to check the guest. Stop it with `sudo poweroff`.
- **Start Linux (Choose Options)** lets you make `/work` writable or keep guest data after a reboot. These are separate choices; writes to a writable `/work` go straight to the host folder.
- **Start Linux with Docker** installs Docker Engine inside Debian on first use and reuses a per-folder persistent disk. The native path is documented for Windows 11 x64 and Linux x64. See [desktop usage](docs/usage.md#docker-を使う).

To open a containerized HTTP service on the host, configure forwarding before boot:

```json
{ "wasmLinuxContainers.forwards": ["18081:8080"] }
```

Choose **Debian Launch Options → Start Linux with Docker**, then run `docker run --rm -p 8080:80 nginx:alpine` in Debian. Open `http://127.0.0.1:18081/` on the host. This forwards a local port, not a public endpoint. The [Docker and HTTP forwarding CI probe](https://github.com/akrym1582/WasmLinuxContainers/actions/runs/49716081612) tested the nginx path.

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
