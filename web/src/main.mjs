import {
  listProjectFiles,
  readProjectFile,
  saveProjectFile,
} from "./project-editor.mjs";
import { forwardGuestPort } from "./inbound.mjs";
import { Terminal } from "@xterm/xterm";
import { FitAddon } from "@xterm/addon-fit";
import "@xterm/xterm/css/xterm.css";
import "./style.css";
import {
  asset,
  bootLinux,
  browserPrerequisite,
  initializeWorkspace,
  lockWorkspace,
  openShell,
  readSource,
  saveSource,
  startSampleServer,
} from "./linux.mjs";
import { prepareGit } from "./git-runtime.mjs";
import { makePassivePreview, readGuestPreview } from "./preview.mjs";
import {
  buildReact,
  makeReactPreview,
  reactReady,
  setupReact,
} from "./react.mjs";

import {
  DEVCONTAINER_MEMORY,
  buildDevContainer,
  devcontainerFilesReady,
  openContainerShell,
  openProjectContainer,
  openDevContainer,
  stopDevContainer,
} from "./devcontainer-runtime.mjs";

const get = (id) => document.getElementById(id);
const {
  start,
  stop,
  status,
  terminal,
  shell,
  source,
  save,
  reload,
  preview,
  serve,
  refresh,
} = Object.fromEntries(
  [
    "start",
    "stop",
    "status",
    "terminal",
    "shell",
    "source",
    "save",
    "reload",
    "preview",
    "serve",
    "refresh",
  ].map((id) => [id, get(id)]),
);
const previewStatus = get("preview-status");
const filePicker = get("file-picker");
const setupButton = get("setup-react");
const buildButton = get("build-react");
const unsupported = browserPrerequisite();
const networkEnable = get("network-enable");
const networkOptions = get("network-options");
const networkPill = get("network-pill");
const devcontainerEnable = get("devcontainer-enable");
const devcontainerOptions = get("devcontainer-options");
const launchContainer = get("launch-devcontainer");
const startContainer = get("start-devcontainer");
const cancelContainer = get("cancel-devcontainer");
const buildContainer = get("build-devcontainer");
const containerShell = get("container-shell");
let relayConfig = null;
let detectingRelay = true;
let devcontainerAssets = false;

async function detectRelay() {
  // This prerelease provider deliberately cannot be offered from a remote host.
  if (location.hostname !== "127.0.0.1" || location.protocol !== "http:")
    return;
  try {
    const response = await fetch("/__wlc/egress", {
      cache: "no-store",
      redirect: "error",
      signal: AbortSignal.timeout(3000),
    });
    if (
      !response.ok ||
      !response.headers.get("content-type")?.startsWith("application/json")
    )
      return;
    const config = await response.json();
    if (
      !/^[\/]__wlc\/wisp\/[0-9a-f]{48}\/$/u.test(config.path) ||
      !["restricted", "public"].includes(config.mode) ||
      !Array.isArray(config.entries) ||
      !config.entries.every((x) => typeof x === "string")
    )
      return;
    const url = new URL(config.path, location.href);
    url.protocol = "ws:";
    relayConfig = { ...config, url: url.href };
    networkEnable.checked = config.mode === "restricted";
    const publicScope =
      config.mode === "public"
        ? "All public domains on TCP 80/443; use only with trusted workspace code."
        : `Public allowlist: ${config.entries.join(", ")} (TCP 80/443).`;
    get("network-scope").textContent =
      config.lan === true
        ? `${publicScope} This also allows TCP connections to private LAN IPv4 addresses (10/8, 172.16/12, 192.168/16). Only run code you trust.`
        : `${publicScope} Private LAN access is off.`;
    networkOptions.hidden = false;
    const metadata = await fetch(asset("devcontainer/runtime.json"), {
      method: "HEAD",
      cache: "no-store",
      redirect: "error",
      signal: AbortSignal.timeout(3000),
    });
    devcontainerAssets =
      metadata.ok &&
      !!metadata.headers.get("content-type")?.startsWith("application/json");
  } catch {
    /* Missing relay or Docker assets do not prevent plain Debian startup. */
  }
}
const term = new Terminal({
  disableStdin: true,
  cursorBlink: true,
  fontSize: 13,
  scrollback: 2000,
  theme: { background: "#111429", foreground: "#eeeaff", cursor: "#c6b2ff" },
});
const fit = new FitAddon();
term.loadAddon(fit);
term.open(terminal);
term.writeln("Start Debian to open a shell.");

