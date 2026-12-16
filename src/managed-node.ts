import { createHash } from "node:crypto";
import { createReadStream, createWriteStream } from "node:fs";
import { chmod, mkdir, mkdtemp, rename, rm } from "node:fs/promises";
import { get } from "node:https";
import { join } from "node:path";
import { Transform } from "node:stream";
import { pipeline } from "node:stream/promises";
import { createGunzip } from "node:zlib";
import { extract } from "tar-stream";

export const nodeVersion = "24.24.0";

export type RuntimeAsset = {
  target: string;
  archive: string;
  archiveSha256: string;
  binarySha256: string;
  executable: string;
  member?: string;
};

export function assetFor(platform: string, arch: string): RuntimeAsset {
  // Archive checksums: https://nodejs.org/dist/v24.24.0/SHASUMS256.txt.
  // The Linux binary checksum is from bin/node in that verified archive.
  if (arch === "x64" && platform === "win32") {
    const sha =
      "48d1892809ac34d21aed7b21b3fbf6d6a4273b34a6637215e02f2d8fcefcb38e";
    return {
      target: "win-x64",
      archive: "win-x64/node.exe",
      archiveSha256: sha,
      binarySha256: sha,
      executable: "node.exe",
    };
  }
  if (arch === "x64" && platform === "linux")
    return {
      target: "linux-x64",
      archive: `node-v${nodeVersion}-linux-x64.tar.gz`,
      archiveSha256:
        "dde10a3a9dc4b3a942ecd0aef322dd9ed3ad869eebe7988cfba8101efd6ea937",
      binarySha256:
        "33a44002e9325102d5c6b62ded489d780fa5de598991538bc3c83187718ce48f",
      executable: "node",
      member: `node-v${nodeVersion}-linux-x64/bin/node`,
    };
  throw Error(
    "Node.js 自動取得は Windows x64 / Linux x64 に対応しています。設定 nodePath で Node.js の絶対パスを指定できます。",
  );
}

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
      // Another VS Code window might have installed (and started) the same binary.
      if (!(await matches(destination, asset.binarySha256, deadline)))
        throw error;
    }
    return { path: destination, cached: false };
  } finally {
    await rm(temp, { recursive: true, force: true }).catch(() => {});
  }
}
