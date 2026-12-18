import { debianStatus, type Phase } from "./debian-status";
import * as v from "vscode";

let active: DebianTerminal | undefined;

export class DebianTerminal implements v.Pseudoterminal {
  debugging = false;
  readonly toolEvents = new v.EventEmitter<{
    processId: string;
    packet?: unknown;
    reason?: string;
  }>();
  readonly previewEvents = new v.EventEmitter<{ preview: string }>();
  private session = crypto.randomUUID();
  private sequence = 0;
  private listeners = new Map<number, (msg: Reply) => void>();
  private started = false;
  private running = false;
  private queue = new Set<() => void>();
  request(
    payload: Record<string, unknown>,
    bytes = new Uint8Array(0) as Uint8Array,
    signal?: AbortSignal,
  ): Promise<Result> {
    if (this.stopping || bytes.length > 4194304)
      throw v.FileSystemError.Unavailable(
        "Session closing or file exceeds 4 MiB",
      );
    const id = ++this.sequence,
      session = this.session;
    return new Promise((resolve, reject) => {
      const chunks: Uint8Array[] = [];
      const send = () => {
        for (let i = 0; i < bytes.length; i += 65536)
          this.send({
            kind: "chunk",
            session,
            id,
            chunk: bytes.slice(i, i + 65536),
          });
        this.send({
          ...payload,
          kind: "request",
          session,
          id,
          length: bytes.length,
        });
      };
      const cancel = () => {
        this.send({ kind: "cancel", session, id });
        this.listeners.get(id)?.({ reason: "Cancelled" });
      };
      signal?.addEventListener("abort", cancel, { once: true });
      const timer = setTimeout(
        () => {
          this.send({ kind: "cancel", session, id });
          this.listeners.get(id)?.({
            reason: "Request timed out. Check the file before retrying.",
          });
        },
        payload.op === "dotnet"
          ? 3600000
          : (this.debugging && payload.op === "http") ||
              ["restore", "compose"].includes(String(payload.op))
            ? 900000
            : 180000,
      );
      this.listeners.set(id, (msg) => {
        if (msg.chunk) {
          chunks.push(msg.chunk);
          return;
        }
        clearTimeout(timer);
        signal?.removeEventListener("abort", cancel);
        this.listeners.delete(id);
        this.queue.delete(send);
        if (!msg.result) {
          const reason = msg.reason ?? "Session ended";
          const errors: Record<string, (message: string) => Error> = {
            FileNotFound: v.FileSystemError.FileNotFound,
            FileExists: v.FileSystemError.FileExists,
            FileNotADirectory: v.FileSystemError.FileNotADirectory,
            FileIsADirectory: v.FileSystemError.FileIsADirectory,
            NoPermissions: v.FileSystemError.NoPermissions,
          };
          reject(
            (Object.hasOwn(errors, reason)
              ? errors[reason]
              : v.FileSystemError.Unavailable)(reason),
          );
          return;
        }
        if (msg.result.length !== undefined && !Array.isArray(msg.result)) {
          const data = new Uint8Array(msg.result.length);
          let n = 0;
          for (const chunk of chunks) {
            data.set(chunk, n);
            n += chunk.length;
          }
          if (n !== data.length) {
            reject(Error("Incomplete download"));
            return;
          }
          msg.result.bytes = data;
        }
        resolve(msg.result);
      });
      if (this.running) send();
      else this.queue.add(send);
    });
  }
  private output = new v.EventEmitter<string>();
  private closed = new v.EventEmitter<void>();
  readonly onDidWrite = this.output.event;
  readonly onDidClose = this.closed.event;
  private dimensions = { columns: 80, rows: 24 };
  private worker?: Worker;
  private ready = false;
  private stopping = false;
  private deadline?: ReturnType<typeof setTimeout>;

  get closing() {
    return this.stopping ? this.done : undefined;
  }

  private watch(ms: number, message: string) {
    clearTimeout(this.deadline);
    this.deadline = setTimeout(() => this.finish(message), ms);
  }

  private send(message: unknown) {
    try {
      this.worker?.postMessage(message);
    } catch (error) {
      this.finish(String(error));
    }
  }
  private resolveDone!: () => void;
  private readonly done = new Promise<void>(
    (resolve) => (this.resolveDone = resolve),
  );
  readonly terminal = v.window.createTerminal({
    name: "Debian (Web)",
    pty: this,
    isTransient: true,
  });

