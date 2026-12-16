import assert from "node:assert/strict";
import { tmpdir } from "node:os";
import { once } from "node:events";
import { createServer } from "node:net";
import { test } from "node:test";
import {
  bundledRuntime,
  checkPort,
  launchArgs,
  ports,
  resources,
  runtime,
} from "../out/launch.js";

test("Windows paths remain separate arguments in a read-only session", () => {
  const root = "C:\\開発 dir\\a & b";
  assert.deepEqual(launchArgs("cli", root, false, ["18081:8080"]), [
    "cli",
    "--distro",
    "debian",
    "--mem",
    "2048",
    "--cpus",
    "1",
    "--mount",
    root + ":/work:ro",
    "--forward",
    "18081:8080",
  ]);
});

test("a writable session can mount a persistent disk and multiple forwards", () => {
  const root = "/work dir";
  const disk = "/data dir/data.img";
  assert.deepEqual(
    launchArgs("cli", root, true, ["123:80", "456:80"], disk).slice(7),
    [
      "--mount",
      root + ":/work",
      "--data",
      disk,
      "--forward",
      "123:80",
      "--forward",
      "456:80",
    ],
  );
});

test("ambiguous mount paths are rejected", () => {
  for (const root of ["/line\nbreak", "/ambiguous:/path"])
    assert.throws(() => launchArgs("cli", root, false, []), /path/);
});

test("port validation accepts boundary ports and repeated guest ports", () => {
  assert.deepEqual(ports([]), []);
  assert.deepEqual(ports(["1:65535", "65535:65535"]), [
    "1:65535",
    "65535:65535",
  ]);
});

test("port validation rejects malformed values and duplicate host ports", () => {
  for (const value of [
    null,
    "1:2",
    [10],
    ["1:2", "1:3"],
    ["0:80"],
    ["65536:1"],
    ["1:65536"],
    ["1:2:3"],
    ["-1:80"],
  ]) {
    assert.throws(() => ports(value), /ports/, JSON.stringify(value));
  }
});

test("loopback port check rejects a busy port and succeeds after release", async () => {
  const server = createServer();
  server.listen({ host: "127.0.0.1", port: 0 });
  await once(server, "listening");
  const address = server.address();
  assert(address && typeof address === "object");
  const forward = address.port + ":8080";
  try {
    await assert.rejects(checkPort(forward), { code: "EADDRINUSE" });
  } finally {
    await new Promise<void>((resolve, reject) =>
      server.close((error) => (error ? reject(error) : resolve())),
    );
  }
  await checkPort(forward);
});

test("a standalone Node process cannot supply the VS Code runtime", async () => {
  await assert.rejects(bundledRuntime(process.cwd()), /Electron unavailable/);
});

test("standalone runtime checks JSPI without requiring an installed unkernel package", async () => {
  assert.deepEqual(await runtime(process.execPath, tmpdir()), {
    path: process.execPath,
    version: process.versions.node,
  });
});

test("runtime rejects a relative executable setting", async () => {
  await assert.rejects(runtime("relative/node", process.cwd()), /node/);
});

test("custom vCPU and memory settings become CLI arguments", () => {
  const args = launchArgs(
    "cli",
    "/share",
    false,
    [],
    undefined,
    resources(2, 3072),
  );
  assert.deepEqual(args.slice(3, 7), ["--mem", "3072", "--cpus", "2"]);
  assert.deepEqual(resources(8, 4096), { cpus: 8, memoryMiB: 4096 });
  assert.deepEqual(resources(1, 512), { cpus: 1, memoryMiB: 512 });
});

test("invalid CPU or memory values cannot launch a VM", () => {
  for (const cpus of [0, 9, 1.5, "2", NaN])
    assert.throws(() => resources(cpus, 2048), /cpus/);
  for (const memory of [0, 4864, 513, "3072", Infinity])
    assert.throws(() => resources(1, memory), /memoryMiB/);
});