const state = {
  phase: "idle",
  file: "index.html",
  session: null,
  fileBusy: false,
  dirty: false,
};
const failureMessage = (error) =>
  error instanceof Error ? error.message : String(error);
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function setStatus(text, error = false) {
  status.textContent = text;
  status.classList.toggle("error", error);
}

const projectPanel = document.createElement("section");
projectPanel.hidden = true;
projectPanel.innerHTML = `<label>Project directory in Debian <input aria-label="Project directory in Debian" placeholder="my-project" maxlength="128"></label>
 <button type="button">Start Project Dev Container</button>
 <span aria-live="polite"></span>`;
document.querySelector("#terminal").before(projectPanel);
const projectInput = projectPanel.querySelector("input");
const projectButton = projectPanel.querySelector("button");
const projectStatus = projectPanel.querySelector("span");
const refreshProject = document.createElement("button");
refreshProject.type = "button";
refreshProject.textContent = "Refresh project files";
refreshProject.hidden = true;
projectPanel.append(refreshProject);

function dropProjectOptions() {
  for (const option of Array.from(filePicker.options))
    if (option.value.startsWith("project:")) option.remove();
}

async function loadProjectOptions(s) {
  const paths = await listProjectFiles(s.vm, s.dev.project);
  if (!active(s)) return;
  dropProjectOptions();
  for (const file of paths) {
    const option = document.createElement("option");
    option.value = "project:" + file;
    option.textContent = s.dev.project.directory + "/" + file;
    filePicker.append(option);
  }
  filePicker.value = state.file;
  projectStatus.textContent = paths.length
    ? paths.length + " project text files available in Workspace file."
    : "No supported project text files found. Use the terminal for other files.";
}

refreshProject.addEventListener("click", async () => {
  const s = state.session;
  if (!s?.dev?.project || !active(s) || state.fileBusy || state.dirty) return;
  state.fileBusy = true;
  renderControls();
  try {
    await loadProjectOptions(s);
    if (active(s) && state.file.startsWith("project:") && !filePicker.value) {
      showFile("index.html", await readSource(s.vm, "index.html"));
      s.projectRevision = null;
    }
  } catch (error) {
    if (active(s)) projectStatus.textContent = failureMessage(error);
  } finally {
    if (active(s)) {
      state.fileBusy = false;
      renderControls();
    }
  }
});

function renderControls() {
  const running = state.phase === "running";
  networkEnable.disabled = state.phase !== "idle";
  devcontainerOptions.hidden = !devcontainerAssets;
  devcontainerEnable.disabled =
    state.phase !== "idle" || !networkEnable.checked || !devcontainerAssets;
  const s = state.session;
  start.disabled = !!unsupported || detectingRelay || state.phase !== "idle";
  launchContainer.hidden = !devcontainerAssets;
  launchContainer.disabled = start.disabled || !networkEnable.checked;
  stop.disabled =
    state.fileBusy || (state.phase !== "starting" && state.phase !== "running");
  source.readOnly = !running || state.fileBusy;
  source.disabled = !running && !source.value;
  reload.disabled = !running || state.fileBusy;
  save.disabled = !running || state.fileBusy || !state.dirty;
  shell.disabled = !running || !!s?.opening;
  serve.disabled =
    !running ||
    state.fileBusy ||
    !!s?.server ||
    !!s?.serving ||
    !!s?.devRunning;
  refresh.disabled = !running || state.fileBusy || !!s?.previewAbort;
  filePicker.disabled = !running || state.fileBusy;
  for (const option of filePicker.options)
    option.disabled = option.value.startsWith("project:")
      ? !s?.dev?.project
      : option.value.startsWith("devcontainer/")
        ? !s?.devFiles
        : option.value !== "index.html" && !s?.react;
  setupButton.disabled =
    !running ||
    !!s?.previewAbort ||
    state.fileBusy ||
    !!s?.react ||
    state.dirty;
  buildButton.disabled =
    !running || !!s?.previewAbort || state.fileBusy || !s?.react || state.dirty;
  const containerBusy =
    !running || state.fileBusy || state.dirty || !!s?.previewAbort;
  projectPanel.hidden = !running || !s?.devAllowed;
  refreshProject.hidden = !s?.dev?.project;
  refreshProject.disabled = !running || state.fileBusy || state.dirty;
  projectButton.disabled =
    containerBusy || !!s?.devRunning || !!s?.server || !!s?.serving;
  startContainer.disabled =
    containerBusy ||
    !s?.devAllowed ||
    !!s?.devRunning ||
    !!s?.server ||
    !!s?.serving;
  buildContainer.disabled = containerBusy || !s?.devRunning || !!s.dev?.project;
  cancelContainer.disabled = !s?.devSetup || s.devSetup.signal.aborted;
  containerShell.disabled =
    !running || !s?.devRunning || !!s?.opening || state.fileBusy;
  term.options.disableStdin = !running || !s?.pty;
  forwardPanel.hidden = !inboundEnabled || !running;
}

