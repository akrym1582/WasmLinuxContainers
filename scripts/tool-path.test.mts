import { test } from "node:test";
import assert from "node:assert/strict";
import { guestFile, virtualFile, problem } from "../out/tool-path.js";
test("guest paths round-trip only inside the virtual root", () => {
  const name = "/日本 語/100% #😀.cs";
  assert.equal(virtualFile(guestFile(name)), name);
  for (const file of [
    "file://host/etc",
    "file:///home/user/workspace/../bad",
    "file:///home/user/workspace/%2e%2e/bad",
    "file:///home/user/workspace/a%2fb",
    "/home/user/workspace2/a",
    "file:///home/user/workspace/%",
  ])
    assert.equal(virtualFile(file), undefined);
  assert.throws(() => guestFile("/../bad"));
  assert.deepEqual(
    problem("/home/user/workspace/例 test.cs(3,10): error CS123: issue"),
    {
      path: "/例 test.cs",
      line: 2,
      column: 9,
      error: true,
      message: "CS123: issue",
    },
  );
});

import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import * as paths from "../out/tool-path.js";

function harness(clock = { setTimeout, clearTimeout }, capabilities = {}) {
  const hooks = {},
    packets = [],
    shown = [];
  const disposable = { dispose() {} };
  const register =
    (name) =>
    (...args) => {
      hooks[name] = args.at(-1);
      return disposable;
    };
  const vscode = {
    CancellationTokenSource: class {
      token = { onCancellationRequested: () => disposable };
      cancel() {}
      dispose() {}
    },
    CompletionItem: class {
      constructor(label, kind) {
        this.label = label;
        this.kind = kind;
      }
    },
    CompletionList: class {
      constructor(items, incomplete) {
        this.items = items;
        this.isIncomplete = incomplete;
      }
    },
    commands: { registerCommand: register("debug") },
    EventEmitter: class {
      fire(m) {
        shown.push(m);
      }
      dispose() {}
    },
    DebugConfigurationProviderTriggerKind: { Dynamic: 2 },
    DebugAdapterInlineImplementation: class {
      constructor(a) {
        this.adapter = a;
      }
    },
    Uri: {
      parse: (s) => {
        const u = new URL(s);
        return {
          scheme: u.protocol.slice(0, -1),
          path: decodeURIComponent(u.pathname),
          authority: u.host,
        };
      },
      from: (u) => ({ ...u, toString: () => "wlc:" + u.path }),
    },
    debug: {
      registerDebugConfigurationProvider: register("config"),
      registerDebugAdapterDescriptorFactory: register("factory"),
    },
    workspace: {
      textDocuments: [],
      onDidOpenTextDocument: register("open"),
      onDidCloseTextDocument: register("close"),
      onDidChangeTextDocument: register("change"),
      onDidSaveTextDocument: register("save"),
    },
    languages: {
      createDiagnosticCollection: () => ({
        ...disposable,
        set: (_, items) => shown.push(items),
        delete() {},
      }),
      registerCompletionItemProvider: (_, provider) => {
        hooks.complete = provider.provideCompletionItems;
        return disposable;
      },
      registerDefinitionProvider: register("definition"),
      registerReferenceProvider: register("refs"),
      registerHoverProvider: register("hover"),
    },
  };
  const api = {};
  runInNewContext(
    readFileSync(new URL("../out/guest-csharp.js", import.meta.url), "utf8"),
    {
      exports: api,
      require: (name) => (name === "vscode" ? vscode : paths),
      crypto,
      ...clock,
    },
  );
  const guest = {
    toolEvents: { event: register("event") },
    async request(request) {
      packets.push(request);
      const { processId, packet } = request;
      if (packet?.method === "initialize")
        hooks.event({
          processId,
          packet: { id: packet.id, result: { capabilities } },
        });
    },
  };
  return { guest, api, packets, hooks, shown };
}