  constructor(
    private url: string,
    private log: v.OutputChannel,
    private status: (phase: Phase) => void,
  ) {}

  open(size?: v.TerminalDimensions) {
    if (this.stopping || this.started) return;
    this.started = true;
    if (size) this.setDimensions(size);
    this.output.fire("Starting offline Debian…\r\n");
    // VS Code wraps subworkers with importScripts. Use a classic bootstrap
    // so the SDK can create its native module worker outside that wrapper.
    const source =
      "import(" +
      JSON.stringify(this.url) +
      ").catch(error=>postMessage({error:String(error),closed:true}))";
    try {
      this.watch(
        150_000,
        "Debian startup timed out. The worker was terminated.",
      );
      const blob = URL.createObjectURL(
        new Blob([source], { type: "text/javascript" }),
      );
      void this.done.then(() => URL.revokeObjectURL(blob));
      const worker = (this.worker = new Worker(blob));
      worker.onerror = (event) =>
        this.finish(event.message || "Worker failed.");
      worker.onmessageerror = () =>
        this.finish("Cannot read a Debian worker message.");
      worker.onmessage = ({ data }) => {
        if (active !== this) return;
        if (data.kind === "tool" && data.session === this.session) {
          this.toolEvents.fire(data);
          return;
        }
        if (data.kind === "preview" && data.session === this.session) {
          this.previewEvents.fire(data);
          return;
        }
        if (data.kind) {
          if (data.session === this.session)
            this.listeners.get(data.id)?.(data);
          return;
        }
        if (data.running && !this.stopping) {
          this.running = true;
          this.status("Connected");
          clearTimeout(this.deadline);
          for (const send of this.queue) send();
          this.queue.clear();
        }
        if (data.stopping) this.beginShutdown();
        if (data.ready) {
          this.ready = true;
          this.send({
            start: true,
            session: this.session,
            size: this.dimensions,
          });
        }
        if (data.output) this.output.fire(data.output);
        if (data.stage) this.log.appendLine(data.stage);
        if (data.error) this.fail(data.error);
        if (data.closed) this.finish();
      };
    } catch (error) {
      this.finish(String(error));
    }
  }

  setDimensions(size: v.TerminalDimensions) {
    this.dimensions = size;
    if (this.ready && !this.stopping) this.send({ size });
  }

  handleInput(input: string) {
    if (this.ready && !this.stopping) this.send({ input });
  }

  private beginShutdown() {
    if (this.stopping) return;
    this.stopping = true;
    if (!this.failed) this.status("Stopping");
    // Allow the normal 4s sync and 8s poweroff windows before forcing cleanup.
    this.watch(
      20_000,
      "Shutdown timed out. The worker was terminated. Check saved files on restart.",
    );
  }

  close() {
    if (!this.stopping) {
      this.beginShutdown();
      if (this.ready) this.send({ stop: true });
      else this.finish();
    }
    return this.done;
  }

  private failed = false;
  private fail(error: string) {
    this.failed = true;
    this.status("Failed");
    const message = "Debian (Web) — " + error;
    this.log.appendLine(message);
    void v.window.showErrorMessage(message);
  }

  private finish(error?: string) {
    if (active !== this) return;
    clearTimeout(this.deadline);
    if (error) this.fail(error);
    this.stopping = true;
    for (const done of this.listeners.values())
      done({ reason: "Guest stopped" });
    this.worker?.terminate();
    if (!this.failed) this.status("Stopped");
    active = undefined;
    this.closed.fire();
    this.closed.dispose();
    this.output.dispose();
    this.toolEvents.fire({ processId: "", reason: "Guest stopped" });
    this.toolEvents.dispose();
    this.previewEvents.dispose();
    this.resolveDone();
  }
}

type Entry = v.FileStat & { mode: number; ino: number };
type Result = {
  graph: import("./guest-members.js").Graph;
  environment: Record<string, string>;
  paths: string[];
  frameworks: string[];
  code: number;
  dll: string;
  mime: string;
  status: number;
  entries: import("./github.js").BlobRef[];
  commit: string;
  content: string;
  bytes: Uint8Array;
  hash: string;
  created: boolean;
  length?: number;
};
type Reply = { result?: Result; chunk?: Uint8Array; reason?: string };
function pathOf(uri: v.Uri) {
  if (uri.scheme !== "wlc" || uri.authority || uri.query || uri.fragment)
    throw v.FileSystemError.NoPermissions(uri);
  return uri.path;
}
// Each poll is a separate Perl process. Hash enumeration order is randomized,
// so serializing the raw response would invalidate unmodified projects.
function fingerprint(entry: Entry) {
  return JSON.stringify(entry, Object.keys(entry).sort());
}