const forwardPanel = document.createElement("section");
forwardPanel.hidden = true;
forwardPanel.innerHTML = `<label>Guest port <input aria-label="Guest port" type="number" min="1" max="65535" value="5173"></label>
  <button type="button">Forward guest port</button>
  <span role="status"></span><ul aria-label="Forwarded guest ports"></ul>`;
document.querySelector("#terminal").before(forwardPanel);
const [forwardPort, forwardButton, forwardStatus, forwardList] = [
  "input",
  "button",
  "span",
  "ul",
].map((selector) => forwardPanel.querySelector(selector));
let inboundEnabled = false;
void fetch(new URL("/__wlc/inbound-enabled", location.href), {
  cache: "no-store",
})
  .then((response) => {
    inboundEnabled = response.status === 204;
    renderControls();
  })
  .catch(() => {});

function closeForwardedPorts(s) {
  for (const entry of s?.forwards?.values() ?? []) {
    entry.row.remove();
    entry.close();
  }
  s?.forwards?.clear();
}

forwardButton.addEventListener("click", () => {
  const s = state.session;
  if (!s || !active(s)) return;
  const port = forwardPort.valueAsNumber;
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    forwardStatus.textContent = "Enter a guest port from 1 to 65535.";
    return;
  }
  const forwards = (s.forwards ??= new Map());
  if (forwards.has(port)) {
    forwardStatus.textContent = `Guest port ${port} is already forwarded.`;
    return;
  }
  if (forwards.size >= 4) {
    forwardStatus.textContent = "Stop a forward before opening a fifth.";
    return;
  }
  const row = document.createElement("li");
  row.dataset.guestPort = String(port);
  row.append(`Guest port ${port}: `);
  const link = document.createElement("a");
  link.hidden = true;
  link.target = "_blank";
  link.rel = "noopener noreferrer";
  link.textContent = "Open forwarded app";
  const stop = document.createElement("button");
  stop.type = "button";
  stop.textContent = "Stop forwarding";
  stop.setAttribute("aria-label", `Stop forwarding guest port ${port}`);
  row.append(link, stop);
  forwardList.append(row);
  forwardStatus.textContent = `Opening guest port ${port}…`;
  const entry = { row, close: null };
  forwards.set(port, entry);
  const remove = () => {
    if (forwards.get(port) !== entry) return;
    forwards.delete(port);
    row.remove();
    forwardStatus.textContent = `Forward for guest port ${port} closed.`;
  };
  entry.close = forwardGuestPort(s.vm, port, (url) => {
    if (!url) return remove();
    if (forwards.get(port) !== entry) return;
    link.href = url;
    link.hidden = false;
    forwardStatus.textContent = `Guest port ${port} is available on this PC.`;
  });
  stop.addEventListener("click", () => {
    remove();
    entry.close();
  });
});
addEventListener("pagehide", () => closeForwardedPorts(state.session));

function active(s) {
  return state.session === s && state.phase === "running";
}

function cleanPreview(s) {
  s.previewAbort?.abort();
  preview.removeAttribute("srcdoc");
  preview.setAttribute("sandbox", "");
  previewStatus.textContent =
    "Preview renders basic HTML only. Scripts and linked resources aren't run.";
}

function finish(s, result) {
  if (state.session !== s) return;
  s.devSetup?.abort();
  dropProjectOptions();
  closeForwardedPorts(s);
  s.release?.();
  cleanPreview(s);
  state.session = null;
  networkPill.textContent = "Guest network off";
  state.phase = "idle";
  state.fileBusy = false;
  if (s.failure) {
    setStatus(s.failure, true);
  } else if (s.cancelled) {
    setStatus("Start cancelled.");
  } else if (!result || (result.kind === "halt" && result.code === 0)) {
    setStatus(
      state.dirty
        ? "Debian stopped. This editor still has unsaved changes; copy them before restarting."
        : "Debian stopped. Saved files stay in this browser.",
    );
  } else {
    setStatus(`Debian stopped: ${result.reason ?? result.kind}.`, true);
  }
  term.writeln("\r\n[Debian stopped]");
  renderControls();
}

