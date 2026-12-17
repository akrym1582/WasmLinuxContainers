export const WORKSPACE = "/home/user/workspace";
const MAX_SOURCE_BYTES = 512 * 1024;

// The web extension stages this module beside the pinned image without Vite.
const BASE = import.meta.env
  ? new URL(import.meta.env.BASE_URL, location.href)
  : import.meta.url;
export const asset = (path) => new URL(path, BASE);

export function browserPrerequisite() {
  if (
    !isSecureContext ||
    !navigator.storage?.getDirectory ||
    !navigator.locks
  ) {
    return "Use an HTTPS or localhost page in a browser with OPFS and Web Locks.";
  }
  if (
    typeof WebAssembly.Suspending !== "function" ||
    typeof WebAssembly.promising !== "function"
  ) {
    return "This browser cannot run the Linux kernel (WebAssembly JSPI is unavailable). Try a supported Chromium browser.";
  }
  return null;
}

export function lockWorkspace() {
  return new Promise((resolve, reject) => {
    void navigator.locks
      .request("wlc-browser-debian-v1", { ifAvailable: true }, async (lock) => {
        if (!lock)
          throw new Error(
            "This workspace is already open in another tab. Stop it there first.",
          );
        await new Promise((release) => resolve(release));
      })
      .catch(reject);
  });
}

export async function bootLinux(
  onProgress,
  signal,
  relay,
  memoryMiB = 768,
  onHiddenRange,
) {
  const url = asset("debian.erofs");
  const check = await fetch(url, {
    headers: { Range: "bytes=0-1" },
    ...(onHiddenRange ? { credentials: "omit", redirect: "error" } : {}),
    signal: AbortSignal.any([signal, AbortSignal.timeout(10_000)]),
  });
  const range = check.headers.get("content-range");
  void check.body?.cancel().catch(() => {});
  const hidden =
    check.status === 206 &&
    range === null &&
    typeof onHiddenRange === "function";
  if (hidden) {
    onProgress({
      stage: "Verifying complete Debian image (Content-Range hidden)",
    });
  } else if (check.status !== 206 || range !== "bytes 0-1/77791232") {
    throw new Error(
      "Debian image unavailable or range requests are disabled. Run npm run prepare:assets before building and serve the assets with byte ranges.",
    );
  }
  const sdk = await loadSdk();
  // A direct BlockDevice stays in the extension's dedicated worker. SDK
  // subworkers accept serializable disk specs only.
  const distro = hidden ? await onHiddenRange(signal, sdk) : url.href;
  return sdk.createKernel({
    worker: !hidden,
    cpus: 1,
    memoryMiB,
    distro,
    disks: [
      {
        kind: "data",
        template: "bundled",
        backend: "opfs",
        name: "wlc-browser-v1",
      },
    ],
    // No net option by default; vsock shell and guest loopback still work.
    ...(relay
      ? { net: { kind: "net", backend: { kind: "wisp", servers: relay.url } } }
      : {}),
    onProgress,
    signal,
  });
}

export async function loadSdk() {
  try {
    return await import(/* @vite-ignore */ asset("runtime/web.mjs").href);
  } catch {
    throw new Error(
      "The unkernel browser SDK could not be loaded. Prepare the assets and check the static host MIME types.",
    );
  }
}

export async function exec(vm, cmd, args = [], options = {}) {
  const result = await vm.exec(cmd, args, options);
  if (result.exitCode !== 0)
    throw new Error(
      `Guest command ${cmd} failed: ${result.stderr.trim() || result.exitCode}`,
    );
  return result.stdout;
}

export async function initializeWorkspace(vm) {
  await exec(vm, "mkdir", ["-p", WORKSPACE]);
  return (await exec(vm, "uname", ["-m"])).trim();
}

function checkFile(file) {
  if (file !== "index.html") throw new Error("Unsupported editor file.");
}

export async function readSource(vm, file = "index.html") {
  checkFile(file);
  const result = await exec(
    vm,
    "sh",
    [
      "-ec",
      '[ ! -L "$1" ]; if [ -e "$1" ]; then [ -f "$1" ]; head -c "$2" -- "$1"; fi',
      "wlc",
      file,
      String(MAX_SOURCE_BYTES + 1),
    ],
    { cwd: WORKSPACE },
  );
  if (new TextEncoder().encode(result).length > MAX_SOURCE_BYTES)
    throw new Error("The editor supports files up to 512 KiB.");
  return result;
}

export async function saveSource(vm, source, file = "index.html") {
  checkFile(file);
  if (new TextEncoder().encode(source).length > MAX_SOURCE_BYTES)
    throw new Error("The editor supports files up to 512 KiB.");
  const write = `set -eu; tmp="$(mktemp "$1.wlc.XXXXXX")"; trap 'rm -f -- "$tmp"' EXIT; cat > "$tmp"; mv -fT -- "$tmp" "$1"; sync`;
  await exec(vm, "sh", ["-c", write, "wlc", file], {
    cwd: WORKSPACE,
    input: source,
  });
  if (!(await vm.sync({ timeout: 5_000 })))
    throw new Error(
      "The guest wrote the file but storage did not confirm the flush.",
    );
}

export function openShell(vm, cols, rows, env) {
  return vm.spawn("sh", ["-i"], { cwd: WORKSPACE, cols, rows, env });
}

export async function shutdownLinux(vm, warn) {
  if (!(await vm.sync({ timeout: 4_000 })))
    warn("The guest disk flush did not complete before shutdown.");
  vm.write("sudo poweroff\n");
  const halted = await Promise.race([
    vm.exited,
    new Promise((resolve) => setTimeout(resolve, 8_000)),
  ]);
  if (!halted) {
    warn(
      "Debian did not power off in time; it was stopped. Check your saved files on next start.",
    );
    await vm.stop();
  }
}
