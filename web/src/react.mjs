import { asset, exec, loadSdk, WORKSPACE } from "./linux.mjs";

const project = `${WORKSPACE}/react`;
const maxArchive = 96 * 1024 * 1024;
const maxBundle = 512 * 1024;

export async function reactReady(vm) {
  const result = await vm.exec("test", ["-f", `${project}/.wlc-starter-v1`]);
  return result.exitCode === 0;
}

async function download(signal) {
  const response = await fetch(asset("react-starter.tgz"), {
    signal,
    redirect: "error",
    credentials: "same-origin",
  });
  const mediaType = response.headers.get("content-type")?.trim();
  if (
    !response.ok ||
    !response.body ||
    (mediaType &&
      !/^application\/(?:gzip|x-gzip|x-compressed-tar|x-tar|octet-stream)(?:;|$)/iu.test(
        mediaType,
      ))
  ) {
    await response.body?.cancel().catch(() => {});
    throw new Error(
      "React starter is unavailable. Run npm run prepare:react before building the web site.",
    );
  }
  const size = Number(response.headers.get("content-length"));
  if (!Number.isSafeInteger(size) || size <= 0 || size > maxArchive)
    throw new Error(
      "The static host must serve the starter archive with a valid Content-Length (at most 96 MiB).",
    );
  // With no transfer compression for the already compressed tarball, size is exact.
  const bytes = new Uint8Array(size);
  const reader = response.body.getReader();
  let offset = 0;
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      if (offset + value.length > size)
        throw new Error("React starter exceeds its advertised size.");
      bytes.set(value, offset);
      offset += value.length;
    }
  } finally {
    await reader.cancel().catch(() => {});
    reader.releaseLock();
  }
  if (offset !== size || bytes[0] !== 0x1f || bytes[1] !== 0x8b)
    throw new Error("The React starter is not a complete gzip archive.");
  return bytes;
}

export async function setupReact(vm, onStatus) {
  const cwd = WORKSPACE;
  if (await reactReady(vm)) return;
  await exec(
    vm,
    "sh",
    [
      "-ec",
      'if [ -e react ] || [ -L react ]; then echo "The react folder already exists. Move or rename it before creating a starter." >&2; exit 1; fi',
    ],
    { cwd },
  );
  onStatus("Downloading the React/Vite starter…");
  const bytes = await download(AbortSignal.timeout(120_000));
  const { MemoryFs } = await loadSdk();
  const fs = new MemoryFs({ "react-starter.tgz": bytes });
  const mount = await vm.mount("/wlc-react-assets", fs, { readOnly: true });
  try {
    onStatus("Installing the starter into Debian…");
    const install = `
      set -eu
      stage=$(mktemp -d .wlc-react.XXXXXX)
      trap 'rm -rf -- "$stage"' EXIT
      tar -xzf /wlc-react-assets/react-starter.tgz -C "$stage"
      mv -- "$stage/node" "$stage/project/.node"
      test -x "$stage/project/.node/bin/node"
      test -f "$stage/project/src/App.jsx"
      touch "$stage/project/.wlc-starter-v1"
      mv -nT -- "$stage/project" react
      test ! -d "$stage/project" || { echo "Another react folder appeared; it was not overwritten." >&2; exit 1; }
      sync
    `;
    await exec(vm, "sh", ["-c", install], {
      cwd,
      signal: AbortSignal.timeout(120_000),
      maxBuffer: 16384,
    });
    if (!(await vm.sync({ timeout: 8_000 })))
      throw new Error(
        "React files were installed but the disk flush did not complete. Try reopening the workspace.",
      );
  } finally {
    await mount.unmount({ timeout: 5_000 }).catch(() => {});
  }
}

export async function buildReact(vm) {
  const env = {
    PATH: `${project}/.node/bin:/usr/bin:/bin`,
    NODE_ENV: "production",
    npm_config_offline: "true",
  };
  await exec(
    vm,
    `${project}/.node/bin/node`,
    [
      "node_modules/vite/bin/vite.js",
      "build",
      "--config",
      "vite.preview.mjs",
      "--emptyOutDir",
    ],
    {
      cwd: project,
      env,
      maxBuffer: 64 * 1024,
      signal: AbortSignal.timeout(90_000),
    },
  );
  const options = {
    cwd: project,
    maxBuffer: maxBundle + 4,
    signal: AbortSignal.timeout(10_000),
  };
  const [js, css] = await Promise.all([
    exec(
      vm,
      "head",
      ["-c", String(maxBundle + 1), ".wlc-preview/app.js"],
      options,
    ),
    exec(
      vm,
      "sh",
      [
        "-ec",
        'if [ -f .wlc-preview/app.css ]; then head -c "$1" .wlc-preview/app.css; fi',
        "wlc",
        String(maxBundle + 1),
      ],
      options,
    ),
  ]);
  const encoder = new TextEncoder();
  if (!js || encoder.encode(js).length + encoder.encode(css).length > maxBundle)
    throw new Error(
      "React preview requires a bundle less than or equal to 512 KiB.",
    );
  return { js, css };
}

function data(type, text) {
  const bytes = new TextEncoder().encode(text);
  let binary = "";
  for (let offset = 0; offset < bytes.length; offset += 8192)
    binary += String.fromCharCode(...bytes.subarray(offset, offset + 8192));
  return `data:${type};base64,${btoa(binary)}`;
}

export function makeReactPreview({ js, css }) {
  // Guest source is only placed into data resources, never interpolated as HTML.
  // The inner context has an opaque origin and cannot read workspace storage.
  // The outer context restricts child navigations to data: URLs.
  const policy =
    "default-src 'none'; script-src data:; style-src data: 'unsafe-inline'; img-src data:; font-src data:; base-uri 'none'; form-action 'none'";
  const html = `<!doctype html><meta charset="utf-8"><meta name="referrer" content="no-referrer"><meta http-equiv="Content-Security-Policy" content="${policy}"><link rel="stylesheet" href="${data("text/css", css)}"><div id="root"></div><script src="${data("text/javascript", js)}" defer></script>`;
  return `<!doctype html><meta charset="utf-8"><meta name="referrer" content="no-referrer"><meta http-equiv="Content-Security-Policy" content="${policy}; frame-src data:"><style>html,body,iframe{margin:0;width:100%;height:100%;border:0;display:block}</style><iframe title="React app" sandbox="allow-scripts" referrerpolicy="no-referrer" src="${data("text/html", html)}"></iframe>`;
}
