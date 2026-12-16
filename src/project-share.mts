import { lstat, realpath } from "node:fs/promises";
import { join } from "node:path";
import { FsError, nodeFs, type Fs } from "unkernel/node";

function components(path: string) {
  const parts = path === "/" ? [] : path.slice(1).split("/");
  if (
    !path.startsWith("/") ||
    path.includes("\0") ||
    /[\\:]/u.test(path) ||
    parts.some((part) => !part || part === "." || part === "..")
  )
    throw new FsError("EINVAL", "Invalid project share path");
  return parts;
}

function relativeLink(path: string, target: string) {
  if (
    !target ||
    target.startsWith("/") ||
    target.includes("\0") ||
    /[\\:]/u.test(target)
  )
    throw new FsError("EACCES", "Project symlink must stay inside the share");
  let depth = components(path).length - 1;
  for (const part of target.split("/")) {
    if (part === "..") {
      if (--depth < 0)
        throw new FsError(
          "EACCES",
          "Project symlink must stay inside the share",
        );
    } else if (part && part !== ".") depth++;
  }
  return target;
}

export async function projectShare(
  root: string,
  writable: boolean,
): Promise<Fs> {
  if ((await realpath(root)) !== root)
    throw new FsError("EACCES", "Project root must be canonical");
  const device = (await lstat(root)).dev;
  const original = nodeFs(root);
  async function inspect(
    path: string,
    leaf: "regular" | "link" | "new" = "regular",
  ) {
    const pieces = components(path);
    let host = root;
    const rootStatus = await lstat(host);
    if (!rootStatus.isDirectory() || rootStatus.dev !== device)
      throw new FsError("EACCES", "Project root changed");
    for (let i = 0; i < pieces.length; i++) {
      host = join(host, pieces[i]);
      const last = i + 1 === pieces.length;
      const info = await lstat(host).catch((error: NodeJS.ErrnoException) => {
        if (last && leaf === "new" && error.code === "ENOENT") return null;
        throw error;
      });
      if (!info) return;
      if (
        info.dev !== device ||
        (!last && !info.isDirectory()) ||
        (last &&
          !info.isDirectory() &&
          !info.isFile() &&
          !(leaf !== "regular" && info.isSymbolicLink())) ||
        (info.isFile() && info.nlink > 1)
      )
        throw new FsError(
          "EACCES",
          "Unsupported file or link in project share",
        );
    }
  }
  return {
    async getattr(path) {
      await inspect(path, "link");
      return original.getattr(path);
    },
    async readdir(path) {
      await inspect(path);
      return original.readdir(path);
    },
    async open(path, flags) {
      if (!writable && (flags.write || flags.truncate))
        throw new FsError("EROFS");
      await inspect(path);
      return original.open(path, flags);
    },
    async readlink(path) {
      await inspect(path, "link");
      return relativeLink(path, await original.readlink!(path));
    },
    statfs: original.statfs,
    ...(writable
      ? {
          async create(path: string, mode: number) {
            await inspect(path, "new");
            return original.create!(path, mode);
          },
          async mkdir(path: string, mode: number) {
            await inspect(path, "new");
            await original.mkdir!(path, mode);
          },
          async symlink(path: string, target: string) {
            await inspect(path, "new");
            await original.symlink!(path, relativeLink(path, target));
          },
          async remove(path: string, isDirectory: boolean) {
            await inspect(path, "link");
            await original.remove!(path, isDirectory);
          },
          async rename(from: string, to: string) {
            await inspect(from, "link");
            const target = await Promise.resolve(
              original.readlink!(from),
            ).catch((error: NodeJS.ErrnoException) => {
              if (error.code === "EINVAL" || error.code === "UNKNOWN")
                return null;
              throw error;
            });
            await inspect(to, "new");
            if (target !== null) relativeLink(to, target);
            await original.rename!(from, to);
          },
          async setattr(
            path: string,
            attr: Parameters<NonNullable<Fs["setattr"]>>[1],
          ) {
            await inspect(path);
            await original.setattr!(path, attr);
          },
        }
      : {}),
  };
}
