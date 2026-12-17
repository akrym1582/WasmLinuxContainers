import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtemp, mkdir, rm, truncate, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { test } from "node:test";
import { launchArgs } from "../out/launch.js";
import {
  combinedDistro,
  offlineAssets,
  verifyBundledFile,
} from "../out/offline.js";

test("offline boot always uses a local distro file and disables guest networking", () => {
  const root = resolve("作業 space");
  const image = join(root, "assets", "debian.erofs");
  const online = launchArgs("cli.mjs", root, false, []);
  assert.equal(online[2], "debian");
  assert.ok(!online.includes("--no-net"));
  const combined = launchArgs(
    "cli.mjs",
    root,
    false,
    [],
    undefined,
    undefined,
    { path: image, offline: false },
  );
  assert.equal(combined[2], image);
  assert(!combined.includes("--no-net"));
  const offline = launchArgs(
    "cli.mjs",
    root,
    false,
    ["18081:8080"],
    undefined,
    undefined,
    { path: image, offline: true },
  );
  assert.equal(offline[2], image);
  assert.ok(offline.includes("--no-net"));
  assert.ok(offline.includes("18081:8080"));
  assert.throws(() =>
    launchArgs("cli.mjs", root, false, [], undefined, undefined, {
      path: "https://example.com/debian.erofs",
      offline: false,
    }),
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

test("combined packages never fall back to downloads for missing or damaged Debian", async () => {
  const root = await mkdtemp(join(tmpdir(), "wlc combined "));
  try {
    const manifest = join(root, "package.json");
    await writeFile(manifest, "{}");
    assert.equal(await combinedDistro(root), undefined);
    await writeFile(manifest, JSON.stringify({ browser: "./out/browser.js" }));
    await assert.rejects(combinedDistro(root), /同梱ファイルがありません/);
    const dir = join(root, "out", "browser-web");
    await mkdir(dir, { recursive: true });
    const file = join(dir, "debian.erofs");
    await writeFile(file, "truncated");
    await assert.rejects(combinedDistro(root), /サイズ/);
    await truncate(file, 77791232);
    await assert.rejects(combinedDistro(root), /SHA-256/);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
