import { createHash } from "node:crypto";
import { constants, createReadStream } from "node:fs";
import {
  copyFile,
  cp,
  mkdir,
  mkdtemp,
  readFile,
  rename,
  rm,
  writeFile,
} from "node:fs/promises";
import { spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const version = "24.24.0";
const archive = `node-v${version}-linux-arm64.tar.xz`;
const digest =
  "1d72b6c0f94bed300f455af7a57c373b1b899cf6768c51176b336a200db5de31";
const output = fileURLToPath(new URL("../public/", import.meta.url));
const temp = await mkdtemp(join(tmpdir(), "wlc-react-"));
let candidate;

function run(cmd, args, cwd = temp) {
  const result = spawnSync(cmd, args, {
    cwd,
    stdio: "inherit",
    shell: process.platform === "win32" && cmd === "npm",
  });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(`${cmd} failed (${result.status})`);
}

async function preserveRolldownArm64Notice(project) {
  const nodeModules = join(project, "node_modules");
  const jsPackage = join(nodeModules, "rolldown");
  const nativePackage = join(nodeModules, "@rolldown/binding-linux-arm64-gnu");
  for (const path of [jsPackage, nativePackage]) {
    const manifest = JSON.parse(
      await readFile(join(path, "package.json"), "utf8"),
    );
    if (manifest.version !== "1.5.0") {
      throw new Error(
        "Review the Rolldown native notice for the new package version.",
      );
    }
  }
  // The 1.5.0 npm binding does not ship its own LICENSE. Its npm
  // provenance and the JS package point to the same exact Rolldown source.
  const license = join(jsPackage, "LICENSE");
  const sha = createHash("sha256")
    .update(await readFile(license))
    .digest("hex");
  if (
    sha !== "23ecfff35a5a2e80d92142f75228912c3b1abc4b5a8337a821ff4397e2f9f734"
  ) {
    throw new Error(
      "The original Rolldown source license did not match the reviewed bytes.",
    );
  }
  await copyFile(
    license,
    join(nativePackage, "LICENSE"),
    constants.COPYFILE_EXCL,
  );
}

try {
  const response = await fetch(
    `https://nodejs.org/dist/v${version}/${archive}`,
    { signal: AbortSignal.timeout(120_000) },
  );
  if (!response.ok)
    throw new Error(`Node.js download returned HTTP ${response.status}`);
  const file = join(temp, archive);
  await writeFile(file, Buffer.from(await response.arrayBuffer()));
  const hash = createHash("sha256");
  for await (const part of createReadStream(file)) hash.update(part);
  if (hash.digest("hex") !== digest)
    throw new Error("Guest Node.js SHA-256 mismatch.");

  const project = join(temp, "project");
  const toolchain = join(temp, "node");
  await cp(new URL("../react-starter/", import.meta.url), project, {
    recursive: true,
  });
  await mkdir(toolchain);
  const root = archive.replace(/\.tar\.xz$/u, "");
  run("tar", [
    "-xJf",
    file,
    "--strip-components=1",
    "-C",
    toolchain,
    `${root}/bin/node`,
    `${root}/bin/npm`,
    `${root}/lib/node_modules/npm`,
    `${root}/LICENSE`,
  ]);
  run(
    "npm",
    [
      "ci",
      "--cpu=arm64",
      "--os=linux",
      "--libc=glibc",
      "--ignore-scripts",
      "--no-audit",
      "--no-fund",
    ],
    project,
  );
  await preserveRolldownArm64Notice(project);
  await mkdir(output, { recursive: true });
  candidate = join(output, `.react-starter-${process.pid}.part`);
  const stableTar =
    process.platform === "linux"
      ? [
          "--format=gnu",
          "--sort=name",
          "--mtime=@0",
          "--owner=0",
          "--group=0",
          "--numeric-owner",
        ]
      : [];
  run("tar", [...stableTar, "-czf", candidate, "node", "project"]);
  await rename(candidate, join(output, "react-starter.tgz"));
  console.log("Prepared pinned ARM64 Node.js and locked React/Vite starter.");
} finally {
  if (candidate) await rm(candidate, { force: true });
  await rm(temp, { recursive: true, force: true });
}
