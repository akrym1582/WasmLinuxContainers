import { spawnSync } from "node:child_process";
import { cp, mkdir, rm, stat } from "node:fs/promises";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));
const dist = resolve(root, "web/dist");
const out = resolve(root, "out");
const app = resolve(out, "browser-web");
const relay = resolve(out, "browser-relay");
for (const file of [
  "index.html",
  "debian.erofs",
  "runtime/web.mjs",
  "react-starter.tgz",
  "devcontainer/engine.tgz",
  "devcontainer/runtime.json",
]) {
  if (!(await stat(resolve(dist, file)).catch(() => null))?.isFile())
    throw new Error(
      "Incomplete web/dist. Prepare Debian, React and Dev Container assets on Linux, then run the web build.",
    );
}
for (const dir of [app, relay]) {
  if (await stat(dir).catch(() => null))
    throw new Error(`Refusing to replace existing staging directory: ${dir}`);
}

try {
  await mkdir(app);
  await mkdir(relay);
  await cp(dist, app, { recursive: true });
  for (const file of ["server.mjs", "policy.mjs"])
    await cp(resolve(root, "web/relay", file), resolve(relay, file));
  const vsce = resolve(root, "node_modules/@vscode/vsce/vsce");
  const result = spawnSync(
    process.execPath,
    [
      vsce,
      "package",
      "--skip-license",
      "--out",
      "wasm-linux-containers-browser.vsix",
    ],
    { cwd: root, stdio: "inherit" },
  );
  if (result.error) throw result.error;
  process.exitCode = result.status ?? 1;
} finally {
  await Promise.all(
    [app, relay].map((dir) => rm(dir, { recursive: true, force: true })),
  );
}
