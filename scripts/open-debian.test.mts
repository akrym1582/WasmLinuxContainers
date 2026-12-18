import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import {
  mkdtemp,
  mkdir,
  rm,
  realpath,
  writeFile,
  readFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { runInNewContext } from "node:vm";

for (const language of ["en", "ja"]) {
  test(`desktop permission order, cancellation, reuse and revocation (${language})`, (t) =>
    exercise(t, language));
}

async function exercise(t, language) {
  const ja = language === "ja";
  const rw = ja ? "読み書きで開く" : "Open read/write";
  const ro = ja ? "読み取り専用で開く" : "Open read-only";
  const dir = await realpath(await mkdtemp(join(tmpdir(), "wlc-open-")));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const root = join(dir, "日本 語");
  await mkdir(root);
  const commands = {},
    memory = new Map(),
    terms = [],
    notices = [],
    errors = [],
    bar = { show() {} };
  let onClose,
    choice,
    requests = 0;
  const vscode = {
    env: { language },
    StatusBarAlignment: { Left: 1 },
    TerminalExitReason: { Process: 0 },
    workspace: {
      workspaceFolders: [{ uri: { scheme: "file", fsPath: root } }],
      isTrusted: true,
      getConfiguration: () => ({ get: (_, fallback) => fallback }),
    },
    commands: {
      registerCommand: (id, fn) => (commands[id.split(".").pop()] = fn),
    },
    window: {
      createOutputChannel: () => ({ appendLine() {} }),
      createStatusBarItem: () => bar,
      showQuickPick(items) {
        return items.find((item) => item.startsWith("永続")) ?? items[0];
      },
      showErrorMessage(_, options) {
        errors.push(options);
      },
      showInformationMessage(message) {
        notices.push(message);
      },
      showWarningMessage(title, options, ...actions) {
        assert.equal(options.modal, true);
        assert.match(title, ja ? /共有/ : /access/);
        assert.match(
          options.detail,
          ja ? /元ファイルを変更・削除/ : /change or delete the original files/,
        );
        assert.ok(options.detail.includes(JSON.stringify(root)));
        assert.deepEqual(actions, [rw, ro]);
        requests++;
        return choice;
      },
      createTerminal(options) {
        const term = {
          ...options,
          exitStatus: { code: 0, reason: 0 },
          processId: Promise.resolve(42),
          show() {},
        };
        terms.push(term);
        return term;
      },
      onDidCloseTerminal(fn) {
        onClose = fn;
        return { dispose() {} };
      },
    },
  };
  const load = createRequire(new URL("../out/extension.js", import.meta.url));
  const api = {};
  function run(file, exports) {
    runInNewContext(readFileSync(load.resolve(file), "utf8"), {
      exports,
      process: { platform: "linux" },
      require(id) {
        if (id === "vscode") return vscode;
        if (id === "./debian-status") return run(id, {});
        if (id === "./windows-terminal") return {};
        if (id === "./launch")
          return {
            ...load(id),
            bundledRuntime: async () => ({ path: "node" }),
          };
        return load(id);
      },
    });
    return exports;
  }
  run("./extension", api);
  api.activate({
    extensionPath: dir,
    extension: { packageJSON: {} },
    globalStorageUri: { fsPath: join(dir, "storage") },
    globalState: {
      get: (key) => memory.get(key),
      update: (key, value) => memory.set(key, value),
    },
    subscriptions: [],
    asAbsolutePath: (path) => join(dir, path),
  });
  await commands.openInDebian();
  assert.equal(terms.length, 0);
  assert.equal(memory.size, 0);
  assert.match(bar.text, /Stopped/);
  choice = "unexpected";
  await commands.openInDebian();
  assert.equal(terms.length, 0);
  assert.equal(memory.size, 0);
  choice = rw;
  await Promise.all([commands.openInDebian(), commands.openInDebian()]);
  await commands.openInDebian();
  assert.equal(terms.length, 1);
  assert.match(bar.text, /Terminal started/);
  assert.ok(terms[0].shellArgs.includes(root + ":/work"));
  assert.ok(!terms[0].shellArgs.includes("--data"));
  await onClose(terms[0]);
  vscode.workspace.isTrusted = false;
  await commands.openInDebian();
  assert.match(bar.text, /Failed/);
  assert.equal(terms.length, 1);
  vscode.workspace.isTrusted = true;
  await commands.openInDebian();
  assert.equal(requests, 3);
  assert.deepEqual([...memory.values()], [true]);
  assert.ok(terms[1].shellArgs.includes(root + ":/work"));
  await onClose(terms[1]);
  await commands.forgetPermission();
  choice = ro;
  await commands.openInDebian();
  assert.equal(requests, 4);
  assert.deepEqual([...memory.values()], [false]);
  choice = rw;
  assert.ok(terms[2].shellArgs.includes(root + ":/work:ro"));
  assert.ok(!terms[2].shellArgs.includes("--data"));
  await onClose(terms[2]);
  await commands.startWithOptions();
  const disk = join(terms[3].cwd, "data.img");
  assert.ok(terms[3].shellArgs.includes(disk));
  await writeFile(disk, "sentinel");
  assert.match(notices.at(-1), /sudo poweroff/);
  terms[3].exitStatus = undefined;
  await onClose(terms[3]);
  await commands.startWithOptions();
  assert.equal(terms.length, 4);
  assert.match(bar.text, /Failed/);
  assert.equal(errors.at(-1).modal, true);
  assert.ok(errors.at(-1).detail.includes(terms[3].cwd));
  assert.match(
    errors.at(-1).detail,
    ja ? /data.img は削除しない/ : /Never delete data.img/,
  );
  await commands.openInDebian();
  assert.equal(terms.length, 5);
  assert.ok(!terms[4].shellArgs.includes("--data"));
  assert.ok(terms[4].shellArgs.includes(root + ":/work:ro"));
  assert.equal(requests, 4);
  await onClose(terms[4]);
  await commands.startWithOptions();
  assert.equal(terms.length, 5);
  assert.match(bar.text, /Failed/);
  assert.equal(await readFile(disk, "utf8"), "sentinel");
}