function drain(pty, write) {
  void pty.output.pipeTo(new WritableStream({ write })).catch(() => {
    // Closing the VM or switching the shell can end the transport mid-read.
  });
}

async function replaceShell(s, target = "debian") {
  if (s.opening) return;
  s.opening = true;
  renderControls();
  const previous = s.pty;
  s.pty = null;
  try {
    if (previous) await previous.close();
    fit.fit();
    const pty = await (target === "container" ? openContainerShell : openShell)(
      s.vm,
      term.cols,
      term.rows,
      s.dev,
    );
    if (target === "container") term.writeln("\r\n[Dev Container shell]");
    if (
      state.session !== s ||
      s.controller.signal.aborted ||
      state.phase === "stopping"
    ) {
      await pty.close();
      return;
    }
    s.pty = pty;
    drain(pty, (chunk) => {
      if (state.session === s && s.pty === pty)
        return new Promise((done) => term.write(chunk, done));
    });
    void pty.ended
      .catch(() => {})
      .finally(() => {
        if (state.session !== s || s.pty !== pty) return;
        s.pty = null;
        term.writeln("\r\n[Shell exited. Choose New shell to reopen it.]");
        renderControls();
      });
  } finally {
    s.opening = false;
    renderControls();
  }
}

async function startSession(openContainer = false) {
  if (state.phase !== "idle" || unsupported || detectingRelay) return;
  if (
    state.dirty &&
    !confirm(
      "Discard the unsaved editor changes and reopen the saved disk file?",
    )
  )
    return;
  const selectedRelay = networkEnable.checked ? relayConfig : null;
  if (openContainer && (!selectedRelay || !devcontainerAssets)) return;
  if (
    selectedRelay?.mode === "public" &&
    !confirm(
      "Allow this Debian session to contact any public web domain? Only run code you trust.",
    )
  )
    return;
  const devAllowed =
    !!selectedRelay &&
    devcontainerAssets &&
    (openContainer || devcontainerEnable.checked);
  devcontainerEnable.checked = false;
  const s = {
    controller: new AbortController(),
    input: Promise.resolve(),
    relay: selectedRelay,
    devAllowed,
  };
  state.session = s;
  state.phase = "starting";
  setStatus("Opening a private disk and booting Debian…");
  renderControls();
  try {
    s.release = await lockWorkspace();
    s.controller.signal.throwIfAborted();
    const signal = AbortSignal.any([
      s.controller.signal,
      AbortSignal.timeout(90_000),
    ]);
    s.vm = await bootLinux(
      ({ stage }) => {
        if (state.session === s && state.phase === "starting")
          setStatus(`Booting Debian… ${stage}`);
      },
      signal,
      s.relay,
      s.devAllowed ? DEVCONTAINER_MEMORY : undefined,
    );
    void s.vm.exited.then(
      (result) => finish(s, result),
      (error) => {
        s.failure = failureMessage(error);
        finish(s);
      },
    );
    s.controller.signal.throwIfAborted();
    const arch = await initializeWorkspace(s.vm);
    setStatus("Preparing the Debian workspace…");
    await prepareGit(s.vm, signal);
    s.controller.signal.throwIfAborted();
    s.react = await reactReady(s.vm);
    s.devFiles = await devcontainerFilesReady(s.vm);
    const saved = await readSource(s.vm);
    s.controller.signal.throwIfAborted();
    if (state.session !== s) return;
    showFile("index.html", saved);
    state.dirty = false;
    term.clear();
    await replaceShell(s);
    s.controller.signal.throwIfAborted();
    if (state.session !== s) return;
    state.phase = "running";
    setStatus(`Debian is running (${arch}).`);
    if (s.relay)
      networkPill.textContent =
        s.relay.mode === "public"
          ? s.relay.lan === true
            ? "Relay: public domains + LAN"
            : "Relay: public domains"
          : s.relay.lan === true
            ? "Relay: allowlist + LAN"
            : "Relay: allowlist";
    renderControls();
    if (openContainer) await containerAction("setup");
  } catch (error) {
    if (state.session !== s) return;
    if (!s.cancelled) s.failure = failureMessage(error);
    if (s.vm) {
      await s.vm.stop().catch(() => {});
    }
    finish(s);
  }
}

