import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, sep } from "node:path";
import { pathToFileURL } from "node:url";
import { test } from "node:test";
import { loadBundledGit } from "../out/bundled-git.mjs";

test("desktop opens only an intact bundled Git runtime", async () => {
  const root = await mkdtemp(join(tmpdir(), "wlc-git-"));
  try {
    const runtime = join(root, "git-runtime");
    const url = pathToFileURL(runtime + sep);
    assert.equal(await loadBundledGit(url), null);
    await mkdir(runtime);
    await assert.rejects(loadBundledGit(url), { code: "ENOENT" });
    const archive = join(runtime, "packages.tgz");
    const metadata = join(runtime, "runtime.json");
    const bytes = Buffer.from("fixture archive");
    const digest = createHash("sha256").update(bytes).digest("hex");
    const manifest = {
      format: "wlc-debian-git-v1",
      size: bytes.length,
      sha256: digest,
    };
    await writeFile(metadata, JSON.stringify(manifest));
    await writeFile(archive, bytes);
    const valid = await loadBundledGit(url);
    assert.equal(valid?.digest, digest);
    assert.deepEqual(valid?.payload, bytes);

    await writeFile(archive, Buffer.alloc(bytes.length));
    await assert.rejects(loadBundledGit(url), /SHA-256 does not match/);
    await writeFile(archive, "short");
    await assert.rejects(
      loadBundledGit(url),
      /Unexpected bundled Git file size/,
    );
    await writeFile(metadata, JSON.stringify({ ...manifest, size: 2 ** 30 }));
    await assert.rejects(loadBundledGit(url), /Invalid bundled Git manifest/);
  } finally {
    await rm(root, { force: true, recursive: true });
  }
});
