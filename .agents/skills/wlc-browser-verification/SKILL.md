---
name: wlc-browser-verification
description: Verify or review WasmLinuxContainers changes to the browser workspace, Debian boot and persistence, React/Vite previews, outbound relay, or the shared browser Dev Container. Not for desktop-only VSIX changes.
---

# Verify the browser workspace

Use `.github/workflows/browser.yml` as the source of truth for the current CI commands. Run from `web/` unless noted. Test the smallest relevant layer first; select all affected integration cases before reporting the result.

1. Run `npm ci --ignore-scripts`, `npm run test:relay`, and `node --test unit/*.test.mjs`. Unit coverage alone does not verify a browser boot or live network access.
2. For the baseline real-browser workflow, run `npm run prepare:assets`, `npm run prepare:react`, `npm run build`, and `npx playwright install chromium` (use `--with-deps` on a disposable runner when needed). Run `WLC_RELAY_ALLOW='' npm run test:e2e`. Compare the Debian shell, edit/save, preview and restart behavior covered by the suite; report opt-in cases separately rather than counting skipped tests.
3. For the shared ARM64 Dev Container workflow, also run `npm run prepare:devcontainer` on Linux before building, then run `WLC_TEST_DEVCONTAINER=1 npm run test:e2e -- test/devcontainer-browser.spec.mjs`. Verify the pinned image is fetched in Debian, the React/Vite preview updates after editing, and source is retained after restarting Debian. Use the workflow's separate standard Dev Containers CLI job to verify the same config on host Docker; it is not a desktop GUI test.
4. For outbound changes, select the relevant public npm, official Docker Hub and LAN checks in Browser CI. Use the suite's synthetic TCP listener on a disposable runner for LAN checks; verify offline boot and LAN opt-out as well as the allowed path. Do not probe actual LAN devices or use production credentials. A passing synthetic listener test does not verify a specific database.
5. Report the exact commit, Chromium result, which features ran with real Debian, any skipped cases, and CI links. If asset preparation or Chromium is blocked, record that blocker without substituting a mock result for a real-browser pass.
