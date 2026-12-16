import configText from "../react-starter/.devcontainer/devcontainer.json?raw";
import index from "../react-starter/index.html?raw";
import pkg from "../react-starter/package.json?raw";
import lockfile from "../react-starter/package-lock.json?raw";
import viteConfig from "../react-starter/vite.preview.mjs?raw";
import app from "../react-starter/src/App.jsx?raw";
import entry from "../react-starter/src/main.jsx?raw";
import style from "../react-starter/src/style.css?raw";
import { asset, exec, loadSdk, WORKSPACE } from "./linux.mjs";
import { parseDevContainer } from "./devcontainer.mjs";

export const DEVCONTAINER_MEMORY = 2048;
export const DEVCONTAINER_FILES = [
  "devcontainer/src/App.jsx",
  "devcontainer/src/main.jsx",
  "devcontainer/src/style.css",
];
const SAMPLE_IMAGE =
  "docker.io/library/node:24-bookworm-slim@sha256:115c0283a4266dd3efe6c0cd3841738842d8fd66fb8b4fd2eebbaee2ff7d27b8";
const SAMPLE_ROOT = "/workspaces/react-vite";
const PORT = 5173;
const NAME = "wlc-react-devcontainer";
const LAB = "/tmp/wlc-browser-devcontainer";
const PROJECT = `${LAB}/project`;
const SAVED = `${WORKSPACE}/devcontainer`;
const ASSETS = "/wlc-devcontainer-assets";
const ENGINE = `${LAB}/engine`;
const CRUN = `${ENGINE}/usr/bin/crun`;
const DOCKER = `${ENGINE}/usr/bin/docker`;
const MAX_ARCHIVE = 96 * 1024 * 1024;
const MAX_BUNDLE = 512 * 1024;
const env = {
  PATH: `${ENGINE}/usr/bin:${ENGINE}/usr/sbin:/usr/sbin:/usr/bin:/bin`,
  LD_LIBRARY_PATH: `${ENGINE}/usr/lib/aarch64-linux-gnu`,
  DOCKER_HOST: "unix:///run/wlc-browser-devcontainer.sock",
  DOCKER_CONFIG: `${LAB}/docker-config`,
};

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
function requireSample(config) {
  if (
    config.image !== SAMPLE_IMAGE ||
    config.workspaceFolder !== SAMPLE_ROOT ||
    config.forwardPorts.length !== 1 ||
    config.forwardPorts[0] !== PORT
  ) {
    throw new Error(
      "Only the repository's digest-pinned ARM64 React/Vite sample is supported.",
    );
  }
}

export async function devcontainerFilesReady(vm) {
  const result = await vm.exec("test", ["-f", `${SAVED}/.wlc-devcontainer-v1`]);
  return result.exitCode === 0;
}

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

