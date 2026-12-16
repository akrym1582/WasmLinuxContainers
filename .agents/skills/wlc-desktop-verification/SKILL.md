---
name: wlc-desktop-verification
description: Verify or review WasmLinuxContainers changes to the desktop VS Code extension, Linux startup, persistence, file sharing, port forwarding, Docker setup, or VSIX and offline packaging. Not for browser-only changes.
---

# Verify the desktop extension

1. Read the relevant section in `docs/usage.md` and the checks in `.github/workflows/ci.yml`. From the repository root run:

   ```sh
   npm ci --ignore-scripts
   npm run format:check
   npm run lint
   npm run package
   ```

   Packaging compiles and runs unit tests. Check the VSIX contains the expected runtime and does not contain repository agent instructions. The regular desktop package should not contain browser workspace assets; if a separate browser bundle is offered, validate it separately with the browser verification skill. For offline packaging, follow the documented local-only procedure and validate the resulting artifact separately.

2. For runtime changes, use an isolated VS Code profile and a disposable trusted folder. Install the generated VSIX and invoke the actual command in the extension. Verify only what the change affects: real Debian boot (`uname -m`), host/guest sharing and access mode, restart persistence, loopback port forwarding with a harmless sample service, or the guest Docker command. Use the manual workflow inputs for available runner probes; a direct terminal probe is not evidence of GUI coverage.
3. Record the exact commit, host OS and whether the test used the GUI, a CLI probe, or packaging only. Report Windows and Linux independently. If the shared React/Vite config changed, also check the standard Dev Containers CLI job in Browser CI, without claiming it verifies Remote - SSH or Reopen in Container in a real UI.
4. Do not publish a VSIX or release from this verification workflow.
