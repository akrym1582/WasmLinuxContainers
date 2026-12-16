import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { test } from "node:test";
import { launchArgs } from "../out/launch.js";
import { offlineAssets, verifyBundledFile } from "../out/offline.js";

test("offline boot always uses a local distro file and disables guest networking", () => {
  const root = resolve("作業 space");
  const image = join(root, "assets", "debian.erofs");
  const online = launchArgs("cli.mjs", root, false, []);
  assert.equal(online[2], "debian");
  assert.ok(!online.includes("--no-net"));
  const offline = launchArgs(
    "cli.mjs",
    root,
    false,
    ["18081:8080"],
    undefined,
    undefined,
    image,
  );
  assert.equal(offline[2], image);
  assert.ok(offline.includes("--no-net"));
  assert.ok(offline.includes("18081:8080"));
  assert.throws(() =>
    launchArgs(
      "cli.mjs",
      root,
      false,
      [],
      undefined,
      undefined,
      "https://example.com/debian.erofs",
    ),
  );
});

test("offline bundle rejects wrong host targets and missing or damaged files", async () => {
  const root = await mkdtemp(join(tmpdir(), "wlc-assets-test-"));
  try {
    await assert.rejects(
      offlineAssets(root, "win-x64", "linux", "x64"),
      /ホスト/,
    );
    await assert.rejects(
      offlineAssets(root, "linux-x64", "linux", "x64"),
      /同梱ファイルがありません/,
    );
    const dir = join(root, "offline-assets");
    await mkdir(dir);
    const file = join(dir, "node");
    await writeFile(file, "test");
    const hash = createHash("sha256").update("test").digest("hex");
    await assert.rejects(
      offlineAssets(root, "linux-x64", "linux", "x64"),
      /SHA-256/,
    );
    await verifyBundledFile(file, hash, 4);
    await assert.rejects(verifyBundledFile(file, hash, 5), /サイズ/);
    await writeFile(file, "evil");
    await assert.rejects(verifyBundledFile(file, hash, 4), /SHA-256/);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
