import { asset, exec, loadSdk, WORKSPACE } from "./linux.mjs";
import { parseDevContainer } from "./devcontainer.mjs";

export const DEVCONTAINER_MEMORY = 2048;
const NAME = "wlc-project-devcontainer";
const LAB = "/tmp/wlc-browser-devcontainer";
const ASSETS = "/wlc-devcontainer-assets";
const ENGINE = `${LAB}/engine`;
const CRUN = `${ENGINE}/usr/bin/crun`;
export const DOCKER = `${ENGINE}/usr/bin/docker`;
const MAX_ARCHIVE = 96 * 1024 * 1024;
export const env = {
  PATH: `${ENGINE}/usr/bin:${ENGINE}/usr/sbin:/usr/sbin:/usr/bin:/bin`,
  LD_LIBRARY_PATH: `${ENGINE}/usr/lib/aarch64-linux-gnu`,
  DOCKER_HOST: "unix:///run/wlc-browser-devcontainer.sock",
  DOCKER_CONFIG: `${LAB}/docker-config`,
};

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
async function expectedArchive(signal) {
  const r = await fetch(asset("devcontainer/runtime.json"), {
    signal,
    cache: "no-store",
    redirect: "error",
  });
  if (!r.ok || !r.headers.get("content-type")?.startsWith("application/json")) {
    void r.body?.cancel().catch(() => {});
    throw new Error(
      "Docker assets unavailable; run npm run prepare:devcontainer before building.",
    );
  }
  const manifest = await r.json();
  if (
    !Number.isSafeInteger(manifest.size) ||
    manifest.size < 1 ||
    manifest.size > MAX_ARCHIVE ||
    !/^[a-f0-9]{64}$/u.test(manifest.sha256 ?? "")
  )
    throw new Error("Invalid browser Docker asset manifest.");
  return manifest;
}

async function archiveBytes(manifest, signal) {
  const r = await fetch(asset("devcontainer/engine.tgz"), {
    signal,
    redirect: "error",
  });
  const length = r.headers.get("content-length");
  if (
    !r.ok ||
    !r.body ||
    (length !== null && Number(length) !== manifest.size) ||
    r.headers.get("content-type")?.startsWith("text/html")
  ) {
    void r.body?.cancel().catch(() => {});
    throw new Error(
      `Docker archive unavailable (HTTP ${r.status}, length ${length ?? "not sent"}; expected ${manifest.size} bytes).`,
    );
  }
  const output = new Uint8Array(manifest.size);
  const reader = r.body.getReader();
  let offset = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value.length + offset > output.length)
        throw new Error("Docker archive exceeds its manifest size.");
      output.set(value, offset);
      offset += value.length;
    }
  } finally {
    void reader.cancel().catch(() => {});
    reader.releaseLock();
  }
  const digest = [
    ...new Uint8Array(await crypto.subtle.digest("SHA-256", output)),
  ]
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
  if (offset !== output.length || digest !== manifest.sha256)
    throw new Error("Docker archive SHA-256 mismatch.");
  return output;
}

function root(vm, cmd, args, signal, timeout = 10_000) {
  return exec(vm, cmd, args, {
    user: "root",
    env,
    maxBuffer: 32 * 1024,
    signal: AbortSignal.any([signal, AbortSignal.timeout(timeout)]),
  });
}

function docker(vm, args, signal, timeout) {
  return root(vm, DOCKER, args, signal, timeout);
}

function logProcess(pty, limit = 4096) {
  let text = "";
  const decoder = new TextDecoder();
  const stream = pty.output
    .pipeTo(
      new WritableStream({
        write: (bytes) => {
          text = (text + decoder.decode(bytes, { stream: true })).slice(-limit);
        },
      }),
    )
    .catch(() => {});
  return { stream, text: () => text };
}

