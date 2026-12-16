import { createServer } from "node:net";
import { isAbsolute } from "node:path";
import { execFile } from "node:child_process";
import { promisify } from "node:util";

export function ports(values: unknown): string[] {
  const used = new Set<number>();
  if (!Array.isArray(values)) throw Error("ports");
  for (const pair of values) {
    if (typeof pair !== "string" || !/^[1-9]\d{0,4}:[1-9]\d{0,4}$/.test(pair))
      throw Error("ports");
    const [host, guest] = pair.split(":").map(Number);
    if (Math.max(host, guest) > 65535 || used.has(host)) throw Error("ports");
    used.add(host);
  }
  return values;
}

export async function checkPort(pair: string) {
  await new Promise<void>((ok, fail) => {
    const server = createServer();
    server.once("error", fail);
    server.listen(Number(pair.split(":")[0]), "127.0.0.1", () =>
      server.close(() => ok()),
    );
  });
}

export function resources(cpus: unknown, memoryMiB: unknown) {
  if (
    typeof cpus !== "number" ||
    !Number.isInteger(cpus) ||
    cpus < 1 ||
    cpus > 8
  )
    throw Error("cpus must be an integer from 1 to 8");
  if (
    typeof memoryMiB !== "number" ||
    !Number.isInteger(memoryMiB) ||
    memoryMiB < 512 ||
    memoryMiB > 4096 ||
    memoryMiB % 256 !== 0
  )
    throw Error("memoryMiB must be 512–4096 in steps of 256");
  return { cpus, memoryMiB };
}

export function launchArgs(
  cli: string,
  root: string,
  write: boolean,
  forwards: string[],
  disk?: string,
  allocation = resources(1, 2048),
  offlineDistro?: string,
) {
  if (/[\r\n]|:\//.test(root)) throw Error("path");
  const { cpus, memoryMiB } = resources(allocation.cpus, allocation.memoryMiB);
  if (offlineDistro !== undefined && !isAbsolute(offlineDistro))
    throw Error("offline distro path");
  return [
    cli,
    "--distro",
    offlineDistro ?? "debian",
    ...(offlineDistro === undefined ? [] : ["--no-net"]),
    "--mem",
    String(memoryMiB),
    "--cpus",
    String(cpus),
    "--mount",
    root + ":/work" + (write ? "" : ":ro"),
    ...(disk ? ["--data", disk] : []),
    ...ports(forwards).flatMap((p) => ["--forward", p]),
  ];
}

// Probe the same executable and Node mode the integrated terminal will use.
// unkernel exercises an actual Wasm suspend/resume, not just API presence.
export async function bundledRuntime(cwd: string) {
  if (!process.versions.electron) return undefined;
  const env = { ELECTRON_RUN_AS_NODE: "1" };
  try {
    const node = await probeRuntime(
      process.execPath,
      cwd,
      [
        "--input-type=module",
        "-e",
        'import { checkSupport } from "unkernel"; if ((await checkSupport()).ok) console.log(process.versions.node);',
      ],
      env,
    );
    return { ...node, env };
  } catch {
    // An older Electron or a disabled RunAsNode fuse can fail this probe.
    return undefined;
  }
}

export async function runtime(path: string, cwd: string) {
  return probeRuntime(path, cwd, [
    "-p",
    'typeof WebAssembly.Suspending==="function" && typeof WebAssembly.promising==="function" && process.versions.node',
  ]);
}

async function probeRuntime(
  path: string,
  cwd: string,
  args: string[],
  env: NodeJS.ProcessEnv = {},
) {
  if (!isAbsolute(path)) throw Error("node");
  const { stdout } = await promisify(execFile)(path, args, {
    cwd,
    timeout: 8000,
    windowsHide: true,
    env: { ...process.env, ...env, NODE_OPTIONS: "" },
  });
  const version = stdout.trim();
  const [major, minor] = version.split(".").map(Number);
  if (
    !/^\d+\.\d+\.\d+$/.test(version) ||
    major < 24 ||
    (major === 24 && minor < 20)
  )
    throw Error("node");
  return { path, version };
}
