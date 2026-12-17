import {
  bootLinux,
  browserPrerequisite,
  initializeWorkspace,
  lockWorkspace,
  openShell,
  shutdownLinux,
} from "./linux.mjs";
import { verifiedImage } from "./vscode-image.mjs";
import { prepareGit } from "./git-runtime.mjs";

const controller = new AbortController();
let dimensions;
let shell;
let input = Promise.resolve();

function fail(error) {
  postMessage({ error: String(error) });
}

self.onmessage = ({ data }) => {
  if (data.kind) return request(data);
  if (data.stop) controller.abort();
  if (data.size) {
    dimensions = data.size;
    shell?.resize(dimensions.columns, dimensions.rows);
  }
  if (data.input && shell) {
    input = input.then(() => shell?.write(data.input)).catch(fail);
  }
  if (data.start && !session) {
    session = data.session;
    void run();
  }
};

async function run() {
  const { signal } = controller;
  let release;
  let vm;
  try {
    const problem = browserPrerequisite();
    if (problem) throw Error(problem);
    release = await lockWorkspace();
    signal.throwIfAborted();
    vm = await bootLinux(
      ({ stage }) => postMessage({ stage }),
      AbortSignal.any([signal, AbortSignal.timeout(120000)]),
      undefined,
      2048,
      verifiedImage,
    );
    signal.throwIfAborted();
    const arch = await initializeWorkspace(vm);
    signal.throwIfAborted();
    postMessage({
      output:
        "Debian " +
        arch +
        " — browser storage, no guest network\r\nPreparing Git…\r\n",
    });
    await prepareGit(vm, signal);
    signal.throwIfAborted();
    shell = await openShell(vm, dimensions.columns, dimensions.rows);
    signal.throwIfAborted();
    guest = vm;
    postMessage({ running: true });
    shell.resize(dimensions.columns, dimensions.rows);
    const decoder = new TextDecoder();
    await shell.output.pipeTo(
      new WritableStream({
        write: (chunk) =>
          postMessage({ output: decoder.decode(chunk, { stream: true }) }),
      }),
      { signal },
    );
    postMessage({ output: decoder.decode() });
  } catch (error) {
    if (!signal.aborted)
      fail(
        error.name === "SecurityError"
          ? "Browser storage denied. OPFS and Web Locks must be available to the VS Code extension host."
          : error,
      );
  } finally {
    postMessage({ stopping: true });
    shell = undefined;
    for (const task of tasks.values()) if (task.long) task.abort();
    await pending;
    await server?.close().catch(() => {});
    for (const ws of sockets.values()) ws.close();
    if (engine.daemon) {
      for (const name of engine.dns?.keys() ?? []) await stopDNS(engine, name);
      await stopDevContainer(vm, engine).catch(fail);
    }
    guest = undefined;
    try {
      if (vm) await shutdownLinux(vm, fail);
    } catch (error) {
      fail(error);
      await vm?.stop().catch(fail);
    } finally {
      release?.();
      postMessage({ closed: true });
    }
  }
}

postMessage({ ready: true });

import { files, git } from "./workspace.mjs";
let guest, session;
let pending = Promise.resolve();
const transfers = new Map();
const tasks = new Map();
function request(data) {
  const { id, kind, chunk } = data;
  if (!guest || session !== data.session || controller.signal.aborted) return;
  if (kind === "cancel") {
    tasks.get(id)?.abort();
    transfers.delete(id);
    return;
  }
  if (kind === "chunk") {
    const parts = transfers.get(id) ?? [];
    if (parts.length < 64 && chunk.length <= 65536) {
      parts.push(chunk);
      transfers.set(id, parts);
    }
    return;
  }
  if (kind !== "request") return;
  const parts = transfers.get(id) ?? [];
  transfers.delete(id);
  const task = new AbortController();
  task.long = ["restore", "http", "compose"].includes(data.op);
  tasks.set(id, task);
  const reply = (value) => postMessage({ session, id, ...value });
  pending = pending.then(async () => {
    try {
      task.signal.throwIfAborted();
      const bytes = new Uint8Array(data.length);
      let offset = 0;
      for (const part of parts) {
        bytes.set(part, offset);
        offset += part.length;
      }
      if (offset !== bytes.length) throw Error("Incomplete upload");
      const result = await dispatch(data, bytes, task.signal);
      if (result.data !== undefined) {
        const raw = Uint8Array.fromBase64(result.data);
        delete result.data;
        result.length = raw.length;
        for (let i = 0; i < raw.length; i += 65536)
          reply({ kind: "chunk", chunk: raw.slice(i, i + 65536) });
      }
      reply({ kind: "result", result });
    } catch (e) {
      reply({ kind: "failure", reason: e.message });
    } finally {
      tasks.delete(id);
    }
  });
}
import { restore, http } from "./development.mjs";
import { viteSocket } from "./vite-socket.mjs";
const projects = new Map(),
  sockets = new Map();
