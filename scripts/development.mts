import { spawn } from "node:child_process";
import { mkdtemp, mkdir, copyFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { once } from "node:events";
import { createInterface } from "node:readline";
import assert from "node:assert/strict";

const mode = process.argv[2];
assert(["vite", "dotnet"].includes(mode), "Select vite or dotnet");
const dir = await mkdtemp(join(tmpdir(), "wlc-dev-"));
const share = join(dir, "shared");
try {
  await mkdir(share);
  await copyFile("fixtures/development.sh", join(share, "run.sh"));
  const vm = spawn(
    process.execPath,
    [
      resolve("node_modules/unkernel/dist/cli.mjs"),
      "--distro",
      "debian",
      "--cpus",
      "1",
      "--mem",
      "2048",
      "--data",
      "data.img",
      "--mount",
      share + ":/work",
      "--forward",
      "18081:8080",
      "--input-delay",
      "10",
      "--input",
      "bash /work/run.sh " + mode + "; sudo poweroff\n",
    ],
    { cwd: dir, stdio: ["ignore", "pipe", "pipe"], timeout: 1500000 },
  );
  let passed = false;
  vm.stderr.resume();
  const done = once(vm, "close");
  for await (const line of createInterface({ input: vm.stdout })) {
    const match = line.match(/WLC (stage|result|passed) [a-z0-9 ._-]+$/);
    if (match) {
      console.log(match[0]);
      if (process.env.GITHUB_ACTIONS === "true")
        console.log("::notice::" + match[0]);
    }
    if (line === "WLC passed " + mode) passed = true;
  }
  const [code] = await done;
  assert(!vm.killed, "timeout: inconclusive");
  assert.equal(code, 0, "guest startup or shutdown failed");
  assert(passed, "guest probe incomplete; see last stage");
} finally {
  await rm(dir, { recursive: true, force: true, maxRetries: 3 });
}
