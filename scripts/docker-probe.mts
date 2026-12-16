import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { stripVTControlCharacters } from "node:util";
import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { dockerLaunchArgs } from "../out/docker.js";

const [, , path, option] = process.argv;
const runner = resolve(path ?? "out/docker-terminal.mjs");
if (option !== undefined && option !== "--git")
  throw Error("Usage: docker-probe.mts [runner] [--git]");
const verifyGit = option === "--git";
const seed = [
  'git -c init.defaultBranch=main init --bare "$HOME/wlc-origin.git"',
  'git clone "$HOME/wlc-origin.git" "$HOME/wlc-checkout"',
  'cd "$HOME/wlc-checkout"',
  'printf "desktop fixture\\n" > example.txt',
  "git add example.txt",
  'git -c user.name="WLC Fixture" -c user.email=fixture@example.invalid commit -m fixture',
  "git push origin HEAD:main",
  'test "$(git --git-dir="$HOME/wlc-origin.git" show main:example.txt)" = "desktop fixture"',
  "test ! -e /wlc-git-runtime/packages.tgz",
  'printf "WLC_%s\\n" GIT_PUSH_OK',
].join(" && ");
const check = [
  'test "$(git --git-dir="$HOME/wlc-origin.git" show main:example.txt)" = "desktop fixture"',
  "test ! -e /wlc-git-runtime/packages.tgz",
  'printf "WLC_%s\\n" GIT_RESTART_OK',
].join(" && ");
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
        const probe = verifyGit
          ? (phase === "first" ? seed : check) + "; "
          : "";
        child.stdin.end(probe + "sudo poweroff\n");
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
      if (verifyGit) {
        const cleaned = stripVTControlCharacters(log);
        assert.match(cleaned, /Git ready: git version \d/);
        assert.match(
          cleaned,
          phase === "first" ? /WLC_GIT_PUSH_OK/ : /WLC_GIT_RESTART_OK/,
          phase + ": bundled Git fixture did not complete",
        );
      }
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
