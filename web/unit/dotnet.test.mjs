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

test("launch builds return only the current MSBuild TargetPath and clean up after failure", async () => {
  const { buildForLaunch } = await import("../src/dotnet.mjs");
  const path = "/A 日本/test.csproj";
  const args = buildArgs("build", path, false, "net10.0");
  const file = "/tmp/wlc-target.abcdefghij";
  const dll = "/home/user/workspace/A 日本/custom/out.dll";
  let body = dll + "\n",
    code = 0,
    cancel = false;
  const calls = [];
  const vm = {
    async exec(name, argv, opts) {
      calls.push([name, argv]);
      if (name === "dotnet" && cancel) throw Error("cancelled");
      if (name === "rm") assert.equal(opts.signal, undefined);
      return {
        exitCode: name === "dotnet" ? code : 0,
        stdout:
          name === "mktemp" ? file : name === "head" ? body : "log fake.dll",
        stderr: "",
      };
    },
  };
  const run = () =>
    buildForLaunch(vm, args, { signal: new AbortController().signal });
  assert.equal((await run()).dll, dll);
  assert.deepEqual(calls[1], [
    "dotnet",
    [
      ...args,
      "-target:Build",
      "-getProperty:TargetPath",
      "-getResultOutputFile:" + file,
    ],
  ]);
  assert.ok(args.includes("--no-restore"));
  assert.deepEqual(calls.at(-1), ["rm", ["-f", "--", file]]);
  for (body of ["", "/tmp/other.dll", dll + "\n" + dll, dll + "/../old.dll"]) {
    await assert.rejects(run());
    assert.equal(calls.at(-1)[0], "rm");
  }
  code = 1;
  assert.deepEqual(await run(), { code: 1, content: "log fake.dll" });
  cancel = true;
  await assert.rejects(run(), /cancelled/);
  assert.equal(calls.at(-1)[0], "rm");
});

test("language options scope runtime tuning to Roslyn and pass only solutions as solutions", async () => {
  const { languageOptions, dotnetEnv } = await import("../src/dotnet.mjs");
  for (const suffix of [".sln", ".slnx"]) {
    const name = "/home/user/workspace/例 A/B" + suffix;
    assert.deepEqual(languageOptions(name).args, ["--solution", name]);
  }
  const { env, args } = languageOptions("/home/user/workspace/例 A/B.csproj");
  assert.deepEqual(args, []);
  assert.equal(env.DOTNET_TieredPGO, "0");
  assert.equal(env.DOTNET_TC_CallCountThreshold, "ffff");
  assert.equal(dotnetEnv.DOTNET_TieredPGO, undefined);
  assert.equal(dotnetEnv.DOTNET_TC_CallCountThreshold, undefined);
  assert.equal(env.NUGET_PACKAGES, dotnetEnv.NUGET_PACKAGES);
});
