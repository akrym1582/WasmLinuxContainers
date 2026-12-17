import * as v from "vscode";
import type { DebianTerminal } from "./browser.js";
import { guestFile, virtualFile, workspace } from "./tool-path.js";

function channel(
  guest: DebianTerminal,
  tool: "dap" | "lsp",
  path: string,
  receive: (packet: unknown) => void,
  end: () => void,
) {
  const processId = crypto.randomUUID();
  let closed = false;
  const request = (action: string, packet?: unknown) =>
    guest.request({ op: "tool", tool, processId, path, action, packet });
  const sub = guest.toolEvents.event((event) => {
    if (event.processId && event.processId !== processId) return;
    if (event.reason) {
      dispose();
      if (
        event.reason !== "Stopped" &&
        !(tool === "dap" && event.reason === "Tool exited: 0")
      )
        void v.window.showWarningMessage(tool + " · " + event.reason);
      return;
    }
    receive(event.packet);
  });
  function dispose() {
    if (closed) return;
    closed = true;
    sub.dispose();
    end();
    if (!guest.closing) void request("close").catch(() => {});
  }
  return {
    dispose,
    get closed() {
      return closed;
    },
    open: () => request("open"),
    async send(packet: unknown) {
      if (closed) throw Error("Tool session closed");
      try {
        await request("write", packet);
      } catch (e) {
        dispose();
        throw e;
      }
    },
  };
}

type Point = { line: number; character: number };
type Span = { start: Point; end: Point };
type Location = { uri: string; range: Span };
type Issue = { range: Span; message: string; severity?: number };
type Rpc = {
  method?: string;
  id?: number;
  result: unknown;
  error?: { message: string };
  params: {
    uri: string;
    diagnostics: Issue[];
    version?: number;
    items?: unknown[];
    message?: string;
    token?: string | number;
    value?: { kind?: string; title?: string };
  };
};
type Suggestion = {
  label: string;
  insertText?: string;
  detail?: string;
  kind?: number;
};
const range = ({ start: a, end: b }: Span) =>
  new v.Range(a.line, a.character, b.line, b.character);
