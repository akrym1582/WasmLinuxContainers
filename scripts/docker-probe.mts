import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { stripVTControlCharacters } from "node:util";
import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { dockerLaunchArgs } from "../out/docker.js";

const runner = resolve(process.argv[2] ?? "out/docker-terminal.mjs");
const dir = await mkdtemp(join(tmpdir(), "WLC Docker "));
try {
  const share = join(dir, "work");
  await mkdir(share);
  const disk = join(dir, "data.img");
  for (const phase of ["first", "restart"]) {
    const child = spawn(
      process.execPath,
      dockerLaunchArgs(runner, share, disk, [], {
        cpus: 1,
        memoryMiB: 2048,
      }),
      { cwd: dir, stdio: ["pipe", "pipe", "pipe"] },
    );
    const timeout = setTimeout(() => child.kill(), 780_000);
    let log = "";
    let shutdownRequested = false;
    child.stdin.on("error", () => {});
    child.stdout.setEncoding("utf8");
    child.stdout.on("data", (data) => {
      process.stdout.write(data);
      log = (log + data).slice(-128_000);
      if (!shutdownRequested && log.includes("Debian console ready.")) {
        shutdownRequested = true;
        child.stdin.end("sudo poweroff\n");
      }
    });
    child.stderr.pipe(process.stderr, { end: false });
    try {
      const [code] = await once(child, "close");
      assert.equal(code, 0, `${phase}: unexpected guest exit`);
      // The interactive guest prompt can be printed on the same line.
      assert.match(
        stripVTControlCharacters(log),
        /\bDocker ready: server [0-9]/,
        `${phase}: daemon not ready`,
      );
      assert.match(log, /kw-shutdown: \/data is clean/);
      if (phase === "restart")
        assert.doesNotMatch(log, /Docker: checking Debian package access/);
      console.log(`Docker ${phase}: server responded and disk closed cleanly`);
    } finally {
      clearTimeout(timeout);
    }
  }
} finally {
  await rm(dir, { recursive: true, force: true });
}
