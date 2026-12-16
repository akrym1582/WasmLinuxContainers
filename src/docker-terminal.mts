import { access, readFile } from "node:fs/promises";
import { createServer, type Socket } from "node:net";
import { Duplex } from "node:stream";
import type { ReadableStream as NodeReadableStream } from "node:stream/web";
import { once } from "node:events";
import {
  bundledBoot,
  bundledKernelUrl,
  createImageFromKwsparse,
  createKernel,
  fetchDistro,
  loadKernelModule,
  nodeFs,
  type KernelHandle,
} from "unkernel/node";

import { installBundledGit, loadBundledGit } from "./bundled-git.mjs";

async function relay(vm: KernelHandle, socket: Socket, port: number) {
  socket.on("error", () => {});
  try {
    const guest = await vm.connect(port);
    if (socket.destroyed) {
      await guest.close();
      return;
    }
    const stream = Duplex.fromWeb({
      // The SDK declares the DOM stream type; Node supplies the runtime stream.
      readable: guest.readable as unknown as NodeReadableStream<Uint8Array>,
      writable: guest.writable,
    });
    stream.on("error", () => socket.destroy());
    socket.once("close", () => stream.destroy());
    stream.once("close", () => socket.destroy());
    socket.pipe(stream).pipe(socket);
  } catch {
    socket.destroy();
  }
}

async function main() {
  const [, , root, disk, cpu, mem, ...forwards] = process.argv;
  const cpus = Number(cpu);
  const memoryMiB = Number(mem);
  const template = new URL("../guest/setup-docker.sh", import.meta.url);
  const setup = await readFile(template, "utf8");
  console.log("Debian: preparing the persistent Docker workspace...");
  const git = await loadBundledGit(
    new URL("./browser-web/git-runtime/", import.meta.url),
  );
  const distro = await fetchDistro("debian");
  const kernel = await loadKernelModule(bundledKernelUrl, { smp: cpus > 1 });
  try {
    await access(disk);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
    const bytes = bundledBoot(kernel).datadisk;
    if (!bytes)
      throw Error("unkernel has no data-disk template", { cause: error });
    await createImageFromKwsparse(disk, bytes);
  }
  const size = () => ({
    cols: process.stdout.columns || 80,
    rows: process.stdout.rows || 24,
  });
  const vm = await createKernel({
    kernel,
    worker: cpus > 1,
    cpus,
    memoryMiB,
    distro,
    disks: [{ kind: "file", path: disk }],
    mounts: { "/work": { fs: nodeFs(root), readOnly: true } },
    // Never expose the host's loopback services or the Docker API.
    net: { kind: "net", backend: { kind: "direct" }, hostLoopback: false },
    vsock: true,
    consoleSize: size(),
    log: (line) => console.error(line),
    onOutput: (bytes) => process.stdout.write(bytes),
  });
  const servers: ReturnType<typeof createServer>[] = [];
  const sockets = new Set<Socket>();
  const resize = () => {
    const { cols, rows } = size();
    vm.resize(cols, rows);
  };
  const input = (bytes: Buffer) => vm.write(bytes);
  try {
    for (const pair of forwards) {
      const [host, guest] = pair.split(":").map(Number);
      const server = createServer({ allowHalfOpen: true }, (socket) => {
        sockets.add(socket);
        socket.once("close", () => sockets.delete(socket));
        void relay(vm, socket, guest);
      });
      servers.push(server);
      const listening = once(server, "listening");
      server.listen(host, "127.0.0.1");
      await listening;
      server.on("error", (error) => console.error(error.message));
    }
    // The SDK waits for guest readiness and /work; no fixed console delay.
    try {
      const proc = await vm.spawn("/bin/sh", ["-c", setup], {
        user: "user",
        ...size(),
        timeout: 60_000,
      });
      for await (const data of proc.output) process.stdout.write(data);
      const result = await proc.ended;
      if (result.type !== "exit" || result.code !== 0)
        console.error("Docker is not ready. See the setup output above.");
    } catch (error) {
      console.error("Docker is not ready:", error);
    }
    if (git) {
      try {
        const version = await installBundledGit(vm, git);
        console.log("Git ready: " + version);
      } catch (error) {
        console.error("Bundled Git is not ready:", error);
      }
    }
    // Preserve the normal guest console for diagnosis even if setup failed.
    console.log(
      "\r\nDebian console ready. Press Enter for a prompt; use sudo poweroff to exit.",
    );
    process.stdin.setRawMode?.(true);
    process.stdin.on("data", input);
    process.stdout.on("resize", resize);
    const result = await vm.exited;
    return result.kind === "halt" && result.code === 0 ? 0 : result.code || 1;
  } finally {
    process.stdin.off("data", input);
    process.stdin.pause();
    process.stdin.setRawMode?.(false);
    process.stdout.off("resize", resize);
    for (const socket of sockets) socket.destroy();
    for (const server of servers) server.close();
    await vm.stop();
  }
}

try {
  process.exitCode = await main();
} catch (error) {
  console.error("Docker guest failed to start:", error);
  process.exitCode = 1;
}
