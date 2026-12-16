import { sampleServer, starter } from "./sample.mjs";

export const WORKSPACE = "/home/user/workspace";
const MAX_SOURCE_BYTES = 512 * 1024;

const BASE = new URL(import.meta.env.BASE_URL, location.href);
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

export async function bootLinux(onProgress, signal, relay, memoryMiB = 768) {
  const url = asset("debian.erofs");
  const check = await fetch(url, {
    headers: { Range: "bytes=0-1" },
    signal: AbortSignal.any([signal, AbortSignal.timeout(10_000)]),
  });
  const range = check.headers.get("content-range");
  void check.body?.cancel().catch(() => {});
  if (check.status !== 206 || range !== "bytes 0-1/77791232") {
    throw new Error(
      "Debian image unavailable or range requests are disabled. Run npm run prepare:assets before building and serve the assets with byte ranges.",
    );
  }
  const sdk = await loadSdk();
  return sdk.createKernel({
    worker: true,
    cpus: 1,
    memoryMiB,
    distro: url.href,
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
  const create =
    'set -eu; if [ ! -e "$1" ]; then (umask 077; set -C; cat > "$1"); fi';
  await exec(vm, "sh", ["-c", create, "wlc", "index.html"], {
    cwd: WORKSPACE,
    input: starter,
  });
  await exec(vm, "sh", ["-c", create, "wlc", "/home/user/wlc-preview.pl"], {
    input: sampleServer,
  });
  return (await exec(vm, "uname", ["-m"])).trim();
}

export const editableFiles = [
  "index.html",
  "react/src/App.jsx",
  "react/src/main.jsx",
  "react/src/style.css",
  "devcontainer/src/App.jsx",
  "devcontainer/src/main.jsx",
  "devcontainer/src/style.css",
];

function checkFile(file) {
  if (!editableFiles.includes(file))
    throw new Error("Unsupported editor file.");
}

export async function readSource(vm, file = "index.html") {
  checkFile(file);
  const result = await exec(
    vm,
    "head",
    ["-c", String(MAX_SOURCE_BYTES + 1), "--", file],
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

export function openShell(vm, cols, rows) {
  return vm.spawn("sh", ["-i"], { cwd: WORKSPACE, cols, rows });
}

export function startSampleServer(vm) {
  return vm.spawn("perl", ["/home/user/wlc-preview.pl"], {
    cwd: WORKSPACE,
    pty: true,
  });
}
