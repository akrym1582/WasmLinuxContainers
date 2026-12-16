import { execFileSync, spawn } from "node:child_process";
import {
  mkdtemp,
  mkdir,
  copyFile,
  rm,
  readFile,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { once } from "node:events";
import { createInterface } from "node:readline";
import assert from "node:assert/strict";

const mode = process.argv[2];
assert(
  ["vite", "dotnet", "ssh", "docker"].includes(mode),
  "Select vite, dotnet, ssh or docker",
);
const dir = await mkdtemp(join(tmpdir(), "wlc-dev-"));
const share = join(dir, "shared");
try {
  await mkdir(share);
  const key = join(dir, "client");
  const ssh = mode === "ssh";
  if (ssh) {
    execFileSync("ssh-keygen", ["-q", "-t", "ed25519", "-N", "", "-f", key]);
    await copyFile(key + ".pub", join(share, "client.pub"));
  }
  await copyFile(
    ssh || mode === "docker"
      ? "fixtures/" + mode + ".sh"
      : "fixtures/development.sh",
    join(share, "run.sh"),
  );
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
      ssh ? "18222:2222" : "18081:8080",
      "--input-delay",
      "10",
      "--input",
      "bash /work/run.sh " + mode + "; sudo poweroff\n",
    ],
    { cwd: dir, stdio: ["ignore", "pipe", "pipe"], timeout: 1500000 },
  );
  let passed = false;
  let verified = !ssh;
  let guestTail = "";
  vm.stderr.on("data", (chunk) => {
    guestTail = (guestTail + chunk).slice(-12_000);
  });
  const done = once(vm, "close");
  for await (const line of createInterface({ input: vm.stdout })) {
    guestTail = (guestTail + line + "\n").slice(-12_000);
    const match = line.match(/WLC (stage|result|passed) [a-z0-9 ._-]+$/);
    if (match) {
      console.log(match[0]);
      if (process.env.GITHUB_ACTIONS === "true")
        console.log("::notice::" + match[0]);
    }
    if (mode === "docker" && match?.[0] === "WLC stage http") {
      for (let attempt = 0; attempt < 20; attempt++) {
        const response = await fetch("http://127.0.0.1:18081/", {
          signal: AbortSignal.timeout(2000),
          redirect: "error",
        })
          .then(
            async (r) => r.ok && (await r.text()).includes("Welcome to nginx!"),
          )
          .catch(() => false);
        if (response) {
          await writeFile(join(share, "http-ok"), "ok");
          break;
        }
        await new Promise((resolve) => setTimeout(resolve, 1000));
      }
    }
    if (ssh && match?.[0] === "WLC stage listening") {
      try {
        const pub = (await readFile(join(share, "host.pub"), "utf8")).trim();
        assert(/^ssh-ed25519 [a-zA-Z0-9+/=]+( [^\r\n]*)?$/.test(pub));
        await writeFile(
          join(dir, "known_hosts"),
          "[127.0.0.1]:18222 " + pub + "\n",
        );
        const response = execFileSync(
          "ssh",
          [
            "-F",
            "none",
            "-i",
            "client",
            "-p",
            "18222",
            "-o",
            "BatchMode=yes",
            "-o",
            "IdentitiesOnly=yes",
            "-o",
            "StrictHostKeyChecking=yes",
            "-o",
            "UserKnownHostsFile=known_hosts",
            "user@127.0.0.1",
            "cd /work && test -r run.sh && uname -m && touch verified",
          ],
          { cwd: dir, encoding: "utf8", timeout: 30000, stdio: "pipe" },
        );
        assert.equal(response.trim(), "aarch64");
        verified = true;
      } catch {
        console.error("SSH key verification or remote command failed");
        continue;
      }
    }
    if (match?.[0] === "WLC passed " + mode) passed = true;
  }
  const [code] = await done;
  assert(!vm.killed, "timeout: inconclusive");
  assert.equal(code, 0, "guest startup or shutdown failed");
  if (!verified || !passed) console.error(guestTail);
  assert(verified && passed, "guest probe incomplete; see last stage");
  if (ssh) {
    const restart = spawn(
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
        share + ":/work:ro",
        "--input-delay",
        "10",
        "--input",
        "bash /work/run.sh restart; sudo poweroff\n",
      ],
      { cwd: dir, stdio: ["ignore", "pipe", "inherit"], timeout: 120_000 },
    );
    const closed = once(restart, "close");
    let safe = false;
    for await (const line of createInterface({ input: restart.stdout })) {
      if (line.endsWith("WLC passed ssh-restart")) safe = true;
    }
    const [restartCode] = await closed;
    assert.equal(restartCode, 0, "guest restart failed");
    assert(safe, "stock SSH service or port 22 appeared after reboot");
    console.log("WLC passed ssh-restart");
  }
} finally {
  await rm(dir, { recursive: true, force: true, maxRetries: 3 });
}
