import { createServer } from "node:net";
import { delimiter, isAbsolute, join } from "node:path";
import { existsSync } from "node:fs";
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

export function launchArgs(
  cli: string,
  root: string,
  write: boolean,
  forwards: string[],
  disk?: string,
) {
  if (/[\r\n]|:\//.test(root)) throw Error("path");
  return [
    cli,
    "--distro",
    "debian",
    "--mem",
    "2048",
    "--cpus",
    "1",
    "--mount",
    root + ":/work" + (write ? "" : ":ro"),
    ...(disk ? ["--data", disk] : []),
    ...ports(forwards).flatMap((p) => ["--forward", p]),
  ];
}

export async function runtime(setting: string, cwd: string) {
  const exe = process.platform === "win32" ? "node.exe" : "node";
  const path =
    setting ||
    (process.env.PATH ?? "")
      .split(delimiter)
      .filter(isAbsolute)
      .map((dir) => join(dir, exe))
      .find(existsSync);
  if (!path || !isAbsolute(path)) throw Error("node");
  const { stdout } = await promisify(execFile)(
    path,
    [
      "-p",
      'typeof WebAssembly.Suspending==="function" && typeof WebAssembly.promising==="function" && process.versions.node',
    ],
    {
      cwd,
      timeout: 8000,
      windowsHide: true,
      env: { ...process.env, NODE_OPTIONS: "" },
    },
  );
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
