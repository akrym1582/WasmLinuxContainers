import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, mkdir } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { launchArgs, ports } from "../out/launch.js";
import { reserve } from "../out/storage.js";
import { allowed, Session } from "../out/session.js";
test("Windows path remains one argument", () => {
  const root = "C:\\開発 dir\\a & b";
  const args = launchArgs("cli", root, false, ["18081:8080"]);
  assert(args.includes(root + ":/work:ro"));
  assert(!args.includes("--data"));
  assert(
    launchArgs("cli", root, true, [], "data.img").includes(root + ":/work"),
  );
});
test("port validation", () => {
  for (const p of [["1:2", "1:3"], ["0:80"], ["1:65536"], ["1:2:3"], ["-1:80"]])
    assert.throws(() => ports(p));
});
test("workspace constraints and double start", () => {
  assert(allowed(true, undefined, ["file"]));
  assert(!allowed(false, undefined, ["file"]));
  assert(!allowed(true, "ssh-remote", ["file"]));
  assert(!allowed(true, undefined, ["file", "file"]));
  assert(!allowed(true, undefined, ["git"]));
  const session = new Session();
  assert(session.begin());
  assert(!session.begin());
});
test("exclusive disk per canonical folder", async () => {
  const dir = await mkdtemp(join(tmpdir(), "wlc-"));
  const [a, b, base] = ["a", "b", "store"].map((n) => join(dir, n));
  await mkdir(a);
  await mkdir(b);
  const first = await reserve(base, a);
  await assert.rejects(reserve(base, a));
  await assert.rejects(reserve(base, dir));
  const second = await reserve(base, b);
  assert.notEqual(first.disk, second.disk);
  await first.release();
  assert.equal((await reserve(base, a)).disk, first.disk);
});
