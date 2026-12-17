import { test } from "node:test";
import assert from "node:assert/strict";
import {
  verifyAsset,
  checkSpace,
  packageName,
  buildArgs,
  targetPath,
  download,
} from "../src/dotnet.mjs";
test("reject corrupted and oversized assets before installation", async () => {
  const input = new Uint8Array([1, 2]);
  for (const kind of ["sdk", "ls", "dbg", "icu", "nuget", "other"])
    await assert.rejects(verifyAsset(kind, input, "0".repeat(128)));
  assert.throws(() => checkSpace("sdk", 235455556, 800000000), /Insufficient/);
  assert.throws(() => checkSpace("icu", 40, NaN));
  assert.doesNotThrow(() => checkSpace("sdk", 235455556, 2 ** 30));
});
test("offline restore uses one absolute project argument and isolated config", () => {
  const path = "/A 日本/例.csproj";
  assert.deepEqual(buildArgs("restore", path, true), [
    "restore",
    "/home/user/workspace" + path,
    "--disable-parallel",
    "--configfile",
    "/home/user/.wlc-dotnet/Local.Config",
    "--locked-mode",
  ]);
  assert.throws(() => targetPath("/../escape.csproj"));
  assert.equal(packageName("Npgsql", "10.0.0"), "npgsql.10.0.0.nupkg");
  assert.throws(() => packageName("../other", "1.2.3"));
});
test("missing nupkg and external catalogs fail closed", async (t) => {
  const request = t.mock.method(
    globalThis,
    "fetch",
    async () => new Response("", { status: 404 }),
  );
  const data = { kindOfFile: "nuget", packageId: "missing", version: "1.0.0" };
  await assert.rejects(download(data), /404/);
  request.mock.mockImplementation(async () =>
    Response.json({ catalogEntry: "https://other.invalid/file.json" }),
  );
  await assert.rejects(download(data), /Invalid NuGet/);
  assert.equal(request.mock.callCount(), 2);
});
test("guest launch waits for PostgreSQL and uses the refreshed Compose IP", async () => {
  const { postgresAddress } = await import("../src/dotnet.mjs");
  const hosts = { pg: "172.17.0.2" },
    request = Promise.withResolvers(),
    calls = [];
  const vm = {
    async exec(file, args) {
      calls.push(args.at(-1));
      return request.promise;
    },
  };
  let running = false;
  const wait = postgresAddress(vm, hosts, "pg").then((ip) => {
    running = true;
    return ip;
  });
  await Promise.resolve();
  assert.equal(running, false);
  request.resolve({ exitCode: 0 });
  assert.equal(await wait, hosts.pg);
  hosts.pg = "172.17.0.3";
  assert.equal(await postgresAddress(vm, hosts, "pg"), hosts.pg);
  assert.deepEqual(calls, ["172.17.0.2", "172.17.0.3"]);
  await assert.rejects(postgresAddress(vm, hosts, "missing"), /Compose up/);
  await assert.rejects(
    postgresAddress({ exec: async () => ({ exitCode: 1 }) }, hosts, "pg"),
    /did not respond/,
  );
});
