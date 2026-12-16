# Wasm Linux Containers

- The browser workspace in `web/` is the main product. It runs Debian in a Web Worker and is a standalone web app, not a `vscode.dev` extension. Keep the optional desktop extension and its root npm project separate. Do not require WSL, Hyper-V, or Docker Desktop for browser development.
- Use Node.js 24.20+ for source builds. Install from the appropriate lockfile with `npm ci --ignore-scripts`; run explicit asset preparation only for the workflow under test. Keep generated images, runtime archives, VSIX files, and browser test artifacts out of Git.
- Keep static deployments offline and preserve the local relay's loopback and trusted-code boundaries. Restricted public egress uses the documented allowlist, private IPv4 LAN access can be disabled separately, and an unrestricted `*` policy must never be enabled for a guest without confirmation. Do not turn the local relay into a public service. See [browser networking](web/README.md#optional-outbound-relay-for-local-development).
- Browser Dev Containers currently support the bundled, digest-pinned ARM64 React/Vite sample, not general project import. Preserve the distinction between saved source files and temporary Docker state, and between rebuild-based previews and HMR.
- Update the relevant [browser guide](web/README.md), [desktop guide](docs/usage.md), or [verification notes](docs/verification.md) when behavior or verified support changes. Keep user-facing instructions browser-first.
- Report checks against the exact PR head and say what was skipped. A unit test, simulated TCP endpoint, CLI run, or package build does not establish real GUI, database, guest boot, or operating system coverage.
- Build artifacts are for local verification until the [distribution checklist](docs/distribution.md) is satisfied. Do not publish artifacts, deploy the browser app, or merge a PR without authorization for that action and scope.

## Repository skills

- [$wlc-browser-verification](.agents/skills/wlc-browser-verification/SKILL.md): Chromium, Debian, storage, previews, relay and browser Dev Container checks.
- [$wlc-desktop-verification](.agents/skills/wlc-desktop-verification/SKILL.md): desktop extension, VSIX packaging and actual VS Code/guest checks.