class LinuxFiles implements v.FileSystemProvider {
  private events = new v.EventEmitter<v.FileChangeEvent[]>();
  readonly onDidChangeFile = this.events.event;
  private hashes = new Map<string, string>();
  private watched = new Map<string, v.Uri>();
  private snapshots = new Map<string, Map<string, string>>();
  private busy = false;
  private subscriptions = 0;
  private timer?: ReturnType<typeof setInterval>;
  constructor(private start: () => DebianTerminal) {}
  dispose() {
    clearInterval(this.timer);
    this.events.dispose();
  }
  private emit(uri: v.Uri, type: v.FileChangeType) {
    this.events.fire([{ uri, type }]);
  }
  async stat(uri: v.Uri) {
    return (await this.start().request({
      op: "stat",
      path: pathOf(uri),
    })) as unknown as Entry;
  }
  async list(uri: v.Uri) {
    return (await this.start().request({
      op: "list",
      path: pathOf(uri),
    })) as unknown as [string, Entry][];
  }
  async readDirectory(uri: v.Uri): Promise<[string, v.FileType][]> {
    const entries = await this.list(uri);
    if (
      !uri.path.split("/").some((s) => ["node_modules", ".git"].includes(s))
    ) {
      this.watched.set(uri.path, uri);
      if (this.watched.size > 32) {
        const oldest = this.watched.keys().next().value!;
        this.watched.delete(oldest);
        this.snapshots.delete(oldest);
      }
      this.snapshots.set(
        uri.path,
        new Map(entries.map(([n, s]) => [n, fingerprint(s)])),
      );
    }
    return entries.map(([n, s]) => [n, s.type]);
  }
  watch(uri: v.Uri) {
    const run = async () => {
      if (!active || active.closing || this.busy) return;
      this.busy = true;
      try {
        for (const [path, dir] of this.watched) {
          if (!active || active.closing) break;
          const old = this.snapshots.get(path);
          if (!old) continue;
          const entries = await this.list(dir).catch(() => undefined);
          if (!entries) continue;
          const current = new Map(entries.map(([n, s]) => [n, fingerprint(s)]));
          for (const [n, s] of current)
            if (old.get(n) !== s)
              this.emit(v.Uri.joinPath(dir, n), old.has(n) ? 1 : 2);
          for (const n of old.keys())
            if (!current.has(n)) this.emit(v.Uri.joinPath(dir, n), 3);
          this.snapshots.set(path, current);
        }
      } catch {
        /* A stopped guest or a removed directory is retried on refresh. */
      } finally {
        this.busy = false;
      }
    };
    if (uri.path === "/") this.watched.set("/", uri);
    this.timer ??= setInterval(() => void run(), 2500);
    this.subscriptions++;
    return new v.Disposable(() => {
      if (!--this.subscriptions) {
        clearInterval(this.timer);
        this.timer = undefined;
      }
    });
  }
  async readFile(uri: v.Uri) {
    const path = pathOf(uri),
      r = await this.start().request({ op: "read", path });
    if (
      !v.workspace.textDocuments.some(
        (d) => d.isDirty && d.uri.toString() === uri.toString(),
      )
    )
      this.hashes.set(path, r.hash);
    return r.bytes;
  }
  async writeFile(
    uri: v.Uri,
    bytes: Uint8Array,
    options: { create: boolean; overwrite: boolean; executable?: boolean },
  ) {
    const path = pathOf(uri);
    const r = await this.start().request(
      { ...options, op: "write", path, hash: this.hashes.get(path) },
      bytes,
    );
    this.hashes.set(path, r.hash);
    this.emit(uri, r.created ? 2 : 1);
  }
  async createDirectory(uri: v.Uri) {
    await this.start().request({ op: "mkdir", path: pathOf(uri) });
    this.emit(uri, 2);
  }
  async rename(uri: v.Uri, dest: v.Uri, options: { overwrite: boolean }) {
    const path = pathOf(uri),
      to = pathOf(dest);
    await this.start().request({ ...options, op: "rename", path, to });
    this.hashes.delete(path);
    this.hashes.delete(to);
    this.emit(uri, 3);
    this.emit(dest, 2);
  }
  async delete(uri: v.Uri, options: { recursive: boolean }) {
    const path = pathOf(uri);
    await this.start().request({ ...options, op: "delete", path });
    this.hashes.delete(path);
    this.emit(uri, 3);
  }
}