test("C# sync keeps unsaved UTF-16 edits in the pipe and drops stale notifications", async () => {
  const { guest, api, packets, hooks, shown } = harness();
  const session = await api.languageSession(guest, "/例/App.csproj");
  const document = {
    uri: { scheme: "wlc", path: "/例/A %.cs" },
    version: 1,
    getText: () => "😀\r\n",
  };
  hooks.open(document);
  const point = { line: 0, character: 2 };
  document.version++;
  hooks.change({
    document,
    contentChanges: [{ range: { start: point, end: point }, text: "X" }],
  });
  const change = packets.at(-1).packet.params;
  assert.equal(change.contentChanges[0].range.start.character, 2);
  const notify = (processId, version) =>
    hooks.event({
      processId,
      packet: {
        method: "textDocument/publishDiagnostics",
        params: { uri: change.textDocument.uri, version, diagnostics: [] },
      },
    });
  notify("another", 2);
  notify(packets[0].processId, 1);
  assert.equal(shown.length, 0);
  notify(packets[0].processId, 2);
  assert.equal(shown.length, 1);
  hooks.close(document);
  notify(packets[0].processId, 2);
  assert.equal(shown.length, 1);
  session.dispose();
  assert.ok(packets.every((p) => p.op === "tool"));
});
test("only selected DLL launches and only virtual C# breakpoints reach the adapter", async () => {
  const { api, guest, hooks, packets, shown } = harness();
  api.registerDebugger({ subscriptions: [] }, async () => ({
    guest,
    path: "/例/probe.csproj",
    dll: "/home/user/workspace/例/test.dll",
    env: {},
  }));
  const create = (request) =>
    hooks.factory.createDebugAdapterDescriptor({ configuration: { request } });
  await assert.rejects(create("attach"));
  const { adapter } = await create("launch");
  assert.equal(guest.debugging, true);
  await assert.rejects(create("launch"));
  const send = (command, args) =>
    adapter.handleMessage({
      type: "request",
      seq: 1,
      command,
      arguments: args,
    });
  await send("launch", { program: "invalid", env: { OTHER: "unexpected" } });
  assert.equal(
    packets.at(-1).packet.arguments.program,
    "/home/user/workspace/例/test.dll",
  );
  assert.equal(packets.at(-1).packet.arguments.env.OTHER, undefined);
  await send("setBreakpoints", { source: { path: "wlc:/例/A%20B.cs" } });
  assert.equal(
    packets.at(-1).packet.arguments.source.path,
    "/home/user/workspace/例/A B.cs",
  );
  await send("setBreakpoints", { source: { path: "file:///etc/passwd" } });
  await send("attach", {});
  assert.equal(shown.filter((x) => x.success === false).length, 2);
  adapter.dispose();
  assert.equal(guest.debugging, false);
});

test("cold C# requests, stale replies and empty completions stay distinguishable", async () => {
  let timeout, delay;
  const { guest, api, hooks, packets } = harness({
    setTimeout(fn, ms) {
      timeout = fn;
      delay = ms;
    },
    clearTimeout() {},
  });
  const trace = [];
  const session = await api.languageSession(guest, "/demo/A.csproj", (line) =>
    trace.push(line),
  );
  const doc = {
    uri: { scheme: "wlc", path: "/demo/別 %.cs" },
    version: 3,
    getText: () => "Other.",
  };
  hooks.open(doc);
  const token = { onCancellationRequested: () => ({ dispose() {} }) };
  const start = () => hooks.complete(doc, { line: 0, character: 6 }, token);
  const answer = (p, items) =>
    hooks.event({
      processId: p.processId,
      packet: { id: p.packet.id, result: { isIncomplete: true, items } },
    });
  const slow = start();
  assert.equal(delay, 3600000);
  const first = packets.at(-1);
  assert.equal(
    first.packet.params.textDocument.uri,
    paths.guestFile(doc.uri.path),
  );
  timeout();
  await assert.rejects(slow, /timed out/);
  assert.equal(packets.at(-1).packet.method, "$/cancelRequest");
  answer(first, [{ label: "late" }]);
  const stale = start();
  doc.version++;
  answer(packets.at(-1), [{ label: "stale" }]);
  assert.equal(await stale, undefined);
  const empty = start();
  assert.equal(delay, 180000);
  answer(packets.at(-1), []);
  assert.equal((await empty).items.length, 0);
  const live = start();
  answer(packets.at(-1), [{ label: "Member", insertText: "Member", kind: 10 }]);
  const result = await live;
  assert.equal(result.items[0].label, "Member");
  assert.equal(result.isIncomplete, true);
  assert.ok(trace.some((x) => x.includes("late reply")));
  assert.ok(trace.some((x) => x.includes("items=0")));
  assert.ok(trace.every((x) => !x.includes("Member") && !x.includes("別")));
  session.dispose();
});

