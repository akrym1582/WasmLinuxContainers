# Browser Docker experiment (opt-in)

This proof boots the same pinned unkernel / Debian 13 ARM64 used by the browser workspace in Chromium. Docker Engine and the Vite build are inside that Debian VM, not on the host OS, and Chromium renders the built React output. This is deliberately not a general Docker feature or a supported sandbox for untrusted projects.

## Run locally on a Linux test host

Requirements: Node 24.20 or later, a JSPI-capable Chromium, Python 3, Bash, curl, and dpkg-deb. Network access on the **build host only** is needed to prepare fixed artifacts. No host Docker installation is required.

From `web/`:

```sh
npm ci --ignore-scripts
npm run prepare:assets
node scripts/prepare-react.mjs
npx playwright install chromium
bash probes/browser-docker/run.sh
```

Set `PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH` to use a locally available Chromium headless shell. The probe binds the static server to host loopback only. Change its port with `WLC_PROBE_PORT` if 4291 is busy. The Debian package paths and SHA-256 digests are pinned in `debs.lock` from the signed Debian trixie ARM64 index. If a pinned version is removed from the live mirror, set `WLC_DEBIAN_ARCHIVE` to the corresponding immutable archive prefix (for this capture, `https://snapshot.debian.org/archive/debian/20261216T000000Z` is the date to search; use the retained timestamp that contains the exact locked paths). Hash checks never fall back to newer package versions. No downloaded asset is committed or published.

## What it exercises

- Boot Debian in a Chromium Worker at one vCPU / 2048 MiB; use a dedicated, disposable Docker Unix socket and local package archive. Guest internet, bridge, forwarding, and iptables are not enabled.
- Import a local BusyBox filesystem, and run an ARM64 container with `--pull never --network none`.
- Construct a small local Node image from Debian shared libraries and immutably mount the pinned Node executable from the prepared guest fixture, instead of copying its large binary into the image layers. The Vite container runs as uid 1000 with a guest-only project bind mount and `--network none`.
- Run Vite, render the React output in the same limited iframe renderer as the workspace, click the React counter, edit the JSX and rebuild without contacting an external registry.
- For the dev-server smoke only, use Debian's own loopback to bind `127.0.0.1:5173` and verify the transformed JSX through unkernel's browser `vm.fetch`. No host OS Docker socket, daemon TCP listener, or host port forward is used.

Engine files, image layers and the disposable development fixture are **ephemeral guest tmpfs data** for this test. An earlier attempt to store the full engine plus a duplicated Node layer on OPFS exceeded Chromium's quota and made the ext4 data filesystem read-only. The test kernel reports no Docker-enforced CPU or memory quotas; the VM itself has the configured memory limit. OPFS-backed Docker data persistence, production sandboxing, general images, Docker Hub/Compose/BuildKit, arbitrary mounts, and Vite HMR through the UI are not covered. This setup requires separate product and redistribution review before publishing any binary payload; see [distribution notes](../../../docs/distribution.md).

### Optional Docker Hub pull

With the runtime assets prepared and Playwright Chromium installed, run
`bash probes/browser-docker/run-hub.sh` from `web/`. This uses the same
local-only Wisp relay and default allowlist as the workspace. A disposable
Debian guest starts Docker with empty storage, pulls the pinned official
Linux ARM64 BusyBox image anonymously, checks the digest and architecture,
then runs it with container networking disabled. It also checks that an
unlisted HTTPS host stays blocked. The browser does not request the image
directly. This probe does not verify networking from running containers,
private registries, or persistent Docker storage.