export function activate(context: v.ExtensionContext) {
  const log = v.window.createOutputChannel("Wasm Linux Containers");
  const url = v.Uri.joinPath(
    context.extensionUri,
    "out",
    "browser-web",
    "vscode-worker.mjs",
  ).toString();
  const status = debianStatus(context, false);
  let autoStart = true;
  const start = () => {
    if (!v.workspace.isTrusted) throw Error("Open a trusted workspace first.");
    if (!active) {
      autoStart = false;
      status("Starting");
      active = new DebianTerminal(url, log, status);
      active.terminal.show();
    }
    return active;
  };
  const fs = new LinuxFiles(() => {
    if (!active && !autoStart)
      throw v.FileSystemError.Unavailable(
        "Run Open in Debian and refresh Explorer",
      );
    return start();
  });
  const pending = "openDebian." + v.env.sessionId;
  const hasRoot = () =>
    v.workspace.workspaceFolders?.some(
      ({ uri }) => uri.scheme === "wlc" && uri.path === "/",
    );
  let opening: Promise<void> | undefined;
  let generation = 0;
  async function connect(ticket: number) {
    if (active?.closing) await active.closing;
    if (ticket !== generation) return;
    if (active) active.terminal.show();
    else start();
    await v.commands.executeCommand("workbench.view.explorer");
    await v.commands.executeCommand(
      "workbench.files.action.refreshFilesExplorer",
    );
  }
  async function open(ticket: number) {
    if (!v.workspace.isTrusted) throw Error("Open a trusted workspace first.");
    if (!hasRoot()) {
      const count = v.workspace.workspaceFolders?.length ?? 0;
      if (!count) {
        // Adding the first folder may replace this extension host.
        autoStart = false;
        await active?.close();
        await context.globalState.update(pending, Date.now() + 90000);
        if (ticket === generation) autoStart = true;
      }
      if (
        ticket !== generation ||
        !v.workspace.isTrusted ||
        !v.workspace.updateWorkspaceFolders(count, 0, {
          uri: v.Uri.parse("wlc:/"),
          name: "Debian",
        })
      ) {
        await context.globalState.update(pending, undefined);
        if (ticket === generation)
          throw Error("Cannot open Debian in this workspace");
        return;
      }
      if (!count) return;
    }
    await connect(ticket);
  }
  function once(action: () => Promise<void>) {
    return (opening ??= action()
      .catch((error) => {
        if (!active) status("Failed");
        log.appendLine(String(error));
        void v.window.showErrorMessage(String(error));
      })
      .finally(() => {
        opening = undefined;
      }));
  }
  // Some web workbenches keep this host and fire a folder change instead.
  async function resume() {
    const expires = context.globalState.get<number>(pending);
    if (!expires || !hasRoot()) return;
    const ticket = generation;
    await context.globalState.update(pending, undefined);
    // Explorer can request files before the folder event. Never retry a
    // failed or stopped boot just because the handoff arrived late.
    if (
      expires > Date.now() &&
      v.workspace.isTrusted &&
      (autoStart || (active && !active.closing))
    )
      await connect(ticket);
  }
  if (hasRoot() && context.globalState.get(pending)) void once(resume);
  context.subscriptions.push(
    v.workspace.onDidChangeWorkspaceFolders(async () => {
      await opening;
      await once(resume);
    }),
    v.commands.registerCommand("wasmLinuxContainers.openInDebian", () =>
      once(() => open(generation)),
    ),
  );
  registerGit(context, fs, start);
  registerDevelopment(context, start, url);
  registerDotnet(context, start, archivePanel);
  context.subscriptions.push(
    v.commands.registerCommand("wasmLinuxContainers.compose", () =>
      composeMenu(start),
    ),
  );
  context.subscriptions.push(
    fs,
    v.workspace.registerFileSystemProvider("wlc", fs, {
      isCaseSensitive: true,
    }),
    v.commands.registerCommand("wasmLinuxContainers.openFiles", async () => {
      const folders = v.workspace.workspaceFolders ?? [];
      if (folders.some((f) => f.uri.scheme === "wlc"))
        return v.commands.executeCommand("workbench.view.explorer");
      if (!folders.length) await active?.close();
      autoStart = true;
      if (
        !v.workspace.updateWorkspaceFolders(folders.length, 0, {
          uri: v.Uri.parse("wlc:/"),
          name: "Debian",
        })
      )
        throw Error("Cannot open Debian in this workspace");
      await v.commands.executeCommand("workbench.view.explorer");
    }),
    log,
    v.commands.registerCommand("wasmLinuxContainers.start", async () => {
      if (active?.closing) await active.closing;
      if (!v.workspace.isTrusted)
        throw Error("Open a trusted workspace first.");
      if (active) active.terminal.show();
      else start();
    }),
    v.commands.registerCommand("wasmLinuxContainers.stop", async () => {
      generation++;
      autoStart = false;
      const done = active?.close();
      await context.globalState.update(pending, undefined);
      await done;
    }),
    v.commands.registerCommand("wasmLinuxContainers.showLog", () => log.show()),
  );
}

