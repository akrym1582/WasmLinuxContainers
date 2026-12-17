import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { gzipSync } from "node:zlib";
import { pack } from "tar-stream";
import { assetFor, nodeVersion } from "../out/managed-node.js";
import { ensureManagedNode } from "./offline-node.mts";

const sha = (body: Buffer) => createHash("sha256").update(body).digest("hex");
const signal = () => new AbortController().signal;
const body = Buffer.from("fixture executable");
const windows = {
  ...assetFor("win32", "x64"),
  archiveSha256: sha(body),
  binarySha256: sha(body),
};

test("only supported hosts select a pinned runtime", () => {
  assert.equal(assetFor("win32", "x64").archive, "win-x64/node.exe");
  assert.equal(
    assetFor("linux", "x64").member,
    `node-v${nodeVersion}-linux-x64/bin/node`,
  );
  assert.throws(() => assetFor("win32", "arm64"), /Windows x64/);
  assert.throws(() => assetFor("darwin", "x64"), /Linux x64/);
});

test("download verifies, caches, and replaces corrupted bytes", async () => {
  const base = await mkdtemp(join(tmpdir(), "managed-node-"));
  let downloads = 0;
  const transfer = async (url: URL, file: string) => {
    assert.equal(
      url.href,
      `https://nodejs.org/dist/v${nodeVersion}/win-x64/node.exe`,
    );
    downloads++;
    await writeFile(file, body);
  };
  try {
    const first = await ensureManagedNode(base, windows, signal(), transfer);
    assert.equal(first.cached, false);
    assert.deepEqual(await readFile(first.path), body);
    assert.deepEqual(await readdir(dirname(first.path)), ["node.exe"]);
    assert.equal(
      (await ensureManagedNode(base, windows, signal(), transfer)).cached,
      true,
    );
    assert.equal(downloads, 1);
    await writeFile(first.path, "corrupt");
    assert.equal(
      (await ensureManagedNode(base, windows, signal(), transfer)).cached,
      false,
    );
    assert.deepEqual(await readFile(first.path), body);
    assert.equal(downloads, 2);
  } finally {
    await rm(base, { recursive: true, force: true });
  }
});

test("checksum mismatch and cancellation never install or leave partial downloads", async () => {
  const base = await mkdtemp(join(tmpdir(), "managed-node-"));
  try {
    await assert.rejects(
      ensureManagedNode(base, windows, signal(), async (_url, file) => {
        await writeFile(file, "partial");
      }),
      /SHA-256/,
    );
    const target = join(base, "node-runtimes", nodeVersion, windows.target);
    assert.deepEqual(await readdir(target), []);
    const cancel = new AbortController();
    await assert.rejects(
      ensureManagedNode(base, windows, cancel.signal, async (_url, file) => {
        await writeFile(file, body);
        cancel.abort();
      }),
      { name: "AbortError" },
    );
    assert.deepEqual(await readdir(target), []);
  } finally {
    await rm(base, { recursive: true, force: true });
  }
});

test("Linux installer writes only the pinned regular binary from the tar", async () => {
  const base = await mkdtemp(join(tmpdir(), "managed-node-"));
  const asset = assetFor("linux", "x64");
  const entries = pack();
  entries.entry(
    { name: "../must-not-write", type: "file" },
    Buffer.from("unrelated"),
  );
  entries.entry({ name: asset.member!, type: "file" }, body);
  entries.finalize();
  const chunks: Buffer[] = [];
  for await (const chunk of entries) chunks.push(chunk);
  const archive = gzipSync(Buffer.concat(chunks));
  try {
    const result = await ensureManagedNode(
      base,
      { ...asset, archiveSha256: sha(archive), binarySha256: sha(body) },
      signal(),
      async (_url, file) => writeFile(file, archive),
    );
    assert.deepEqual(await readFile(result.path), body);
    assert.deepEqual(await readdir(dirname(result.path)), ["node"]);
    assert.deepEqual(await readdir(base), ["node-runtimes"]);
  } finally {
    await rm(base, { recursive: true, force: true });
  }
});