function location(loc: Location) {
  const path = loc.uri && virtualFile(loc.uri);
  return path
    ? [new v.Location(v.Uri.from({ scheme: "wlc", path }), range(loc.range))]
    : [];
}
export async function languageSession(
  guest: DebianTerminal,
  path: string,
  trace: (line: string) => void = () => {},
  own?: (session: v.Disposable | undefined) => void,
) {
  const folder = path.slice(0, path.lastIndexOf("/") + 1);
  const rootUri =
    folder === "/" ? "file://" + workspace : guestFile(folder.slice(0, -1));
  const selector = { scheme: "wlc", pattern: "**/*.cs" };
  const docs = new Map<string, v.TextDocument>();
  const diagnostics = v.languages.createDiagnosticCollection("Guest C#");
  const all: v.Disposable[] = [diagnostics];
  const pending = new Map<number, (result: unknown, error?: string) => void>();
  let sequence = 0;
  let cold = true;
  // didOpen starts workspace loading in csharp-ls. Keep synchronization
  // and interactive queries live, but don't enqueue analysis of every
  // superseded buffer while MSBuild is still opening the project.
  const deferred = new Map<string, () => void>();
  let buffering = true;
  let loadToken: string | number | undefined;
  let fallback: ReturnType<typeof setTimeout> | undefined;
  function drain(reason: string) {
    if (!buffering) return;
    buffering = false;
    clearTimeout(fallback);
    trace("diagnostic queue released: " + reason);
    for (const pull of deferred.values()) pull();
    deferred.clear();
  }
  all.push({
    dispose() {
      clearTimeout(fallback);
      deferred.clear();
    },
  });

  const loading = v.window?.createStatusBarItem();
  function warming(stage: string) {
    if (!loading || !cold) return;
    loading.text = "$(sync~spin) Guest C# · " + stage;
    loading.command = "wasmLinuxContainers.dotnet";
    loading.tooltip =
      "Cold startup can take several minutes. Click for Stop C# to cancel or Start C# to retry. See Guest .NET output for timings.";
    loading.show();
  }
  all.push({
    dispose() {
      loading?.dispose();
    },
  });
  const pulls = new Map<string, v.CancellationTokenSource>();
  const stopPull = (uri: string) => {
    pulls.get(uri)?.cancel();
    pulls.get(uri)?.dispose();
    pulls.delete(uri);
  };
  function publish(uri: string, issues: Issue[], version?: number) {
    const doc = docs.get(uri);
    if (!doc || version !== doc.version) return;
    trace("diagnostics v" + version + " count=" + issues.length);
    diagnostics.set(
      doc.uri,
      issues.map(
        (i) =>
          new v.Diagnostic(range(i.range), i.message, (i.severity ?? 1) - 1),
      ),
    );
  }
  const pipe = channel(
    guest,
    "lsp",
    path,
    (packet) => {
      const m = packet as Rpc;
      if (m.method === "$/progress") {
        const { token, value } = m.params;
        if (
          value?.kind === "begin" &&
          value.title?.startsWith("Loading workspace folder") &&
          token !== undefined
        ) {
          loadToken = token;
          trace("workspace load began");
        } else if (
          value?.kind === "end" &&
          loadToken !== undefined &&
          token === loadToken
        ) {
          trace("workspace load finished");
          warming("analyzing documents");
          drain("workspace loaded");
        }
      } else if (!m.method && m.id !== undefined) {
        const done = pending.get(m.id);
        if (done) done(m.result, m.error?.message);
        else if (Number.isSafeInteger(m.id)) trace("late reply #" + m.id);
      } else if (
        m.method === "window/logMessage" &&
        typeof m.params.message === "string"
      ) {
        // Never log project paths or server-provided text.
        if (m.params.message.includes("attempting to find and load solution")) {
          warming("finding projects");
          trace("project discovery started");
        }
        if (m.params.message.includes("loading project ")) {
          warming("loading project");
          trace("project load started");
        }
      } else if (m.method === "textDocument/publishDiagnostics")
        publish(m.params.uri, m.params.diagnostics, m.params.version);
      else if (m.method && m.id !== undefined)
        send({
          id: m.id,
          result:
            m.method === "workspace/configuration"
              ? m.params.items?.map(() => ({}))
              : null,
        });
    },
    () => {
      own?.(undefined);
      for (const uri of pulls.keys()) stopPull(uri);
      for (const finish of pending.values())
        finish(undefined, "Language server stopped");
      for (const d of all) d.dispose();
      docs.clear();
    },
  );
  function send(packet: object, label?: string) {
    const started = Date.now();
    void pipe
      .send({ jsonrpc: "2.0", ...packet })
      .then(() => {
        if (label)
          trace(
            label + " stdin acknowledged " + (Date.now() - started) + " ms",
          );
      })
      .catch(() => {});
  }
  function call<T>(
    method: string,
    params: object,
    token?: v.CancellationToken,
  ) {
    const id = ++sequence,
      started = Date.now();
    const label = method + " #" + id;
    trace(label + " requested");
    if (token?.isCancellationRequested) return Promise.resolve(undefined);

    return new Promise<T | undefined>((resolve, reject) => {
      let cancelled = false;
      let expired = false;
      const cancel = () => {
        cancelled = true;
        send({ method: "$/cancelRequest", params: { id } });
        pending.get(id)?.(undefined);
      };
      const timer = setTimeout(
        () => {
          expired = true;
          cancel();
        },
        method === "initialize" ? 600000 : cold ? 3600000 : 180000,
      );
      const listener = token?.onCancellationRequested(cancel);
      pending.set(id, (value, error) => {
        pending.delete(id);
        if (
          !cancelled &&
          !error &&
          method.startsWith("textDocument/") &&
          value != null &&
          cold
        ) {
          cold = false;
          drain("document response");
          loading?.dispose();
          trace("first document response");
        }
        trace(
          label +
            " " +
            (expired
              ? "timed out"
              : cancelled
                ? "cancelled"
                : error
                  ? "error"
                  : "received") +
            " " +
            (Date.now() - started) +
            " ms",
        );
        clearTimeout(timer);
        listener?.dispose();
        if (expired)
          reject(
            Error(
              method + " timed out. See Guest .NET for project load progress.",
            ),
          );
        else if (error) reject(Error(error));
        else resolve(value as T);
      });
      send({ id, method, params }, label);
    });
  }
  try {
    own?.(pipe);
    warming("starting server");
    await pipe.open();
    if (pipe.closed) return pipe;
    warming("initializing");
    const init = await call<{ capabilities: { diagnosticProvider?: object } }>(
      "initialize",
      {
        processId: null,
        rootUri,
        workspaceFolders: [{ name: folder, uri: rootUri }],
        capabilities: {
          window: { workDoneProgress: true },
          textDocument: {
            diagnostic: {},
            publishDiagnostics: { versionSupport: true },
          },
        },
      },
    );
    if (!init) throw Error("C# initialization timed out");
    trace("initialized, awaiting project load");
    if (pipe.closed) return pipe;
    warming("warming up · open a C# file");
    send({ method: "initialized", params: {} });
    const timers = new Map<string, ReturnType<typeof setTimeout>>();
    all.push({
      dispose() {
        for (const timer of timers.values()) clearTimeout(timer);
      },
    });
    function update(
      doc: v.TextDocument,
      kind: string,
      changes?: readonly v.TextDocumentContentChangeEvent[],
    ) {
      const u = doc.uri;
      if (
        u.scheme !== "wlc" ||
        u.authority ||
        u.query ||
        u.fragment ||
        !u.path.startsWith(folder) ||
        !u.path.endsWith(".cs")
      )
        return;
      const uri = guestFile(u.path),
        version = doc.version;
      if (kind === "didOpen") {
        docs.set(uri, doc);
        warming("waiting for project analysis");
      } else if (!docs.has(uri)) return;
      if (kind !== "didChange") trace(kind + " v" + version);
      const textDocument =
        kind === "didOpen"
          ? { uri, version, languageId: "csharp", text: doc.getText() }
          : kind === "didChange"
            ? { uri, version }
            : { uri };
      send({
        method: "textDocument/" + kind,
        params: {
          textDocument,
          ...(kind === "didChange"
            ? {
                contentChanges: changes?.map(({ range, text }) => ({
                  range: {
                    start: {
                      line: range.start.line,
                      character: range.start.character,
                    },
                    end: {
                      line: range.end.line,
                      character: range.end.character,
                    },
                  },
                  text,
                })),
              }
            : kind === "didSave"
              ? { text: doc.getText() }
              : {}),
        },
      });
      clearTimeout(timers.get(uri));
      stopPull(uri);
      deferred.delete(uri);
      if (kind === "didClose") {
        docs.delete(uri);
        diagnostics.delete(u);
        timers.delete(uri);
        return;
      }
      if (!init?.capabilities.diagnosticProvider) return;
      const schedule = () =>
        timers.set(
          uri,
          setTimeout(() => {
            trace("pull diagnostics v" + version);
            const source = new v.CancellationTokenSource();
            pulls.set(uri, source);
            void call<{ items: Issue[] }>(
              "textDocument/diagnostic",
              {
                textDocument: { uri },
              },
              source.token,
            )
              .then((r) => {
                if (
                  pulls.get(uri) === source &&
                  r?.items &&
                  docs.get(uri) === doc
                )
                  publish(uri, r.items, version);
              })
              .catch(() => {})
              .finally(() => {
                if (pulls.get(uri) === source) {
                  pulls.delete(uri);
                  source.dispose();
                }
              });
          }, 400),
        );
      if (buffering) {
        deferred.set(uri, schedule);
        // Bound deferral even for servers without progress or a missing end.
        fallback ??= setTimeout(() => drain("progress fallback"), 600000);
      } else schedule();
    }
    function query<T>(
      doc: v.TextDocument,
      p: v.Position,
      token: v.CancellationToken,
      method: string,
      extra: object = {},
    ) {
      const uri = guestFile(doc.uri.path),
        version = doc.version;
      trace(
        method +
          " provider v" +
          version +
          " tracked=" +
          (docs.get(uri) === doc),
      );
      if (docs.get(uri) !== doc) return;
      return call<T>(
        "textDocument/" + method,
        {
          textDocument: { uri },
          position: { line: p.line, character: p.character },
          ...extra,
        },
        token,
      ).then((r) => {
        if (
          token?.isCancellationRequested ||
          docs.get(uri) !== doc ||
          doc.version !== version
        ) {
          trace(method + " discarded v" + version);
          return;
        }
        return r;
      });
    }
    all.push(
      v.workspace.onDidOpenTextDocument((d) => update(d, "didOpen")),
      v.workspace.onDidChangeTextDocument((e) => {
        if (e.contentChanges.length)
          update(e.document, "didChange", e.contentChanges);
      }),
      v.workspace.onDidSaveTextDocument((d) => update(d, "didSave")),
      v.workspace.onDidCloseTextDocument((d) => update(d, "didClose")),
      v.languages.registerCompletionItemProvider(
        selector,
        {
          async provideCompletionItems(doc, p, t) {
            const r = await query<
              Suggestion[] | { items: Suggestion[]; isIncomplete?: boolean }
            >(doc, p, t, "completion");
            const items = Array.isArray(r) ? r : r?.items;
            if (!items) return;
            trace("completion items=" + items.length);
            return new v.CompletionList(
              items.map((s) => {
                const item = new v.CompletionItem(s.label, (s.kind ?? 1) - 1);
                item.detail = s.detail;
                item.insertText = s.insertText ?? s.label;
                return item;
              }),
              !Array.isArray(r) && r?.isIncomplete,
            );
          },
        },
        ".",
      ),
      v.languages.registerDefinitionProvider(selector, {
        async provideDefinition(doc, p, t) {
          const r = await query<Location | Location[]>(doc, p, t, "definition");
          return r ? (Array.isArray(r) ? r : [r]).flatMap(location) : undefined;
        },
      }),
      v.languages.registerReferenceProvider(selector, {
        async provideReferences(doc, p, context, t) {
          return (
            await query<Location[]>(doc, p, t, "references", { context })
          )?.flatMap(location);
        },
      }),
      v.languages.registerHoverProvider(selector, {
        async provideHover(doc, p, t) {
          type Mark = string | { value: string };
          const r = await query<{ contents: Mark | Mark[] }>(
            doc,
            p,
            t,
            "hover",
          );
          if (!r) return;
          return new v.Hover(
            [r.contents]
              .flat()
              .map((x) =>
                new v.MarkdownString().appendText(
                  typeof x === "string" ? x : x.value,
                ),
              ),
          );
        },
      }),
    );
    for (const doc of v.workspace.textDocuments) update(doc, "didOpen");
    return pipe;
  } catch (e) {
    if (pipe.closed) return pipe;
    pipe.dispose();
    throw e;
  }
}

