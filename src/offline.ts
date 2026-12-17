import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { lstat, readFile } from "node:fs/promises";
import { isAbsolute, join } from "node:path";
import { assetFor } from "./managed-node";

// https://github.com/pithings/unkernel/releases/download/v0.3.0-261211-8c60aa6/distros.json
export const debianRelease = "v0.3.0-261211-8c60aa6";
export const debianSha256 =
  "15c80aff5089bf6cbcd82964bcecafa1bea5086aa526170bcbd4974b947cdf78";
const debianLength = 77791232;

export async function verifyBundledFile(
  file: string,
  expected: string,
  length?: number,
) {
  const info = await lstat(file).catch((cause: unknown) => {
    throw Error("同梱ファイルがありません: " + file, { cause });
  });
  if (!info.isFile() || (length !== undefined && info.size !== length))
    throw Error("同梱ファイルの形式またはサイズが不正です: " + file);
  const hash = createHash("sha256");
  for await (const bytes of createReadStream(file)) hash.update(bytes);
  if (hash.digest("hex") !== expected)
    throw Error("同梱ファイルの SHA-256 が一致しません: " + file);
}

// Select by package type, never by file existence. A damaged combined
// install must fail closed instead of fetching a replacement from the network.
export async function combinedDistro(root: string) {
  if (!isAbsolute(root)) throw Error("Expected an absolute extension path");
  const manifest = JSON.parse(
    await readFile(join(root, "package.json"), "utf8"),
  );
  if (manifest.browser === undefined) return undefined;
  const path = join(root, "out", "browser-web", "debian.erofs");
  await verifyBundledFile(path, debianSha256, debianLength);
  return path;
}

export async function offlineAssets(
  root: string,
  target: unknown,
  platform = process.platform,
  arch = process.arch,
) {
  const asset = assetFor(platform, arch);
  if (target !== asset.target || !isAbsolute(root))
    throw Error("このホスト用のオフライン VSIX をインストールしてください");
  const base = join(root, "offline-assets");
  const node = join(base, asset.executable);
  const distro = join(base, "debian.erofs");
  await verifyBundledFile(node, asset.binarySha256);
  await verifyBundledFile(distro, debianSha256, debianLength);
  return { node, distro };
}
