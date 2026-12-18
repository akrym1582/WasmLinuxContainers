import { stat, mkdir, realpath, rmdir } from "node:fs/promises";
import { join, relative, isAbsolute, sep } from "node:path";
import { createHash } from "node:crypto";

export async function storageOutsideShare(base: string, folder: string) {
  const root = await realpath(folder);
  await mkdir(base, { recursive: true });
  const rel = relative(root, await realpath(base));
  if (!isAbsolute(rel) && rel !== ".." && !rel.startsWith(".." + sep))
    throw Error("storage inside share");
  return root;
}

export class DiskBusy extends Error {
  readonly code = "EEXIST";
  constructor(readonly dir: string) {
    super("Persistent Debian disk is locked");
  }
}

export async function reserve(base: string, folder: string) {
  const root = await storageOutsideShare(base, folder);
  const key = process.platform === "win32" ? root.toLowerCase() : root;
  const dir = join(base, createHash("sha256").update(key).digest("hex"));
  await mkdir(dir, { recursive: true });
  const lock = join(dir, "active.lock");
  try {
    await mkdir(lock);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "EEXIST")
      throw new DiskBusy(dir);
    throw error;
  }
  return { dir, disk: join(dir, "data.img"), release: () => rmdir(lock) };
}

// A path alone is not authorization for a replacement directory or symlink.
export async function permissionKey(original: string, root: string) {
  const info = await stat(root, { bigint: true });
  if (!info.isDirectory() || (await realpath(original)) !== root)
    throw Error("Folder changed");
  return (
    "share." +
    createHash("sha256")
      .update(
        JSON.stringify([
          original,
          root,
          String(info.dev),
          String(info.ino),
          String(info.birthtimeNs),
        ]),
      )
      .digest("hex")
  );
}