async function stopSession() {
  const s = state.session;
  if (!s || state.phase === "stopping") return;
  if (state.phase === "starting") {
    s.cancelled = true;
    state.phase = "stopping";
    setStatus("Cancelling Debian startup…");
    renderControls();
    s.controller.abort();
    return;
  }
  state.phase = "stopping";
  closeForwardedPorts(s);
  setStatus("Flushing the guest disk and stopping Debian…");
  renderControls();
  cleanPreview(s);
  try {
    if (s.dev) await stopDevContainer(s.vm, s.dev);
    if (!(await s.vm.sync({ timeout: 4_000 })))
      s.failure = "The guest disk flush did not complete before shutdown.";
    s.vm.write("sudo poweroff\n");
    const halted = await Promise.race([
      s.vm.exited,
      sleep(8_000).then(() => null),
    ]);
    if (!halted && state.session === s) {
      s.failure ??=
        "Debian did not power off in time; it was stopped. Check your saved files on next start.";
      await s.vm.stop();
    }
  } catch (error) {
    s.failure = failureMessage(error);
    await s.vm.stop().catch(() => {});
    finish(s);
  }
}

function showFile(file, value) {
  state.file = file;
  filePicker.value = file;
  source.setAttribute(
    "aria-label",
    `${file.startsWith("project:") ? file.slice(8) : file} source`,
  );
  source.value = value;
}

async function fileAction(kind, next = state.file) {
  const s = state.session;
  if (!s || !active(s) || state.fileBusy) return;
  if (
    kind !== "save" &&
    state.dirty &&
    !confirm("Discard the unsaved editor changes and read the disk file?")
  ) {
    filePicker.value = state.file;
    return;
  }
  state.fileBusy = true;
  renderControls();
  try {
    if (kind === "save") {
      if (state.file.startsWith("project:")) {
        if (!s.projectRevision)
          throw new Error("Reload the project file before saving.");
        s.projectRevision = await saveProjectFile(
          s.vm,
          s.dev.project,
          state.file.slice(8),
          source.value,
          s.projectRevision,
        );
      } else await saveSource(s.vm, source.value, state.file);
    } else {
      if (next.startsWith("project:")) {
        const opened = await readProjectFile(
          s.vm,
          s.dev.project,
          next.slice(8),
        );
        if (!active(s)) return;
        s.projectRevision = opened;
        showFile(next, opened.value);
      } else {
        const saved = await readSource(s.vm, next);
        if (!active(s)) return;
        s.projectRevision = null;
        showFile(next, saved);
      }
    }
    if (!active(s)) return;
    state.dirty = false;
    setStatus(
      kind === "save"
        ? `Saved ${state.file} to Debian's disk.`
        : `Reloaded ${state.file} from Debian's disk.`,
    );
  } catch (error) {
    if (active(s)) {
      filePicker.value = state.file;
      setStatus(failureMessage(error), true);
    }
  } finally {
    if (active(s)) {
      state.fileBusy = false;
      renderControls();
    }
  }
}

async function refreshPreview(s, retry = false) {
  if (!active(s) || s.previewAbort || state.fileBusy) return;
  const controller = new AbortController();
  s.previewAbort = controller;
  const signal = AbortSignal.any([
    controller.signal,
    AbortSignal.timeout(8_000),
  ]);
  previewStatus.textContent = "Reading guest port 5173…";
  renderControls();
  try {
    let html;
    for (let attempt = 0; ; attempt++) {
      try {
        html = await readGuestPreview(s.vm, signal);
        break;
      } catch (error) {
        if (
          !retry ||
          attempt >= 12 ||
          signal.aborted ||
          (error?.code !== "ECONNREFUSED" &&
            error?.guestCode !== "ECONNREFUSED")
        )
          throw error;
        await sleep(250);
      }
    }
    if (!active(s) || signal.aborted) return;
    preview.setAttribute("sandbox", "");
    preview.srcdoc = makePassivePreview(html);
    previewStatus.textContent =
      "Guest HTML loaded (scripts and linked resources disabled).";
  } catch (error) {
    if (!active(s)) return;
    preview.removeAttribute("srcdoc");
    previewStatus.textContent = `Preview unavailable: ${failureMessage(error)} Start a guest HTTP server on port 5173.`;
  } finally {
    if (active(s)) {
      s.previewAbort = null;
      renderControls();
    }
  }
}

