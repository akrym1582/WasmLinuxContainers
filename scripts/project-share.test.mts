import assert from "node:assert/strict";
import {
  mkdir,
  mkdtemp,
  readFile,
  realpath,
  rm,
  symlink,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { projectShare } from "../out/project-share.mjs";

const flags = { read: true, write: false, truncate: false, append: false };
test("project shares are read-only unless chosen and cannot traverse host links", async () => {
  const dir = await realpath(await mkdtemp(join(tmpdir(), "wlc-share-")));
  try {
    const root = join(dir, "project");
    await mkdir(root);
    await writeFile(join(root, "read.txt"), "fixture");
    const ro = await projectShare(root, false);
    const file = await ro.open("/read.txt", flags);
    try {
      assert.equal(Buffer.from(await file.read(0, 10)).toString(), "fixture");
    } finally {
      await file.close?.();
    }
    assert.equal(ro.create, undefined);
    await assert.rejects(
      async () => ro.open("/read.txt", { ...flags, write: true }),
      { code: "EROFS" },
    );
    const rw = await projectShare(root, true);
    const output = await rw.create!("/new.txt", 0o600);
    await output.write?.(0, Buffer.from("value"));
    await output.close?.();
    assert.equal(await readFile(join(root, "new.txt"), "utf8"), "value");
    if (process.platform !== "win32") {
      const sibling = join(dir, "sibling");
      await mkdir(sibling);
      await writeFile(join(sibling, "fixture.txt"), "outside");
      await symlink("../sibling", join(root, "outside"), "dir");
      await assert.rejects(async () => ro.open("/outside/fixture.txt", flags), {
        code: "EACCES",
      });
      await assert.rejects(async () => ro.readlink!("/outside"), {
        code: "EACCES",
      });
      await assert.rejects(async () => rw.symlink!("/new-link", "../sibling"), {
        code: "EACCES",
      });
      await rw.symlink!("/inside", "read.txt");
      assert.equal(await rw.readlink!("/inside"), "read.txt");
    }
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