async function prepareVm(vm, engineBytes, mountSource, signal) {
  const { MemoryFs } = await loadSdk();
  const fs = new MemoryFs({ "engine.tgz": engineBytes });
  const mount = await vm.mount(ASSETS, fs, { readOnly: true, timeout: 10_000 });
  try {
    // Create runtime/dependency/image data on guest tmpfs, never on browser OPFS.
    // The bundled unkernel runtime calls /usr/bin/crun. Only install/remove our
    // exact symlink, never replace an unrelated binary or symlink.
    const script = `
      set -eu
      umask 022
      test ! -L "$1"
      mkdir -p "$1"
      if mountpoint -q "$1"; then echo 'Docker workspace already mounted' >&2; exit 1; fi
      mount -t tmpfs -o size=1240m,mode=0755 "$5" "$1"
      mkdir -p "$2" "$1/docker-config"
      chmod 0700 "$1/docker-config"
      tar -xzf "$3/engine.tgz" -C "$2"
      current=$(readlink /usr/bin/crun || true)
      if [ -L /usr/bin/crun ] || [ -e /usr/bin/crun ]; then
        [ "$current" = "$4" ] || { echo 'Existing crun is not managed by this workspace' >&2; exit 1; }
      else
        ln -s "$4" /usr/bin/crun
      fi
      test -x /usr/local/libexec/kw-docker-runtime
      cat > "$1/daemon.json" <<'JSON'
{"data-root":"/tmp/wlc-browser-devcontainer/docker","exec-root":"/run/wlc-browser-devcontainer","pidfile":"/run/wlc-browser-devcontainer.pid","hosts":["unix:///run/wlc-browser-devcontainer.sock"],"bridge":"none","iptables":false,"ip6tables":false,"ip-forward":false,"ip-masq":false,"storage-driver":"overlay2","default-cgroupns-mode":"host","default-runtime":"kw-crun","runtimes":{"kw-crun":{"path":"/usr/local/libexec/kw-docker-runtime"}}}
JSON
    `;
    await root(
      vm,
      "sh",
      ["-ec", script, "wlc", LAB, ENGINE, ASSETS, CRUN, mountSource],
      signal,
      120_000,
    );
  } finally {
    await mount.unmount({ timeout: 6_000 }).catch(() => {});
  }
}

export async function stopDevContainer(vm, session) {
  const signal = AbortSignal.timeout(15_000);
  if (session?.daemon) {
    await docker(vm, ["rm", "-f", NAME], signal, 5_000).catch(() => {});
    await root(
      vm,
      "sh",
      [
        "-ec",
        'test ! -f /run/wlc-browser-devcontainer.pid || kill -TERM "$(cat /run/wlc-browser-devcontainer.pid)"',
      ],
      signal,
      4_000,
    ).catch(() => {});
    await Promise.race([session.daemon.ended.catch(() => {}), sleep(4_000)]);
    await session.daemon.close().catch(() => {});
    session.daemon = null;
    session.server = null;
  }
  if (session?.prepared) {
    await root(
      vm,
      "sh",
      [
        "-ec",
        `
      actual=$(findmnt -n -o SOURCE --mountpoint "$2" 2>/dev/null || true)
      if [ -n "$3" ] && [ "$actual" = "$3" ]; then
        # dockerd can leave a self-bind after an interrupted first start.
        # Only release a child on this session's randomly tagged tmpfs.
        child=$(findmnt -n -o SOURCE --mountpoint "$2/docker" 2>/dev/null || true)
        case "$child" in
          "") ;;
          "$3"|"$3[/docker]") umount "$2/docker" ;;
          *) exit 1 ;;
        esac
        if [ "$(readlink /usr/bin/crun || true)" = "$1" ]; then rm /usr/bin/crun; fi
        umount "$2"
      fi
    `,
        "wlc",
        CRUN,
        LAB,
        session.mountSource,
      ],
      signal,
      5_000,
    ).catch(() => {});
    session.prepared = false;
  }
}

async function waitDocker(vm, process, signal) {
  let ended = false;
  void process.ended.then(
    () => {
      ended = true;
    },
    () => {
      ended = true;
    },
  );
  for (let attempt = 0; attempt < 90; attempt++) {
    signal.throwIfAborted();
    if (ended) throw new Error("The Docker daemon exited before it was ready.");
    try {
      if (
        (
          await docker(vm, ["info", "--format", "{{.Driver}}"], signal, 3_000)
        ).trim() === "overlay2"
      )
        return;
    } catch (error) {
      if (signal.aborted) throw error;
    }
    await sleep(500);
  }
  throw new Error("The Docker daemon did not become ready.");
}

