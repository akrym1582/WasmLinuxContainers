import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import {
  cp,
  mkdir,
  readFile,
  readdir,
  rm,
  stat,
  writeFile,
} from "node:fs/promises";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));
const dist = resolve(root, "web/dist");
const out = resolve(root, "out");
const app = resolve(out, "browser-web");
const relay = resolve(out, "browser-relay");
const provenance = resolve(out, "browser-provenance.json");

async function digest(path: string) {
  const hash = createHash("sha256");
  for await (const part of createReadStream(resolve(root, path))) {
    hash.update(part);
  }
  return hash.digest("hex");
}

async function inventory(path: string): Promise<string[]> {
  const entries = await readdir(resolve(root, path), { withFileTypes: true });
  return (
    await Promise.all(
      entries.map((entry) => {
        const child = `${path}/${entry.name}`;
        if (entry.isDirectory()) return inventory(child);
        if (!entry.isFile()) {
          throw new Error(`Unexpected non-file in browser staging: ${child}`);
        }
        return [child];
      }),
    )
  ).flat();
}

async function hashes(paths: string[]) {
  return Object.fromEntries(
    await Promise.all(
      paths.sort().map(async (path) => [path, await digest(path)]),
    ),
  );
}

for (const file of [
  "index.html",
  "debian.erofs",
  "runtime/web.mjs",
  "devcontainer/engine.tgz",
  "devcontainer/runtime.json",
  "devcontainer/notices/packages.tsv",
  "git-runtime/packages.tgz",
  "git-runtime/runtime.json",
  "git-runtime/notices/packages.tsv",
]) {
  if (!(await stat(resolve(dist, file)).catch(() => null))?.isFile())
    throw new Error(
      "Incomplete web/dist. Prepare Debian, Git and Dev Container assets on Linux, then run the web build.",
    );
}
// Vite clears dist on build, but don't ship a starter from a stale dist or
// an earlier public asset generation.
const starterFile =
  /(?:^|[/])(?:react-starter(?:[./]|$)|starter-notices\.json$|base-encode\.txt$|seahash\.txt$|serde-detach-mpl\.txt$|rust-linked-notices\.md$)/u;
const starterCode =
  /react-starter\.tgz|wlc-react-devcontainer|wlc-preview\.pl|\.wlc-devcontainer-v1|Start sample server|Set up React\/Vite|Start React Dev Container|\/workspaces\/react-vite/u;
for (const file of await inventory("web/dist")) {
  if (
    starterFile.test(file) ||
    ((file === "web/dist/index.html" ||
      /^web\/dist\/assets\/.*\.m?js$/u.test(file)) &&
      starterCode.test(await readFile(resolve(root, file), "utf8")))
  ) {
    throw new Error(
      `Stale starter asset in web/dist: ${file}. Rebuild from clean assets.`,
    );
  }
}
for (const dir of [app, relay, provenance]) {
  if (await stat(dir).catch(() => null))
    throw new Error(`Refusing to replace existing staging directory: ${dir}`);
}

try {
  await mkdir(app);
  await mkdir(relay);
  await cp(dist, app, { recursive: true });
  for (const name of ["linux.mjs", "git-runtime.mjs", "vscode-worker.mjs"])
    await cp(resolve(root, "web/src", name), resolve(app, name));
  for (const file of ["server.mjs", "policy.mjs", "inbound.mjs"])
    await cp(resolve(root, "web/relay", file), resolve(relay, file));
  // The desktop project launcher imports the exact same JSONC parser the
  // browser project compiles, not a separate implementation.
  await cp(
    resolve(root, "web/src/devcontainer.mjs"),
    resolve(relay, "devcontainer.mjs"),
  );
  const inputs = await hashes([
    "package-lock.json",
    "web/package-lock.json",
    "web/probes/browser-docker/debs.lock",
    "web/git-debs.lock",
  ]);
  const files = await hashes([
    ...(await inventory("out/browser-web")),
    ...(await inventory("out/browser-relay")),
  ]);
  await writeFile(
    provenance,
    JSON.stringify(
      { format: "wlc-browser-vsix-inputs-v1", inputs, files },
      null,
      2,
    ) + "\n",
    { flag: "wx" },
  );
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
    [app, relay, provenance].map((dir) =>
      rm(dir, { recursive: true, force: true }),
    ),
  );
}