export function deactivate() {
  return active?.close();
}
import {
  difference,
  github,
  safePath,
  validateTree,
  type Target,
} from "./github.js";

async function project() {
  const folder = await v.window.showInputBox({
    prompt: "Debian folder name directly under ~/workspace",
  });
  if (!folder) return;
  safePath(folder);
  if (folder.includes("/")) throw Error("Select a direct child folder");
  return folder;
}
function registerGit(
  context: v.ExtensionContext,
  fs: LinuxFiles,
  start: () => DebianTerminal,
) {
  const key = (folder: string) => "github:" + folder;
  context.subscriptions.push(
    v.commands.registerCommand("wasmLinuxContainers.importGithub", async () => {
      const repo = await v.window.showInputBox({
        prompt: "Public GitHub snapshot (owner/repository)",
      });
      if (!repo) return;
      const branch = await v.window.showInputBox({
        prompt: "Branch",
        value: "main",
      });
      if (!branch) return;
      const folder = await project();
      if (!folder) return;
      const api = github({ repo, branch });
      const base = await api.head(),
        entries = await api.tree(base);
      const root = v.Uri.parse("wlc:/").with({ path: "/" + folder });
      const guest = start();
      await fs.createDirectory(root);
      await context.globalState.update(key(folder), undefined);
      const dirs = new Set<string>();
      await v.window.withProgress(
        {
          location: v.ProgressLocation.Notification,
          title: "Importing " + repo + " @ " + base,
          cancellable: true,
        },
        async (progress, token) => {
          for (const e of entries) {
            if (token.isCancellationRequested)
              throw Error("Import stopped. Partial files remain in " + folder);
            progress.report({
              message: e.path,
              increment: 100 / entries.length,
            });
            const parts = e.path.split("/");
            parts.pop();
            for (let i = 1; i <= parts.length; i++) {
              const dir = parts.slice(0, i).join("/");
              if (!dirs.has(dir)) {
                await fs.createDirectory(v.Uri.joinPath(root, dir));
                dirs.add(dir);
              }
            }
            const bytes = await api.blob(e);
            if (active !== guest) throw Error("Session changed");
            await fs.writeFile(v.Uri.joinPath(root, e.path), bytes, {
              create: true,
              overwrite: false,
              executable: e.mode === "100755",
            });
          }
          await guest.request({ op: "initGit", folder, base });
          await context.globalState.update(key(folder), {
            repo,
            branch,
            base,
            folder,
          });
        },
      );
    }),
    v.commands.registerCommand(
      "wasmLinuxContainers.publishGithub",
      async () => {
        const folder = await project();
        if (!folder) return;
        const target = context.globalState.get<Target>(key(folder));
        if (!target)
          throw Error("Import a snapshot into a new directory first");
        if (
          v.workspace.textDocuments.some(
            (d) => d.isDirty && d.uri.scheme === "wlc",
          )
        )
          throw Error("Save pending changes first");
        const guest = start();
        const local = await guest.request({ op: "gitTree", folder });
        const after = validateTree(local.entries);
        const before = await github(target).tree(target.base);
        const diff = difference(before, after);
        if (!diff.changed.length && !diff.removed.length)
          throw Error("No committed changes");
        const message = await v.window.showInputBox({
          prompt: "GitHub commit message",
        });
        if (!message) return;
        const detail = [
          ...diff.changed.map((e) => "+/M " + e.mode + " " + e.path),
          ...diff.removed.map((e) => "- " + e.path),
        ].join("\n");
        if (
          (await v.window.showWarningMessage(
            "Publish local HEAD " +
              local.commit +
              " to " +
              target.repo +
              " / " +
              target.branch +
              " from " +
              target.base +
              "?",
            { modal: true, detail },
            "Publish",
          )) !== "Publish"
        )
          return;
        const auth = await v.authentication.getSession(
          "github",
          ["public_repo"],
          { createIfNone: true },
        );
        const base = await github(target, auth.accessToken).publish(
          target.base,
          diff,
          message,
          async (e) =>
            (await guest.request({ op: "gitBlob", folder, sha: e.sha }))
              .content,
        );
        await context.globalState.update(key(folder), { ...target, base });
        void v.window.showInformationMessage("Published " + base);
      },
    ),
  );
}
async function preview(guest: DebianTerminal, url: string, port: number) {
  const client = await fetch(new URL("preview-client.mjs", url), {
    credentials: "omit",
    redirect: "error",
  });
  if (!client.ok) throw Error("Missing preview code");
  const code = await client.text();
  const panel = v.window.createWebviewPanel(
    "wlc.preview",
    "Debian :" + port,
    v.ViewColumn.Beside,
    {
      enableScripts: true,
      localResourceRoots: [],
      retainContextWhenHidden: true,
    },
  );
  const id = crypto.randomUUID();
  const channel = panel.webview;
  const sockets = new Set<number>(),
    requests = new Map<number, AbortController>();
  // VS Code masks window.parent in webviews. Authenticate host replies
  // with a per-panel nonce that never crosses into the guest iframe.
  const nonce = crypto.randomUUID();
  const send = (msg: unknown) => void channel.postMessage({ nonce, msg });
  const listener = guest.previewEvents.event((msg) => {
    if (msg.preview === id) send(msg);
  });
  panel.onDidDispose(() => {
    listener.dispose();
    for (const c of requests.values()) c.abort();
    if (active === guest && !guest.closing)
      for (const socket of sockets)
        void guest
          .request({ op: "close", preview: id, socket })
          .catch(() => {});
  });
  channel.onDidReceiveMessage(async (msg) => {
    if (
      !msg ||
      !Number.isSafeInteger(msg.id) ||
      active !== guest ||
      guest.closing
    )
      return;
    const { kind, path, method, mime, text } = msg;
    const socket = msg.id;
    try {
      if (kind === "abort") {
        requests.get(socket)?.abort();
        return;
      }
      if (kind === "http") {
        if (
          requests.size >= 32 ||
          requests.has(socket) ||
          !(msg.bytes instanceof Uint8Array) ||
          typeof path !== "string" ||
          path.length > 8192 ||
          (mime && typeof mime !== "string")
        )
          throw Error();
        const cancel = new AbortController();
        requests.set(socket, cancel);
        try {
          const {
            bytes,
            status,
            mime: type,
          } = await guest.request(
            { op: "http", port, path, method, mime },
            msg.bytes,
            cancel.signal,
          );
          send({ id: socket, bytes, status, mime: type });
        } finally {
          requests.delete(socket);
        }
      } else if (["open", "send", "close"].includes(kind)) {
        if (kind === "open") {
          if (sockets.size >= 8 || sockets.has(socket)) throw Error();
          sockets.add(socket);
        } else if (!sockets.has(socket)) return;
        if (kind === "close") sockets.delete(socket);
        if (
          kind === "send" &&
          (typeof text !== "string" || text.length > 65535)
        )
          throw Error();
        await guest.request({
          op: kind,
          preview: id,
          socket,
          port,
          path,
          text,
        });
      }
    } catch {
      send({ id: socket, error: true, event: "close" });
    }
  });
  const policy =
    "default-src 'none'; script-src 'unsafe-inline' blob:; style-src 'unsafe-inline' blob:; img-src data: blob:; font-src data: blob:; frame-src 'self'; base-uri 'none'; form-action 'none'";
  const child =
    '<meta http-equiv="Content-Security-Policy" content="' +
    policy +
    '"><body><script type="module">window.guestPort=' +
    port +
    ";" +
    code +
    "</script>";
  channel.html =
    '<meta http-equiv="Content-Security-Policy" content="' +
    policy +
    '"><body style="margin:0"><iframe sandbox="allow-scripts" style="width:100%;height:100vh;border:0"></iframe><script>const api=acquireVsCodeApi(),frame=document.querySelector("iframe");addEventListener("message",e=>{if(e.source===frame.contentWindow)api.postMessage(e.data);else if(e.data?.nonce==="' +
    nonce +
    '")frame.contentWindow.postMessage(e.data.msg,"*")});frame.srcdoc=' +
    JSON.stringify(child).replaceAll("<", "\\u003c") +
    "</script>";
}