export async function startEngine(vm, session, status, signal) {
  status("Downloading and checking the optional Docker assets…");
  const fetchSignal = AbortSignal.any([signal, AbortSignal.timeout(120_000)]);
  const manifest = await expectedArchive(fetchSignal);
  const bytes = await archiveBytes(manifest, fetchSignal);
  status("Preparing an ephemeral Docker Engine inside Debian…");
  session.prepared = true;
  // The kernel records this random source atomically when mount succeeds.
  // Cleanup must not tear down a pre-existing mount if setup is rejected.
  session.mountSource = "wlc-" + crypto.randomUUID();
  await prepareVm(vm, bytes, session.mountSource, signal);
  session.daemon = await vm.spawn(
    `${ENGINE}/usr/sbin/dockerd`,
    ["--config-file", `${LAB}/daemon.json`],
    { user: "root", env, signal },
  );
  const daemonLog = logProcess(session.daemon);
  try {
    await waitDocker(vm, session.daemon, signal);
  } catch (error) {
    throw new Error(`${error.message} ${daemonLog.text().trim()}`);
  }
}

async function pullImage(vm, image, status, signal) {
  status("Pulling the Linux ARM64 image…");
  await docker(
    vm,
    ["pull", "--platform", "linux/arm64", image],
    signal,
    150_000,
  );
  const inspect = await docker(
    vm,
    ["image", "inspect", "--format", "{{.Os}}/{{.Architecture}}", image],
    signal,
  );
  if (inspect.trim() !== "linux/arm64")
    throw new Error("Docker pulled a non-Linux or non-ARM64 image.");
}

export async function openProjectContainer(
  vm,
  session,
  directory,
  status,
  signal,
) {
  if (!/^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/u.test(directory))
    throw new Error(
      "Choose an existing direct child directory in the Debian workspace.",
    );
  const checkout = WORKSPACE + "/" + directory;
  const read = `
    set -eu
    [ "$(realpath -e -- "$1")" = "$1" ] && [ "$(realpath -e -- "$2")" = "$2" ] &&
      [ -f "$2" ] && [ -d "$1" ] && [ -w "$1" ] ||
      { echo 'Checkout and config must be local, regular, writable paths without symlinks.' >&2; exit 1; }
    head -c 65537 -- "$2"
  `;
  const file = checkout + "/.devcontainer/devcontainer.json";
  const text = await exec(vm, "sh", ["-ec", read, "wlc", checkout, file], {
    signal,
    maxBuffer: 65537,
  });
  if (new TextEncoder().encode(text).length > 65536)
    throw new Error("devcontainer.json exceeds 64 KiB.");
  const config = parseDevContainer(text, { project: true });
  await startEngine(vm, session, status, signal);
  await pullImage(vm, config.image, status, signal);
  // Recheck after the network operation. No lifecycle executes before this.
  await exec(vm, "sh", ["-ec", read, "wlc", checkout, file], {
    signal,
    maxBuffer: 65537,
  });
  await docker(
    vm,
    [
      "run",
      "--detach",
      "--name",
      NAME,
      "--pull",
      "never",
      "--platform",
      "linux/arm64",
      "--network",
      "host",
      "--user",
      "1000:1000",
      "--read-only",
      "--cap-drop",
      "ALL",
      "--security-opt",
      "no-new-privileges",
      "--tmpfs",
      "/tmp:rw,nosuid,nodev,size=192m",
      "--mount",
      `type=bind,source=${checkout},target=${config.workspaceFolder}`,
      "--workdir",
      config.workspaceFolder,
      "--env",
      "HOME=/tmp",
      "--entrypoint",
      "/bin/sleep",
      config.image,
      "infinity",
    ],
    signal,
    35_000,
  );
  const id = await docker(
    vm,
    [
      "exec",
      "--user",
      config.remoteUser,
      NAME,
      "/bin/sh",
      "-ec",
      '[ "$(id -u)" = 1000 ] && [ "$(id -g)" = 1000 ] && test -w .',
    ],
    signal,
  );
  void id;
  session.project = { ...config, directory };
  return config;
}

export function openContainerShell(vm, cols, rows, session) {
  const user = session?.project?.remoteUser;
  return vm.spawn(
    DOCKER,
    ["exec", "-it", ...(user ? ["--user", user] : []), NAME, "/bin/sh"],
    {
      user: "root",
      env,
      cols,
      rows,
    },
  );
}
