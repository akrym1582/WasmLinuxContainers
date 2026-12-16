import { createHash } from "node:crypto";
import { open, stat } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { MemoryFs, type KernelHandle } from "unkernel/node";

const mountPath = "/wlc-git-runtime";
const install = `
  set -eu
  umask 022
  stamp=/var/lib/wlc/git-runtime.sha256
  if [ -f "$stamp" ] && [ "$(cat -- "$stamp")" = "$2" ] &&
     test -x /usr/bin/git && test -x /usr/lib/git-core/git-remote-https; then
    exit 0
  fi
  stage="$(mktemp -d)"
  trap 'rm -rf -- "$stage"' EXIT
  tar -xzf "$1/packages.tgz" -C "$stage"
  DEBIAN_FRONTEND=noninteractive dpkg --install "$stage"/*.deb
  /usr/bin/git --version
  test -x /usr/lib/git-core/git-remote-https
  mkdir -p -- /var/lib/wlc
  printf '%s\\n' "$2" > "$stamp"
`;

type GitAssets = { digest: string; payload: Uint8Array };

async function readBounded(url: URL, limit: number, expected?: number) {
  const file = await open(fileURLToPath(url), "r");
  try {
    const info = await file.stat();
    if (
      !info.isFile() ||
      info.size < 1 ||
      info.size > limit ||
      (expected !== undefined && info.size !== expected)
    )
      throw Error("Unexpected bundled Git file size");
    const bytes = Buffer.alloc(info.size + 1);
    let length = 0;
    while (length < bytes.length) {
      const { bytesRead } = await file.read(
        bytes,
        length,
        bytes.length - length,
        length,
      );
      if (!bytesRead) break;
      length += bytesRead;
    }
    if (length !== info.size) throw Error("Bundled Git file size changed");
    return bytes.subarray(0, length);
  } finally {
    await file.close();
  }
}

export async function loadBundledGit(dir: URL): Promise<GitAssets | null> {
  // The older, terminal-only build has no bundled runtime. An incomplete
  // runtime directory is an error rather than permission to fetch Git.
  try {
    if (!(await stat(dir)).isDirectory())
      throw Error("Invalid bundled Git runtime directory");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw error;
  }
  const limit = 64 * 1024 * 1024;
  const manifest = JSON.parse(
    (await readBounded(new URL("runtime.json", dir), 4096)).toString("utf8"),
  );
  if (
    manifest?.format !== "wlc-debian-git-v1" ||
    typeof manifest.sha256 !== "string" ||
    !/^[a-f0-9]{64}$/u.test(manifest.sha256) ||
    !Number.isSafeInteger(manifest.size) ||
    manifest.size < 1 ||
    manifest.size > limit
  )
    throw Error("Invalid bundled Git manifest");
  const payload = await readBounded(
    new URL("packages.tgz", dir),
    limit,
    manifest.size,
  );
  const digest = createHash("sha256").update(payload).digest("hex");
  if (digest !== manifest.sha256)
    throw Error("Bundled Git package archive SHA-256 does not match");
  return { digest, payload };
}

export async function installBundledGit(
  vm: Pick<KernelHandle, "exec" | "mount">,
  assets: GitAssets,
) {
  // Expose only the host-verified archive, never the package directory.
  const mount = await vm.mount(
    mountPath,
    new MemoryFs({ "packages.tgz": assets.payload }),
    { readOnly: true, timeout: 10_000 },
  );
  try {
    const result = await vm.exec(
      "/bin/sh",
      ["-ec", install, "wlc", mountPath, assets.digest],
      {
        user: "root",
        timeout: 30_000,
        signal: AbortSignal.timeout(180_000),
        maxBuffer: 1024 * 1024,
      },
    );
    if (result.exitCode !== 0)
      throw Error(
        "Bundled Git installation in Debian failed (exit " +
          result.exitCode +
          ").",
      );
  } finally {
    await mount.unmount();
  }
  const version = await vm.exec("/usr/bin/git", ["--version"], {
    user: "user",
    signal: AbortSignal.timeout(10_000),
    maxBuffer: 4096,
  });
  if (version.exitCode !== 0 || !/^git version \d/u.test(version.stdout))
    throw Error("Bundled Git did not run as the Debian user");
  return version.stdout.trim();
}
