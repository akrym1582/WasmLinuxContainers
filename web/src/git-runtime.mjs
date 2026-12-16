import { asset, exec, loadSdk } from "./linux.mjs";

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

export async function prepareGit(vm, signal) {
  const opts = { signal, redirect: "error", cache: "no-store" };
  const res = await fetch(asset("git-runtime/runtime.json"), opts);
  if (
    res.status === 404 ||
    res.headers.get("content-type")?.startsWith("text/html")
  ) {
    void res.body?.cancel().catch(() => {});
    return false; // A source-only website may omit the optional asset.
  }
  if (!res.ok) throw new Error("Could not load the bundled Git manifest.");
  const manifest = await res.json();
  if (
    manifest.format !== "wlc-debian-git-v1" ||
    !/^[a-f0-9]{64}$/u.test(manifest.sha256 ?? "") ||
    !Number.isSafeInteger(manifest.size) ||
    manifest.size < 1 ||
    manifest.size > 64 * 1024 * 1024
  )
    throw new Error("Invalid bundled Git manifest.");
  const response = await fetch(asset("git-runtime/packages.tgz"), opts);
  if (!response.ok || !response.body)
    throw new Error("Could not load the bundled Git packages.");
  const reader = response.body.getReader();
  const payload = new Uint8Array(manifest.size);
  let length = 0;
  try {
    for (;;) {
      const chunk = await reader.read();
      if (chunk.done) break;
      if (length + chunk.value.length > payload.length)
        throw new Error("Bundled Git packages exceed the manifest size.");
      payload.set(chunk.value, length);
      length += chunk.value.length;
    }
  } finally {
    void reader.cancel().catch(() => {});
    reader.releaseLock();
  }
  const digest = Array.from(
    new Uint8Array(await crypto.subtle.digest("SHA-256", payload)),
    (value) => value.toString(16).padStart(2, "0"),
  ).join("");
  if (length !== manifest.size || digest !== manifest.sha256)
    throw new Error("Bundled Git packages do not match the manifest.");
  const { MemoryFs } = await loadSdk();
  const mount = await vm.mount(
    mountPath,
    new MemoryFs({ "packages.tgz": payload }),
    {
      readOnly: true,
      timeout: 10_000,
    },
  );
  try {
    await exec(vm, "sh", ["-ec", install, "wlc", mountPath, digest], {
      user: "root",
      signal,
      maxBuffer: 128 * 1024,
    });
  } finally {
    await mount.unmount();
  }
  return true;
}
