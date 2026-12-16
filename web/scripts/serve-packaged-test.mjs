// Test-only entry point for the already extracted VSIX. It uses the same
// launcher as the actual extension and none of the Vite development server.
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

const root = process.env.WLC_TEST_PACKAGED_EXTENSION;
if (!root)
  throw new Error(
    "Set WLC_TEST_PACKAGED_EXTENSION to the extracted extension directory.",
  );
const { startBrowserWorkspace } = await import(
  pathToFileURL(resolve(root, "out/browser-workspace.mjs")).href
);
const server = await startBrowserWorkspace(root, {
  port: 4173,
  allow: process.env.WLC_RELAY_ALLOW,
  lan: process.env.WLC_RELAY_LAN,
});
console.log(server.url);
for (const event of ["SIGINT", "SIGTERM"]) {
  process.once(event, () => server.dispose());
}
