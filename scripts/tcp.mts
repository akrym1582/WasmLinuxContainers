import { spawn } from "node:child_process";
import { createConnection } from "node:net";
import { setTimeout as delay } from "node:timers/promises";
import { mkdtempSync } from "node:fs";
import { join, resolve } from "node:path";
import { tmpdir } from "node:os";
import { once } from "node:events";
import assert from "node:assert/strict";
const vm = spawn(
  process.execPath,
  [
    resolve("node_modules/unkernel/dist/cli.mjs"),
    "--distro",
    "none",
    "--cpus",
    "1",
    "--forward",
    "18081:8080",
    "--input-delay",
    "2",
    "--input",
    "echo guest-ok | nc -l -p 8080; poweroff -f\n",
  ],
  { cwd: mkdtempSync(join(tmpdir(), "wlc-")), stdio: "ignore", timeout: 30000 },
);
const exit = once(vm, "exit");
let reply = "";
for (let i = 0; i < 50 && vm.exitCode === null && !reply; i++) {
  await delay(300);
  reply = await new Promise<string>((ok) => {
    const socket = createConnection(18081, "127.0.0.1");
    let data = "";
    socket.setTimeout(3000, () => socket.destroy());
    socket
      .on("data", (b) => (data += b))
      .on("error", () => {})
      .on("close", () => ok(data));
  });
}
const [code] = await exit;
if (vm.killed) throw Error("timeout: inconclusive");
assert.equal(reply, "guest-ok\n");
assert.equal(code, 0);
console.log("127.0.0.1:18081 -> 8080 guest-ok");