type Launch = {
  trace?: (line: string) => void;
  guest: DebianTerminal;
  path: string;
  dll: string;
  env: Record<string, string>;
};
type Message = {
  seq: number;
  type: string;
  command?: string;
  arguments?: Record<string, unknown>;
  event?: string;
};
function adapter(launch: Launch, release: () => void): v.DebugAdapter {
  const events = new v.EventEmitter<v.DebugProtocolMessage>();
  let launched = false;
  const pipe = channel(
    launch.guest,
    "dap",
    launch.path,
    (m) => {
      const packet = m as Message;
      if (packet.type === "request") return;
      if (
        packet.event === "stopped" ||
        packet.event === "initialized" ||
        packet.command === "launch"
      )
        launch.trace?.("DAP " + (packet.event ?? packet.command));
      const mapped = JSON.parse(
        JSON.stringify(packet, (k, value) => {
          if (k !== "path" || typeof value !== "string") return value;
          const path = virtualFile(value);
          return path
            ? v.Uri.from({ scheme: "wlc", path }).toString()
            : undefined;
        }),
      );
      events.fire(mapped);
    },
    () => {
      launch.guest.debugging = false;
      release();
      events.fire({ type: "event", event: "terminated", seq: 0 });
      events.dispose();
    },
  );
  launch.guest.debugging = true;
  launch.trace?.("DAP opening");
  const opened = pipe.open();
  const allowed = new Set([
    "initialize",
    "launch",
    "setBreakpoints",
    "configurationDone",
    "setExceptionBreakpoints",
    "threads",
    "stackTrace",
    "scopes",
    "variables",
    "next",
    "stepIn",
    "stepOut",
    "continue",
    "pause",
    "disconnect",
    "cancel",
    "terminate",
    "exceptionInfo",
  ]);
  return {
    onDidSendMessage: events.event,
    dispose: pipe.dispose,
    async handleMessage(input) {
      const message = input as Message,
        command = message.command,
        args = { ...message.arguments };
      try {
        if (message.type !== "request" || !command || !allowed.has(command))
          throw Error("Unsupported guest debugger request");
        if (command === "initialize") {
          args.pathFormat = "path";
          args.supportsRunInTerminalRequest = false;
        }
        if (command === "launch") {
          if (launched) throw Error("Already launched");
          launched = true;
          message.arguments = {
            program: launch.dll,
            cwd: workspace + launch.path.slice(0, launch.path.lastIndexOf("/")),
            env: launch.env,
            stopAtEntry: false,
          };
        } else {
          if (command === "setBreakpoints") {
            const source = args.source as { path: string };
            const uri = v.Uri.parse(source.path, true);
            if (
              uri.scheme !== "wlc" ||
              uri.authority ||
              uri.query ||
              uri.fragment ||
              !uri.path.endsWith(".cs")
            )
              throw Error("Choose a Debian C# source");
            guestFile(uri.path);
            args.source = { path: workspace + uri.path };
          }
          if (command === "disconnect") args.terminateDebuggee = true;
          message.arguments = args;
        }
        await opened;
        if (command === "launch") launch.trace?.("DAP launch requested");
        await pipe.send(message);
      } catch (error) {
        events.fire({
          type: "response",
          request_seq: message.seq,
          seq: 0,
          success: false,
          command,
          message: String(error),
        });
        if (command === "initialize" || command === "launch") pipe.dispose();
      }
    },
  };
}

export function registerDebugger(
  context: v.ExtensionContext,
  prepare: () => Promise<Launch | undefined>,
) {
  const type = "wlc-coreclr",
    config = { name: "Debian .NET", type, request: "launch" };
  let busy = false;
  const release = () => {
    busy = false;
  };
  context.subscriptions.push(
    v.commands.registerCommand("wasmLinuxContainers.debugGuest", () =>
      v.debug.startDebugging(undefined, config),
    ),
    v.debug.registerDebugConfigurationProvider(
      type,
      { provideDebugConfigurations: () => [config] },
      v.DebugConfigurationProviderTriggerKind.Dynamic,
    ),
    v.debug.registerDebugAdapterDescriptorFactory(type, {
      async createDebugAdapterDescriptor(session) {
        if (session.configuration.request !== "launch" || busy)
          throw Error("Only one Debian launch is supported");
        busy = true;
        try {
          const settings = await prepare();
          if (!settings) throw new v.CancellationError();
          return new v.DebugAdapterInlineImplementation(
            adapter(settings, release),
          );
        } catch (e) {
          release();
          throw e;
        }
      },
    }),
  );
  return {
    active: () => busy,
    start: () => v.debug.startDebugging(undefined, config),
  };
}
