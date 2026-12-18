import assert from "node:assert/strict";
import {
  realpath,
  rename,
  mkdir,
  mkdtemp,
  readFile,
  rm,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import { permissionKey, reserve } from "../out/storage.js";

async function workspace(t: TestContext) {
  const root = await mkdtemp(join(tmpdir(), "wlc-test-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const folder = join(root, "workspace");
  await mkdir(folder);
  return { root, folder, store: join(root, "store") };
}

test("exactly one concurrent reservation succeeds for the same workspace", async (t) => {
  const { folder, store } = await workspace(t);
  const results = await Promise.allSettled([
    reserve(store, folder),
    reserve(store, folder),
  ]);
  const owned = results.filter((result) => result.status === "fulfilled");
  const refused = results.filter((result) => result.status === "rejected");
  assert.equal(owned.length, 1);
  assert.equal(refused.length, 1);
  assert.equal(refused[0].reason.code, "EEXIST");
  await owned[0].value.release();
});

test("releasing a workspace lock preserves the disk and allows reopening", async (t) => {
  const { folder, store } = await workspace(t);
  const first = await reserve(store, folder);
  await writeFile(first.disk, "disk contents");
  await first.release();
  const reopened = await reserve(store, folder);
  assert.equal(reopened.disk, first.disk);
  assert.equal(await readFile(reopened.disk, "utf8"), "disk contents");
  await reopened.release();
});

test("different workspaces can reserve separate disks at the same time", async (t) => {
  const { root, folder, store } = await workspace(t);
  const other = join(root, "other");
  await mkdir(other);
  const [first, second] = await Promise.all([
    reserve(store, folder),
    reserve(store, other),
  ]);
  assert.notEqual(first.disk, second.disk);
  await Promise.all([first.release(), second.release()]);
});

test("the disk store cannot reside in the shared workspace", async (t) => {
  const { folder } = await workspace(t);
  await assert.rejects(reserve(folder, folder), /storage inside share/);
  await assert.rejects(
    reserve(join(folder, "store"), folder),
    /storage inside share/,
  );
});

test("access follows only the exact folder identity, not a reused pathname", async (t) => {
  const { root, folder } = await workspace(t);
  const key = await permissionKey(folder, await realpath(folder));
  await writeFile(join(folder, "test"), "content");
  assert.equal(await permissionKey(folder, await realpath(folder)), key);
  await rename(folder, join(root, "old"));
  await mkdir(folder);
  assert.notEqual(await permissionKey(folder, await realpath(folder)), key);
  await assert.rejects(permissionKey(folder, root));
});