function registerDevelopment(
  context: v.ExtensionContext,
  start: () => DebianTerminal,
  url: string,
) {
  for (const [name, op] of Object.entries({
    npmRestore: "restore",
    vite: "dev",
    preview: "preview",
  })) {
    context.subscriptions.push(
      v.commands.registerCommand("wasmLinuxContainers." + name, async () => {
        const folder = op === "preview" ? undefined : await project();
        if (!folder && op !== "preview") return;
        const port =
          op === "restore"
            ? undefined
            : Number(
                await v.window.showInputBox({
                  prompt: "Guest loopback port (1024–65535)",
                }),
              );
        if (
          op !== "restore" &&
          (!port || !Number.isInteger(port) || port < 1024 || port > 65535)
        )
          return;
        const message =
          op === "restore"
            ? "Fetch verified Node 24.22.3 ARM64, npm and lockfile packages from registry.npmjs.org, replace node_modules and run install scripts in " +
              folder +
              "?"
            : op === "dev"
              ? "Run the trusted dev script in " + folder + "?"
              : "Allow preview scripts to read and write guest port " +
                port +
                "?";
        if (
          (await v.window.showWarningMessage(
            message,
            { modal: true },
            "Continue",
          )) !== "Continue"
        )
          return;
        const guest = start();
        if (op === "preview") return preview(guest, url, port!);
        await v.window.withProgress(
          {
            location: v.ProgressLocation.Notification,
            title: message,
            cancellable: true,
          },
          async (_, token) => {
            const controller = new AbortController();
            const listener = token.onCancellationRequested(() =>
              controller.abort(),
            );
            try {
              await guest.request(
                { op, folder, port },
                undefined,
                controller.signal,
              );
            } finally {
              listener.dispose();
            }
          },
        );
      }),
    );
  }
}

