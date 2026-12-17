import { test } from "node:test";
import assert from "node:assert/strict";
import { dependencies, http, bounded } from "../src/development.mjs";
import { validatePath } from "../src/workspace.mjs";
test("keep Linux arm64 lock entries and reject off-registry or unchecked archives", () => {
  const lib = {
    resolved: "https://registry.npmjs.org/@scope/test/-/test-1.2.3.tgz",
    integrity: "sha512-" + "A".repeat(86) + "==",
  };
  const lock = {
    lockfileVersion: 3,
    packages: {
      "node_modules/test": lib,
      other: { optional: true, cpu: ["x64"] },
    },
  };
  assert.equal(dependencies(lock).length, 1);
  for (const resolved of [
    "http://registry.npmjs.org/p/-/p.tgz",
    "https://registry.npmjs.org.evil/p/-/p.tgz",
    "file:test",
  ]) {
    assert.throws(() =>
      dependencies({ ...lock, packages: { test: { ...lib, resolved } } }),
    );
  }
  assert.throws(() =>
    dependencies({ ...lock, packages: { test: { ...lib, integrity: "" } } }),
  );
});
test("confine guest HTTP and paths", async () => {
  for (const path of ["/a/..", "/./etc", "//etc", "/", "no", "/x\0"])
    assert.throws(() => validatePath(path));
  const data = new Uint8Array([1, 2]);
  for (const path of [
    "//example.com",
    "/\\host",
    "http://localhost",
    "/\t/evil",
  ])
    await assert.rejects(
      http({}, { path, port: 5179, method: "POST" }, data),
      /Invalid/,
    );
  await assert.rejects(bounded(new Response(data), 1), /limit/);
});
