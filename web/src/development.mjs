import { WORKSPACE, loadSdk } from "./linux.mjs";
import { files, validatePath } from "./workspace.mjs";

const nodeArchive = [
  "https://registry.npmjs.org/node-linux-arm64/-/node-linux-arm64-24.22.3.tgz",
  "sha512-IZx0J52/1NDwAsY2iyWR9nlPIYuYviTWetjj8+ElvYQh2+XRhLfCfkbFEF/2O5vGI2hcUbyPNHV+nz342FbJXw==",
];
const npmArchive = [
  "https://registry.npmjs.org/npm/-/npm-11.19.1.tgz",
  "sha512-ztsxKxt/kkIaAs+2i0GU6I+DRmUdrNasxTZKJe9TCdSjKxlhah/4r/hl5ygMD6XAg1qZ9c2TNomR4qgOydp10g==",
];

export function dependencies(lock) {
  if (![2, 3].includes(lock.lockfileVersion) || !lock.packages)
    throw Error("Requires a v2/v3 package-lock.json");
  const unique = new Map();
  for (const [key, item] of Object.entries(lock.packages)) {
    if (!key) continue;
    if (
      item.optional &&
      ((item.os && !item.os.includes("linux")) ||
        (item.cpu && !item.cpu.includes("arm64")) ||
        (item.libc && !item.libc.includes("glibc")))
    )
      continue;
    if (item.inBundle) continue;
    if (
      !/^https:\/\/registry\.npmjs\.org\/(?:@[\w.-]+\/)?[\w.-]+\/-\/[\w.+-]+\.tgz$/.test(
        item.resolved,
      ) ||
      !/^sha512-[a-zA-Z0-9+/]{86}==$/.test(item.integrity)
    )
      throw Error("Unsupported dependency or missing SHA-512: " + key);
    unique.set(item.resolved, item.integrity);
  }
  if (unique.size > 1000) throw Error("Too many dependencies");
  return [...unique];
}

export async function bounded(response, limit) {
  if (!response.body) return new Uint8Array();
  const reader = response.body.getReader();
  let length = 0;
  const chunks = [];
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      length += value.length;
      if (length > limit) throw Error("Response exceeds limit");
      chunks.push(value);
    }
  } finally {
    await reader.cancel().catch(() => {});
  }
  const out = new Uint8Array(length);
  let offset = 0;
  for (const part of chunks) {
    out.set(part, offset);
    offset += part.length;
  }
  return out;
}

async function archive([url, integrity], signal) {
  const r = await fetch(url, {
    credentials: "omit",
    redirect: "error",
    signal,
  });
  if (!r.ok) throw Error("npm HTTP " + r.status);
  const bytes = await bounded(r, 64 * 1024 * 1024);
  if (
    "sha512-" +
      new Uint8Array(
        await crypto.subtle.digest("SHA-512", bytes),
      ).toBase64() !==
    integrity
  )
    throw Error("npm integrity mismatch");
  return bytes;
}

export function projectPath(folder) {
  validatePath("/" + folder);
  if (folder.includes("/")) throw Error("Invalid project");
  return WORKSPACE + "/" + folder;
}

async function checked(vm, cmd, args, options) {
  const r = await vm.exec(cmd, args, { ...options, maxBuffer: 262144 });
  if (r.exitCode !== 0)
    throw Error(
      "Guest " +
        cmd +
        " failed (" +
        r.exitCode +
        "). Check engines, scripts, available disk and ARM64 dependencies.",
    );
  return r.stdout;
}

export async function restore(vm, folder, signal, progress) {
  const cwd = projectPath(folder);
  const read = async (name) =>
    JSON.parse(
      new TextDecoder().decode(
        Uint8Array.fromBase64(
          (
            await files(
              vm,
              { op: "read", path: "/" + folder + "/" + name },
              new Uint8Array(),
              signal,
            )
          ).data,
        ),
      ),
    );
  const pkg = await read("package.json");
  const deps = dependencies(await read("package-lock.json"));
  progress(
    "Guest Node 24.22.3, npm 11.19.1. Required Node: " +
      (pkg.engines?.node ?? "unspecified"),
  );
  const assets = {};
  let remaining = 192 * 1024 * 1024;
  for (const [i, item] of [nodeArchive, npmArchive, ...deps].entries()) {
    if (i % 10 === 0)
      progress("Verifying npm archives " + i + "/" + (deps.length + 2));
    const bytes = await archive(item, signal);
    if ((remaining -= bytes.length) < 0)
      throw Error("npm archives exceed 192 MiB");
    assets[i + ".tgz"] = bytes;
  }
  const { MemoryFs } = await loadSdk();
  const mount = await vm.mount("/wlc-npm", new MemoryFs(assets), {
    readOnly: true,
    timeout: 10000,
  });
  try {
    const dir = (await checked(vm, "mktemp", ["-d"], { signal })).trim();
    progress("Preparing the guest npm cache");
    await checked(
      vm,
      "sh",
      [
        "-ec",
        `
 cd "$1"
 mkdir node npm
 tar xzf /wlc-npm/0.tgz -C node --strip-components=1 package/bin/node
 tar xzf /wlc-npm/1.tgz -C npm --strip-components=1
 ln -s ../../npm/bin/npm-cli.js node/bin/npm
 export PATH="$1/node/bin:$PATH"
 node -e '
 const fs=require("fs"),cache=require("./npm/node_modules/cacache");
 (async()=>{for(const f of fs.readdirSync("/wlc-npm")){
 if(!/^[0-9]+[.]tgz$/.test(f)||parseInt(f)<2)continue;
 await cache.put("./cache/_cacache","wlc-"+f,fs.readFileSync("/wlc-npm/"+f),{algorithms:["sha512"]});
 }})()'
 `,
        "prepare",
        dir,
      ],
      { signal },
    );
    progress("Running npm ci --offline");
    const env = {
      PATH: dir + "/node/bin:/usr/local/bin:/usr/bin:/bin",
      npm_config_cache: dir + "/cache",
      npm_config_offline: "true",
    };
    await checked(
      vm,
      "npm",
      ["ci", "--offline", "--engine-strict", "--no-fund", "--no-audit"],
      { env, cwd, signal },
    );
    return { cwd, env };
  } finally {
    await mount.unmount();
  }
}

export async function http(vm, { port, path, method, mime }, bytes, signal) {
  if (
    !Number.isInteger(port) ||
    port < 1024 ||
    port > 65535 ||
    typeof path !== "string" ||
    !/^\/(?!\/)/.test(path) ||
    path.includes("\\") ||
    !["GET", "HEAD", "POST", "PUT", "PATCH", "DELETE"].includes(method)
  )
    throw Error("Invalid preview request");
  const url = new URL(path, "http://127.0.0.1:" + port);
  if (url.origin !== "http://127.0.0.1:" + port)
    throw Error("Invalid preview origin");
  const r = await vm.fetch(url.href, {
    method,
    signal,
    redirect: "error",
    headers: mime ? { "content-type": mime } : {},
    body: bytes.length ? bytes : undefined,
  });
  return {
    status: r.status,
    mime: r.headers.get("content-type") ?? "application/octet-stream",
    data: (await bounded(r, 4194304)).toBase64(),
  };
}
