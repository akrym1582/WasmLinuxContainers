import { createHash } from "node:crypto";
import { createReadStream, createWriteStream } from "node:fs";
import { chmod, mkdir, mkdtemp, rename, rm } from "node:fs/promises";
import { get } from "node:https";
import { join } from "node:path";
import { Transform } from "node:stream";
import { pipeline } from "node:stream/promises";
import { createGunzip } from "node:zlib";
import { extract } from "tar-stream";

import { nodeVersion, type RuntimeAsset } from "../out/managed-node.js";

// Build-time only. Installed extensions never fetch a host executable.
export type Downloader = (
  url: URL,
  file: string,
  signal: AbortSignal,
) => Promise<void>;

export const download: Downloader = async (url, file, signal) => {
  const response = await new Promise<import("node:http").IncomingMessage>(
    (resolve, reject) => get(url, { signal }, resolve).once("error", reject),
  );
  // Do not follow redirects to an unpinned source or trust the content length.
  if (response.statusCode !== 200) {
    response.destroy();
    throw Error(
      `nodejs.org からの取得に失敗しました (HTTP ${response.statusCode})`,
    );
  }
  let size = 0;
  const bounded = new Transform({
    transform(chunk: Buffer, _encoding, done) {
      size += chunk.length;
      if (size > 160 * 1024 * 1024)
        done(Error("Node.js の取得サイズが上限を超えました"));
      else done(null, chunk);
    },
  });
  await pipeline(
    response,
    bounded,
    createWriteStream(file, { flags: "wx", mode: 0o600 }),
    { signal },
  );
};

async function matches(file: string, expected: string, signal: AbortSignal) {
  const hash = createHash("sha256");
  try {
    for await (const chunk of createReadStream(file, { signal }))
      hash.update(chunk);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return false;
    throw error;
  }
  return hash.digest("hex") === expected;
}

export async function ensureManagedNode(
  base: string,
  asset: RuntimeAsset,
  signal: AbortSignal,
  transfer: Downloader = download,
) {
  const deadline = AbortSignal.any([
    signal,
    AbortSignal.timeout(5 * 60 * 1000),
  ]);
  deadline.throwIfAborted();
  const dir = join(base, "node-runtimes", nodeVersion, asset.target);
  const destination = join(dir, asset.executable);
  if (await matches(destination, asset.binarySha256, deadline))
    return { path: destination, cached: true };

  await mkdir(dir, { recursive: true, mode: 0o700 });
  const temp = await mkdtemp(join(dir, "setup-"));
  try {
    const archive = join(temp, "download");
    await transfer(
      new URL(`https://nodejs.org/dist/v${nodeVersion}/${asset.archive}`),
      archive,
      deadline,
    );
    if (!(await matches(archive, asset.archiveSha256, deadline)))
      throw Error("Node.js の SHA-256 が公式配布物と一致しません");

    let executable = archive;
    if (asset.member) {
      executable = join(temp, asset.executable);
      const unpack = extract();
      unpack.on("entry", (header, input, next) => {
        if (header.name !== asset.member || header.type !== "file") {
          input.once("end", next);
          input.resume();
          return;
        }
        void pipeline(
          input,
          createWriteStream(executable, { flags: "wx", mode: 0o700 }),
          {
            signal: deadline,
          },
        ).then(() => next(), next);
      });
      await pipeline(createReadStream(archive), createGunzip(), unpack, {
        signal: deadline,
      });
      if (!(await matches(executable, asset.binarySha256, deadline)))
        throw Error("展開した Node.js の SHA-256 が一致しません");
    }
    await chmod(executable, 0o700);
    deadline.throwIfAborted();
    try {
      // A partially downloaded file is never exposed at the executable path.
      await rename(executable, destination);
    } catch (error) {
      // Accept an existing destination only if its digest matches.
      if (!(await matches(destination, asset.binarySha256, deadline)))
        throw error;
    }
    return { path: destination, cached: false };
  } finally {
    await rm(temp, { recursive: true, force: true }).catch(() => {});
  }
}