test("Stop C# works during initialization and retry owns a fresh session", async () => {
  const { api, guest, hooks, packets } = harness();
  const send = guest.request;
  let owned;
  const assign = (session) => {
    owned = session;
  };
  const lines = [];
  let reached;
  const pending = new Promise((resolve) => {
    reached = resolve;
  });
  guest.request = async (request) => {
    if (request.packet?.method === "initialize") {
      reached(request);
      return;
    }
    return send(request);
  };
  const starting = api.languageSession(
    guest,
    "/demo/A.csproj",
    (line) => lines.push(line),
    assign,
  );
  const old = await pending;
  assert.ok(owned);
  owned.dispose();
  await starting;
  assert.equal(owned, undefined);
  assert.equal(packets.at(-1).action, "close");
  assert.equal(hooks.complete, undefined);
  guest.request = send;
  const fresh = await api.languageSession(
    guest,
    "/demo/A.csproj",
    (line) => lines.push(line),
    assign,
  );
  assert.equal(owned, fresh);
  hooks.event({ processId: old.processId, reason: "Tool exited: 1" });
  assert.equal(owned, fresh);
  assert.ok(hooks.complete);
  assert.ok(lines.some((line) => line.includes("stdin acknowledged")));
  fresh.dispose();
  assert.equal(owned, undefined);
});

test("workspace load coalesces only diagnostic pulls, discards closed files and matches progress tokens", async () => {
  const timers = new Map();
  let id = 0;
  const { guest, api, packets, hooks } = harness(
    {
      setTimeout(fn, ms) {
        timers.set(++id, { fn, ms });
        return id;
      },
      clearTimeout(id) {
        timers.delete(id);
      },
    },
    { diagnosticProvider: {} },
  );
  const session = await api.languageSession(guest, "/例/App.csproj");
  const progress = (kind, token) =>
    hooks.event({
      processId: packets[0].processId,
      packet: {
        method: "$/progress",
        params: {
          token,
          value: { kind, title: "Loading workspace folder /例" },
        },
      },
    });
  const doc = (name) => ({
    uri: { scheme: "wlc", path: "/例/" + name + ".cs" },
    version: 1,
    getText: () => "",
  });
  const a = doc("A"),
    b = doc("B");
  hooks.open(a);
  hooks.open(b);
  progress("begin", 0);
  a.version++;
  const point = { line: 0, character: 0 };
  hooks.change({
    document: a,
    contentChanges: [{ range: { start: point, end: point }, text: "X" }],
  });
  hooks.close(b);
  progress("end", 1);
  assert.ok(packets.some((p) => p.packet?.method === "textDocument/didChange"));
  assert.deepEqual(
    [...timers.values()].map((t) => t.ms),
    [600000],
  );
  progress("end", 0);
  assert.deepEqual(
    [...timers.values()].map((t) => t.ms),
    [400],
  );
  for (const [key, timer] of [...timers]) {
    timers.delete(key);
    timer.fn();
  }
  assert.equal(packets.at(-1).packet.method, "textDocument/diagnostic");
  assert.match(packets.at(-1).packet.params.textDocument.uri, /A\.cs$/);
  session.dispose();
  assert.equal(timers.size, 0);
});