async function sample() {
  const s = state.session;
  if (!s || !active(s) || s.server || s.serving) return;
  s.serving = true;
  renderControls();
  try {
    const pty = await startSampleServer(s.vm);
    if (!active(s)) {
      await pty.close();
      return;
    }
    s.server = pty;
    drain(pty, () => {});
    void pty.ended
      .catch(() => {})
      .finally(() => {
        if (!active(s) || s.server !== pty) return;
        s.server = null;
        renderControls();
      });
    await refreshPreview(s, true);
  } catch (error) {
    if (active(s))
      previewStatus.textContent = `Sample server failed: ${failureMessage(error)}`;
  } finally {
    if (active(s)) {
      s.serving = false;
      renderControls();
    }
  }
}

async function reactAction(kind) {
  const s = state.session;
  if (!s || !active(s) || state.fileBusy || state.dirty || s.previewAbort)
    return;
  state.fileBusy = true;
  renderControls();
  const message = (text) => {
    if (active(s)) previewStatus.textContent = text;
  };
  try {
    if (kind === "setup") {
      await setupReact(s.vm, message);
      if (!active(s)) return;
      s.react = true;
      const saved = await readSource(s.vm, "react/src/App.jsx");
      if (!active(s)) return;
      showFile("react/src/App.jsx", saved);
      setStatus("React/Vite is ready in ~/workspace/react.");
    }
    message("Building React with Vite inside Debian…");
    const bundle = await buildReact(s.vm);
    if (!active(s)) return;
    preview.removeAttribute("srcdoc");
    preview.setAttribute("sandbox", "allow-scripts");
    preview.srcdoc = makeReactPreview(bundle);
    message(
      "React build loaded. Save changes and build again to update the preview.",
    );
  } catch (error) {
    message(
      `React ${kind === "setup" ? "setup/build" : "build"} failed: ${failureMessage(error)}`,
    );
  } finally {
    if (active(s)) {
      state.fileBusy = false;
      renderControls();
    }
  }
}

async function containerAction(kind) {
  const s = state.session;
  if (!s || !active(s) || state.fileBusy || state.dirty || s.previewAbort)
    return;
  if (
    kind === "setup" &&
    (!s.devAllowed || s.devRunning || s.server || s.serving)
  )
    return;
  if (kind === "build" && !s.devRunning) return;
  state.fileBusy = true;
  const controller = new AbortController();
  if (kind === "setup") {
    s.dev = {};
    s.devSetup = controller;
  }
  renderControls();
  const message = (text) => {
    if (active(s)) previewStatus.textContent = text;
  };
  try {
    if (kind === "setup") {
      await openDevContainer(s.vm, s.dev, message, controller.signal);
      controller.signal.throwIfAborted();
      if (!active(s)) return;
      s.devRunning = true;
      s.devFiles = true;
      const file = "devcontainer/src/App.jsx";
      const saved = await readSource(s.vm, file);
      if (!active(s)) return;
      showFile(file, saved);
      setStatus(
        "React Dev Container is running (Linux ARM64, guest port 5173).",
      );
    }
    message("Building React with Vite inside the Dev Container…");
    const bundle = await buildDevContainer(s.vm, controller.signal);
    if (!active(s)) return;
    preview.removeAttribute("srcdoc");
    preview.setAttribute("sandbox", "allow-scripts");
    preview.srcdoc = makeReactPreview(bundle);
    message(
      "Container build loaded. Save changes and build again to update the preview.",
    );
  } catch (error) {
    if (kind === "setup" && active(s)) {
      await stopDevContainer(s.vm, s.dev);
      s.devRunning = false;
      s.devFiles = await devcontainerFilesReady(s.vm).catch(() => false);
    }
    message(
      controller.signal.aborted
        ? "Dev Container setup cancelled."
        : `Dev Container ${kind} failed: ${failureMessage(error)}`,
    );
  } finally {
    if (active(s)) {
      s.devSetup = null;
      state.fileBusy = false;
      renderControls();
    }
  }
}

