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

function harness() {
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
      registerCompletionItemProvider: () => disposable,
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
      setTimeout,
      clearTimeout,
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
          packet: { id: packet.id, result: { capabilities: {} } },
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
