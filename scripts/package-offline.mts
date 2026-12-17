import { spawnSync } from "node:child_process";
import { constants } from "node:fs";
import {
  chmod,
  copyFile,
  cp,
  mkdir,
  mkdtemp,
  readFile,
  rm,
  writeFile,
} from "node:fs/promises";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { fetchDistro } from "unkernel/node";
import { assetFor } from "../out/managed-node.js";
import { ensureManagedNode } from "./offline-node.mts";
import { debianRelease, offlineAssets } from "../out/offline.js";

const args = process.argv.slice(2);
if (args.length !== 1 || !args[0].endsWith(".vsix"))
  throw Error("Usage: npm run package:offline -- path/to/local-offline.vsix");
const output = resolve(args[0]);
const require = createRequire(import.meta.url);
const npm = process.env.npm_execpath;
if (!npm) throw Error("Run this script via npm run package:offline");
const repo = fileURLToPath(new URL("../", import.meta.url));
const asset = assetFor(process.platform, process.arch);
const stage = await mkdtemp(join(tmpdir(), "wlc-offline-"));
const project = join(stage, "extension");
try {
  await mkdir(project);
  const manifest = JSON.parse(
    await readFile(join(repo, "package.json"), "utf8"),
  );
  const lock = JSON.parse(
    await readFile(join(repo, "package-lock.json"), "utf8"),
  );
  if (
    lock.packages?.["node_modules/unkernel"]?.version !== debianRelease.slice(1)
  )
    throw Error("Pinned Debian release and unkernel lockfile differ");
  // The packaged manifest, not presence of files, decides offline mode.
  manifest.wlcOfflineTarget = asset.target;
  manifest.displayName += " (Offline local build)";
  await writeFile(join(project, "package.json"), JSON.stringify(manifest));
  for (const name of ["package-lock.json", "README.md", "docs", "out", "guest"])
    await cp(join(repo, name), join(project, name), { recursive: true });

  run(npm, ["ci", "--omit=dev", "--ignore-scripts", "--no-audit"], project);
  const signal = AbortSignal.timeout(5 * 60 * 1000);
  const node = await ensureManagedNode(stage, asset, signal);
  const distro = await fetchDistro("debian", {
    releaseUrl: `https://github.com/pithings/unkernel/releases/download/${debianRelease}/`,
    cacheDir: join(stage, "distro-cache"),
    signal,
    local: false,
  });
  const assets = join(project, "offline-assets");
  await mkdir(assets);
  const executable = join(assets, asset.executable);
  await copyFile(node.path, executable);
  if (process.platform !== "win32") await chmod(executable, 0o755);
  await copyFile(distro, join(assets, "debian.erofs"));
  await offlineAssets(project, asset.target);
  const packageFile = join(stage, "local.vsix");
  run(
    require.resolve("@vscode/vsce/vsce"),
    [
      "package",
      "--target",
      asset.target,
      "--skip-license",
      "--out",
      packageFile,
    ],
    project,
  );
  await copyFile(packageFile, output, constants.COPYFILE_EXCL);
  console.log(
    "Local-only VSIX: " + output + " (do not publish or redistribute)",
  );
} finally {
  await rm(stage, { recursive: true, force: true, maxRetries: 3 });
}

function run(script: string, args: string[], cwd: string) {
  const result = spawnSync(process.execPath, [script, ...args], {
    cwd,
    stdio: "inherit",
    env: process.env,
  });
  if (result.status !== 0)
    throw Error("Packaging command failed", { cause: result.error });
}
