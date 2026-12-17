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
  if (data.stop) controller.abort();
  if (data.size) {
    dimensions = data.size;
    shell?.resize(dimensions.columns, dimensions.rows);
  }
  if (data.input && shell) {
    input = input.then(() => shell?.write(data.input)).catch(fail);
  }
  if (data.start) void run();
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