import { registerDotnet } from "./guest-dotnet.js";
async function archivePanel(guest: DebianTerminal, kind: string) {
  const expected =
    kind === "nuget"
      ? await v.window.showInputBox({
          prompt:
            "Trusted SHA-512 (hex/base64) or JSON object mapping package filenames to digests",
        })
      : kind === "image"
        ? await v.window.showInputBox({
            prompt: "Trusted SHA-256 of the Linux ARM64 docker save tar",
          })
        : undefined;
  if (kind === "nuget" && !expected) return;
  const hashes: Record<string, string> | undefined =
    kind === "nuget" && expected?.trim().startsWith("{")
      ? JSON.parse(expected)
      : undefined;
  if (kind === "image" && !expected?.match(/^[a-f0-9]{64}$/)) return;
  const panel = v.window.createWebviewPanel(
    "wlc.load",
    "Load " + kind,
    v.ViewColumn.Active,
    {
      enableScripts: true,
      localResourceRoots: [],
      retainContextWhenHidden: true,
    },
  );
  const nonce = crypto.randomUUID(),
    upload = crypto.randomUUID();
  const prompt =
    kind === "plugin"
      ? "Select docker-compose-linux-aarch64 v2.39.4. The SHA-256 is pinned."
      : kind !== "image"
        ? "Select " +
          kind +
          " for the guest. Only verified archives are accepted."
        : "Select a trusted docker save tar (up to 256 MiB). Existing tags may be replaced.";
  const controller = new AbortController();
  let busy = false,
    done = false;
  panel.onDidDispose(() => {
    if (!done) controller.abort();
    if (!done && active === guest && !guest.closing)
      void guest.request({ op: "discard", upload }).catch(() => {});
  });
  panel.webview.onDidReceiveMessage(async (msg) => {
    if (busy || done || active !== guest || guest.closing) return;
    busy = true;
    try {
      if (!(msg.bytes instanceof Uint8Array) || msg.bytes.length > 1048576)
        throw Error("Invalid transfer");
      const r = await guest.request(
        {
          op: "compose",
          action: "load",
          upload,
          kindOfFile: kind,
          expected: hashes ? hashes[msg.filename] : expected,
          offset: msg.offset,
          total: msg.total,
          filename: msg.filename,
          last: msg.last,
        },
        msg.bytes,
        controller.signal,
      );
      if (msg.last && (!hashes || msg.finalFile)) {
        done = true;
        panel.dispose();
        void v.window.showInformationMessage(
          hashes ? "Installed selected NuGet packages" : r.content,
        );
      } else await panel.webview.postMessage(true);
    } catch (e) {
      panel.dispose();
      void v.window.showErrorMessage(String(e));
    } finally {
      busy = false;
    }
  });
  panel.webview.html = `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'nonce-${nonce}'"><p>${prompt}</p><input type=file ${hashes ? "multiple" : ""}><p id=status></p><script nonce="${nonce}">
 const api=acquireVsCodeApi(),input=document.querySelector("input");
 let file,offset=0,index=0;
 function nextFile(){
 file=input.files[index++];offset=0;
 if(!file||!file.size||file.size>268435456){document.querySelector("#status").textContent="Invalid size";return}
 send()
 }
 async function send(){
 const bytes=new Uint8Array(await file.slice(offset,offset+1048576).arrayBuffer());
 api.postMessage({offset,bytes,total:file.size,filename:file.name,finalFile:index===input.files.length,last:offset+bytes.length===file.size});
 offset+=bytes.length;
 document.querySelector("#status").textContent=offset===file.size?"Verifying and loading in Debian…":Math.floor(100*offset/file.size)+"%";
 }
 input.onchange=()=>{input.disabled=true;nextFile()};
 addEventListener("message",()=>offset===file.size?nextFile():send());
 </script>`;
}

