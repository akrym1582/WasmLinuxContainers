import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";

test("browser member requests drop stale responses, coalesce and stop on settings edits", async () => {
  const api = {},
    sent = [],
    disposable = { dispose() {} },
    event = () => disposable;
  let worker, provider, change, close, during, signal;
  const callbacks = {};
  const capture = (name) => (f) => {
    callbacks[name] = f;
    return disposable;
  };
  class Worker {
    constructor() {
      worker = {
        reply: (payload) => this.reply(payload),
        stopped: () => this.dead,
      };
      queueMicrotask(() => this.reply({ ready: true }));
    }
    reply(data) {
      this.onmessage({ data });
    }
    postMessage(q) {
      if (q.graph) queueMicrotask(() => this.reply({ loaded: true }));
      else sent.push(q);
    }
    terminate() {
      this.dead = true;
    }
  }
  const doc = {
    uri: { scheme: "wlc", path: "/App.cs" },
    getText: () => "App.",
    offsetAt: () => 4,
  };
  const workspace = {
    isTrusted: false,
    textDocuments: [doc],
    createFileSystemWatcher: () => ({
      ...disposable,
      onDidCreate: capture("Create"),
      onDidDelete: capture("Delete"),
      onDidChange: capture("Change"),
    }),
    onDidSaveTextDocument: capture("SaveTextDocument"),
    onDidChangeTextDocument: (f) => {
      change = f;
      return disposable;
    },
    onDidCloseTextDocument: (f) => {
      close = f;
      return disposable;
    },
  };
  const token = { onCancellationRequested: event };
  const vscode = {
    workspace,
    RelativePattern: class {},
    Uri: { from: (x) => x, joinPath: () => "https://localhost/test" },
    languages: {
      registerCompletionItemProvider(_, p) {
        provider = p;
        return disposable;
      },
    },
    CompletionItem: class {
      constructor(label) {
        this.label = label;
      }
    },
    ProgressLocation: { Notification: 1 },
    window: {
      showWarningMessage() {},
      setStatusBarMessage() {},
      withProgress: (_, f) => f({ report() {} }, token),
    },
  };
  runInNewContext(readFileSync("out/guest-members.js", "utf8"), {
    exports: api,
    require: () => vscode,
    URL,
    Blob,
    Worker,
    setTimeout,
    clearTimeout,
    AbortController,
  });
  const open = () =>
    api.browserMembers(
      {},
      {
        onDidClose: event,
        request: async (_, __, abort) => {
          signal = abort;
          during();
          return {
            graph: { projects: [{ sources: ["/App.cs"] }] },
            bytes: new Uint8Array(),
          };
        },
      },
      { path: "/App.csproj", framework: "net10.0" },
      () => {},
    );
  assert.throws(open, /trusted/);
  workspace.isTrusted = true;
  for (const edit of [
    () => callbacks.Change({ ...doc.uri, path: "/Directory.Build.props" }),
    () => callbacks.Change(doc.uri),
    () => callbacks.Create(doc.uri),
    () => callbacks.Delete(doc.uri),
    () => {
      callbacks.SaveTextDocument(doc);
      close(doc);
    },
  ]) {
    during = edit;
    await open().start();
    assert.ok(signal.aborted);
    assert.equal(worker, undefined);
    assert.equal(provider, undefined);
  }
  during = () => change({ document: doc });
  const session = open();
  await session.start();
  try {
    const query = () =>
      provider.provideCompletionItems(doc, { character: 4 }, token);
    close(doc);
    const first = query(),
      second = query(),
      third = query();
    assert.equal(sent.length, 1);
    worker.reply({ id: 1, items: ["old"] });
    assert.equal((await first).length, 0);
    assert.equal((await second).length, 0);
    assert.equal(sent[1].id, 3);
    worker.reply({ id: 3, items: ["fresh"] });
    const [item] = await third;
    assert.equal(item.label.label, "fresh");
    assert.equal(item.label.description, "WLC Roslyn");
    const edited = query();
    change({ document: doc });
    worker.reply({ id: 4, items: ["old"] });
    assert.equal((await edited).length, 0);
    change({
      document: { uri: { scheme: "wlc", path: "/Directory.Build.props" } },
    });
    assert.ok(worker.stopped());
    assert.equal(query(), undefined);
  } finally {
    session.dispose();
  }
});