async function prepareVm(vm, engineBytes, mountSource, signal, sample = true) {
  const { MemoryFs } = await loadSdk();
  const fs = new MemoryFs({
    "engine.tgz": engineBytes,
    project: {
      "index.html": index,
      "package.json": pkg,
      "package-lock.json": lockfile,
      "vite.preview.mjs": viteConfig,
      ".devcontainer": { "devcontainer.json": configText },
      src: { "App.jsx": app, "main.jsx": entry, "style.css": style },
    },
  });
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
      mount -t tmpfs -o size=1240m,mode=0755 "$6" "$1"
      mkdir -p "$2" "$3" "$1/docker-config"
      chmod 0700 "$1/docker-config"
      tar -xzf "$4/engine.tgz" -C "$2"
      cp -R "$4/project/." "$3/"
      chown -R 1000:1000 "$3"
      current=$(readlink /usr/bin/crun || true)
      if [ -L /usr/bin/crun ] || [ -e /usr/bin/crun ]; then
        [ "$current" = "$5" ] || { echo 'Existing crun is not managed by this workspace' >&2; exit 1; }
      else
        ln -s "$5" /usr/bin/crun
      fi
      test -x /usr/local/libexec/kw-docker-runtime
      cat > "$1/daemon.json" <<'JSON'
{"data-root":"/tmp/wlc-browser-devcontainer/docker","exec-root":"/run/wlc-browser-devcontainer","pidfile":"/run/wlc-browser-devcontainer.pid","hosts":["unix:///run/wlc-browser-devcontainer.sock"],"bridge":"none","iptables":false,"ip6tables":false,"ip-forward":false,"ip-masq":false,"storage-driver":"overlay2","default-cgroupns-mode":"host","default-runtime":"kw-crun","runtimes":{"kw-crun":{"path":"/usr/local/libexec/kw-docker-runtime"}}}
JSON
    `;
    await root(
      vm,
      "sh",
      ["-ec", script, "wlc", LAB, ENGINE, PROJECT, ASSETS, CRUN, mountSource],
      signal,
      120_000,
    );
    if (!sample) return;
    const seed = `
      set -eu
      umask 077
      if [ -f "$1/.wlc-devcontainer-v1" ]; then
        if [ -L "$1" ] || [ -L "$1/src" ] || [ ! -d "$1/src" ]; then
          echo 'The saved Dev Container source is not a regular directory' >&2
          exit 1
        fi
        exit 0
      fi
      if [ -e "$1" ] || [ -L "$1" ]; then
        echo 'An existing Dev Container workspace was not overwritten' >&2; exit 1
      fi
      tmp=$(mktemp -d "$1.seed.XXXXXX")
      trap 'rm -rf -- "$tmp"' EXIT
      cp -R "$2/src" "$tmp/src"
      touch "$tmp/.wlc-devcontainer-v1"
      mv -nT -- "$tmp" "$1"
      test ! -d "$tmp"
      sync
    `;
    await exec(vm, "sh", ["-ec", seed, "wlc", SAVED, ASSETS + "/project"], {
      maxBuffer: 16_384,
      signal: AbortSignal.any([signal, AbortSignal.timeout(30_000)]),
    });
    if (!(await vm.sync({ timeout: 8_000 })))
      throw new Error("Source disk flush did not complete.");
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
      if [ "$actual" = "$3" ]; then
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

async function startEngine(vm, session, status, signal, sample) {
  status("Downloading and checking the optional Docker assets…");
  const fetchSignal = AbortSignal.any([signal, AbortSignal.timeout(120_000)]);
  const manifest = await expectedArchive(fetchSignal);
  const bytes = await archiveBytes(manifest, fetchSignal);
  status("Preparing an ephemeral Docker Engine inside Debian…");
  session.prepared = true;
  // The kernel records this random source atomically when mount succeeds.
  // Cleanup must not tear down a pre-existing mount if setup is rejected.
  session.mountSource = "wlc-" + crypto.randomUUID();
  await prepareVm(vm, bytes, session.mountSource, signal, sample);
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

export async function openDevContainer(vm, session, status, signal) {
  const config = parseDevContainer(configText);
  requireSample(config);
  await startEngine(vm, session, status, signal, true);
  await pullImage(vm, config.image, status, signal);

  status("Starting the Dev Container and installing locked dependencies…");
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
      // This is Debian's network namespace, not the host PC. It is necessary for
      // npm through the opt-in relay and Vite on the guest-only loopback.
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
      `type=bind,source=${PROJECT},target=${config.workspaceFolder}`,
      "--mount",
      `type=bind,source=${SAVED}/src,target=${config.workspaceFolder}/src,readonly`,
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
  await docker(
    vm,
    [
      "exec",
      NAME,
      "npm",
      "ci",
      "--ignore-scripts",
      "--no-audit",
      "--no-fund",
      "--registry",
      "https://registry.npmjs.org/",
    ],
    signal,
    90_000,
  );

  status("Starting Vite on guest loopback (port 5173)…");
  const server = await vm.spawn(
    DOCKER,
    [
      "exec",
      NAME,
      "node",
      "node_modules/vite/bin/vite.js",
      "--host",
      "127.0.0.1",
      "--port",
      String(PORT),
      "--strictPort",
    ],
    { user: "root", env, signal },
  );
  session.server = server;
  const serverLog = logProcess(server);
  let ended = false;
  void server.ended.then(
    () => {
      ended = true;
    },
    () => {
      ended = true;
    },
  );
  for (let attempt = 0; attempt < 90; attempt++) {
    signal.throwIfAborted();
    if (ended)
      throw new Error(
        `The container Vite server exited: ${serverLog.text().trim()}`,
      );
    try {
      const r = await vm.fetch(`http://127.0.0.1:${PORT}/src/App.jsx`, {
        signal: AbortSignal.any([signal, AbortSignal.timeout(4_000)]),
      });
      const transformed = await r.text();
      if (
        r.ok &&
        transformed.includes("/node_modules/") &&
        /javascript/iu.test(r.headers.get("content-type") ?? "")
      ) {
        return;
      }
    } catch (error) {
      if (signal.aborted) throw error;
    }
    await sleep(400);
  }
  throw new Error(
    `Vite did not serve transformed JSX: ${serverLog.text().trim()}`,
  );
}

export async function openProjectContainer(
  vm,
  session,
  directory,
  status,
  signal,
) {
  if (
    !/^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/u.test(directory) ||
    directory === "devcontainer"
  )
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
  await startEngine(vm, session, status, signal, false);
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

export async function buildDevContainer(vm, signal) {
  await docker(
    vm,
    [
      "exec",
      NAME,
      "node",
      "node_modules/vite/bin/vite.js",
      "build",
      "--config",
      "vite.preview.mjs",
      "--emptyOutDir",
    ],
    signal,
    90_000,
  );
  const options = {
    maxBuffer: MAX_BUNDLE + 16,
    signal: AbortSignal.any([signal, AbortSignal.timeout(10_000)]),
  };
  const [js, css] = await Promise.all([
    exec(
      vm,
      "head",
      ["-c", String(MAX_BUNDLE + 1), `${PROJECT}/.wlc-preview/app.js`],
      options,
    ),
    exec(
      vm,
      "sh",
      [
        "-ec",
        'if [ -f "$1" ]; then head -c "$2" "$1"; fi',
        "wlc",
        `${PROJECT}/.wlc-preview/app.css`,
        String(MAX_BUNDLE + 1),
      ],
      options,
    ),
  ]);
  const e = new TextEncoder();
  if (!js || e.encode(js).length + e.encode(css).length > MAX_BUNDLE)
    throw new Error("The container preview bundle exceeds 512 KiB.");
  return { js, css };
}