projectButton.addEventListener("click", async () => {
  const s = state.session;
  if (!s || !active(s) || projectButton.disabled) return;
  const directory = projectInput.value.trim();
  if (!directory) {
    projectStatus.textContent = "Enter a project folder under ~/workspace.";
    return;
  }
  if (
    !confirm(
      "Only start a project and image you trust. The container can modify this Debian checkout and use the guest network. Continue?",
    )
  )
    return;
  const controller = new AbortController();
  s.devSetup = controller;
  s.dev = {};
  state.fileBusy = true;
  renderControls();
  try {
    const config = await openProjectContainer(
      s.vm,
      s.dev,
      directory,
      (message) => {
        if (active(s)) projectStatus.textContent = message;
      },
      controller.signal,
    );
    if (!active(s)) return;
    s.devRunning = true;
    if (inboundEnabled && config.forwardPorts.length) {
      forwardPort.value = String(config.forwardPorts[0]);
    }
    setStatus(
      "Project Dev Container is running. Use the terminal to start your app." +
        (config.forwardPorts.length
          ? ` Project guest port: ${config.forwardPorts[0]} (use Forward guest port to open it).`
          : ""),
    );
    await replaceShell(s, "container");
    try {
      await loadProjectOptions(s);
    } catch (error) {
      if (active(s)) projectStatus.textContent = failureMessage(error);
    }
  } catch (error) {
    await stopDevContainer(s.vm, s.dev);
    s.devRunning = false;
    if (active(s)) {
      projectStatus.textContent = `Project Dev Container failed: ${failureMessage(error)}`;
      if (!s.pty) await replaceShell(s).catch(() => {});
    }
  } finally {
    if (active(s)) {
      s.devSetup = null;
      state.fileBusy = false;
      renderControls();
    }
  }
});

networkEnable.addEventListener("change", () => {
  if (!networkEnable.checked) devcontainerEnable.checked = false;
  renderControls();
});
startContainer.addEventListener("click", () => void containerAction("setup"));
cancelContainer.addEventListener("click", () => {
  state.session?.devSetup?.abort();
  renderControls();
});
buildContainer.addEventListener("click", () => void containerAction("build"));
containerShell.addEventListener("click", () => {
  const s = state.session;
  if (
    s &&
    active(s) &&
    s.devRunning &&
    (!s.pty ||
      confirm(
        "Replace the current terminal with a shell in the Dev Container?",
      ))
  ) {
    void replaceShell(s, "container")
      .then(() => term.focus())
      .catch((error) => {
        if (active(s)) setStatus(failureMessage(error), true);
      });
  }
});

start.addEventListener("click", () => void startSession());
launchContainer.addEventListener("click", () => void startSession(true));
stop.addEventListener("click", () => void stopSession());
save.addEventListener("click", () => void fileAction("save"));
reload.addEventListener("click", () => void fileAction("reload"));
filePicker.addEventListener(
  "change",
  () => void fileAction("reload", filePicker.value),
);
setupButton.addEventListener("click", () => void reactAction("setup"));
buildButton.addEventListener("click", () => void reactAction("build"));
source.addEventListener("input", () => {
  state.dirty = true;
  renderControls();
});
addEventListener("beforeunload", (event) => {
  if (state.dirty) event.preventDefault();
});
shell.addEventListener("click", () => {
  const s = state.session;
  if (
    s &&
    active(s) &&
    (!s.pty || confirm("Close the current shell and open a new one?"))
  ) {
    void replaceShell(s)
      .then(() => term.focus())
      .catch((error) => {
        if (active(s)) setStatus(failureMessage(error), true);
      });
  }
});
serve.addEventListener("click", () => void sample());
refresh.addEventListener("click", () => {
  if (state.session) void refreshPreview(state.session);
});
term.onData((input) => {
  const s = state.session;
  const pty = s?.pty;
  if (!s || !pty || !active(s)) return;
  s.input = s.input
    .then(() => {
      if (active(s) && s.pty === pty) return pty.write(input);
    })
    .catch((error) => {
      if (active(s) && s.pty === pty) setStatus(failureMessage(error), true);
    });
});
term.onResize(({ cols, rows }) => state.session?.pty?.resize(cols, rows));
new ResizeObserver(() => fit.fit()).observe(terminal);

preview.srcdoc = makePassivePreview(
  "<p>Start Debian and its sample server to preview your page here.</p>",
);
if (unsupported) setStatus(unsupported, true);
renderControls();

void detectRelay().finally(() => {
  detectingRelay = false;
  renderControls();
});