let server;
async function dispatch(data, bytes, signal) {
  const { op, folder, port, preview, socket } = data;
  const key = preview + ":" + socket;
  switch (op) {
    case "discard":
      if (upload?.id === data.upload) upload = undefined;
      return {};
    case "compose":
      if (data.action === "load") return loadArchive(data, bytes, signal);
      if (!engine.daemon) throw Error("Load Compose and image archives first");
      return { content: await composeAction(guest, engine, data, signal) };
    case "restore":
      projects.set(
        folder,
        await restore(guest, folder, signal, (stage) => postMessage({ stage })),
      );
      return {};
    case "dev": {
      const options = projects.get(folder);
      if (!options) throw Error("Restore dependencies in this session first");
      await server?.close();
      server = await guest.spawn(
        "npm",
        [
          "run",
          "dev",
          "--",
          "--host",
          "127.0.0.1",
          "--port",
          String(port),
          "--strictPort",
        ],
        {
          ...options,
          env: {
            ...options.env,
            WLC_COMPOSE_HOSTS: JSON.stringify(
              engine.hosts?.get(await projectName(folder)) ?? {},
            ),
          },
        },
      );
      const decoder = new TextDecoder();
      void server.output
        .pipeTo(
          new WritableStream({
            write: (b) =>
              postMessage({ output: decoder.decode(b, { stream: true }) }),
          }),
        )
        .catch(() => {});
      return {};
    }
    case "http":
      return http(guest, data, bytes, signal);
    case "open": {
      const ws = await viteSocket(
        guest,
        port,
        data.path,
        (event, text) => {
          if (event === "close") sockets.delete(key);
          postMessage({
            session,
            kind: "preview",
            preview,
            id: socket,
            event,
            text,
          });
        },
        controller.signal,
      );
      sockets.set(key, ws);
      return {};
    }
    case "send":
      await sockets.get(key)?.send(data.text);
      return {};
    case "close":
      sockets.get(key)?.close();
      return {};
    case "initGit":
    case "gitTree":
    case "gitBlob":
      return git(guest, data, signal);
    default:
      return files(guest, data, bytes, signal);
  }
}

import { stopDevContainer } from "./devcontainer-runtime.mjs";
import { composeAction, install, stopDNS, projectName } from "./compose.mjs";
const engine = {};
let upload;
async function loadArchive(data, bytes, signal) {
  if (data.offset === 0) {
    if (upload) throw Error("Another transfer is active");
    upload = { id: data.upload, size: 0, parts: [] };
  }
  if (
    !upload ||
    data.upload !== upload.id ||
    upload.size !== data.offset ||
    upload.size + bytes.length > 268435456
  )
    throw Error("Invalid archive transfer");
  upload.parts.push(bytes);
  upload.size += bytes.length;
  if (!data.last) return {};
  const archive = new Uint8Array(upload.size);
  let offset = 0;
  for (const part of upload.parts) {
    archive.set(part, offset);
    offset += part.length;
  }
  upload = undefined;
  const content = await install(
    guest,
    engine,
    data.kindOfFile,
    archive,
    data.expected,
    signal,
    (stage) => postMessage({ stage }),
  );
  return { content };
}
