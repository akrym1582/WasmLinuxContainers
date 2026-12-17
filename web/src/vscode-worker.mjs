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
      undefined,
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
    await pending;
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
      const result = ["initGit", "gitTree", "gitBlob"].includes(data.op)
        ? await git(guest, data, task.signal)
        : await files(guest, data, bytes, task.signal);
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