async function composeMenu(start: () => DebianTerminal) {
  const action = await v.window.showQuickPick(
    [
      "plugin",
      "image",
      "config",
      "up",
      "ps",
      "logs",
      "exec",
      "stop",
      "down",
      "backup",
      "restore",
    ],
    {
      title:
        "Debian Compose · temporary volumes · back up before stopping Debian",
    },
  );
  if (!action) return;
  if (action === "plugin" || action === "image")
    return archivePanel(start(), action);
  const folder = await project();
  if (!folder) return;
  const file = await v.window.showInputBox({
    prompt: "Self-contained Compose file in " + folder,
    value: "compose.yaml",
  });
  if (!file) return;
  const service = ["exec", "backup", "restore"].includes(action)
    ? await v.window.showInputBox({
        prompt: "Service name",
        value: action === "exec" ? "" : "postgres",
      })
    : undefined;
  const backup =
    action === "backup" || action === "restore"
      ? await v.window.showInputBox({
          prompt: "Trusted SQL filename in " + folder + " (keep out of Git)",
          value: "backup.sql",
        })
      : undefined;
  const args =
    action === "exec"
      ? JSON.parse(
          (await v.window.showInputBox({
            prompt: "Command arguments as JSON",
            value: '["uname","-m"]',
          })) ?? "null",
        )
      : undefined;
  if (
    (!args && action === "exec") ||
    (!backup && ["backup", "restore"].includes(action))
  )
    return;
  if (
    (await v.window.showWarningMessage(
      "Run " + action + " for " + folder + "/" + file + "?",
      {
        modal: true,
        detail:
          "Trusted projects only. No published ports, privileged containers, bind mounts or Docker socket. Named volumes disappear on guest shutdown. Restore runs trusted SQL against the postgres database. Logs may contain application secrets.",
      },
      "Run",
    )) !== "Run"
  )
    return;
  const result = await start().request({
    op: "compose",
    action,
    folder,
    file,
    service,
    backup,
    args,
  });
  if (result.content) {
    const doc = await v.workspace.openTextDocument({
      language: "plaintext",
      content: result.content,
    });
    await v.window.showTextDocument(doc, { preview: true });
  } else
    void v.window.showInformationMessage("Compose " + action + " completed");
}
