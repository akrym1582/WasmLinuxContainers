import * as v from "vscode";

let active: DebianTerminal | undefined;

class DebianTerminal implements v.Pseudoterminal {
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
  ) {}

  open(size?: v.TerminalDimensions) {
    if (this.stopping) return;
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
        if (data.running && !this.stopping) clearTimeout(this.deadline);
        if (data.stopping) this.beginShutdown();
        if (data.ready) {
          this.ready = true;
          this.send({ start: true, size: this.dimensions });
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

  private fail(error: string) {
    const message = "Debian (Web) — " + error;
    this.log.appendLine(message);
    void v.window.showErrorMessage(message);
  }

  private finish(error?: string) {
    if (active !== this) return;
    clearTimeout(this.deadline);
    if (error) this.fail(error);
    this.stopping = true;
    this.worker?.terminate();
    active = undefined;
    this.closed.fire();
    this.closed.dispose();
    this.output.dispose();
    this.resolveDone();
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
  context.subscriptions.push(
    log,
    v.commands.registerCommand("wasmLinuxContainers.start", async () => {
      if (active?.closing) await active.closing;
      if (!v.workspace.isTrusted)
        throw Error("Open a trusted workspace first.");
      active ??= new DebianTerminal(url, log);
      active.terminal.show();
    }),
    v.commands.registerCommand("wasmLinuxContainers.stop", () =>
      active?.close(),
    ),
    v.commands.registerCommand("wasmLinuxContainers.showLog", () => log.show()),
  );
}

export function deactivate() {
  return active?.close();
}
