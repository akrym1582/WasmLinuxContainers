import * as v from "vscode";
import { realpath } from "node:fs/promises";
import { allowed, Session } from "./session";
import { checkPort, launchArgs, ports, runtime } from "./launch";
import { reserve } from "./storage";

export function activate(context: v.ExtensionContext) {
  const key = "wasmLinuxContainers";
  const log = v.window.createOutputChannel("Wasm Linux Containers");
  const state = new Session();
  const register = (id: string, fn: () => unknown) =>
    v.commands.registerCommand(key + "." + id, fn);
  const folder = () => {
    const roots = v.workspace.workspaceFolders ?? [];
    if (
      !allowed(
        v.workspace.isTrusted,
        v.env.remoteName,
        roots.map((f) => f.uri.scheme),
      )
    )
      throw Error("workspace");
    return roots[0].uri.fsPath;
  };

  async function start() {
    if (!state.begin()) {
      state.terminal?.show();
      return;
    }
    let stage = "信頼済みのローカルフォルダーを1つ開いてください";
    let lease: Awaited<ReturnType<typeof reserve>> | undefined;
    try {
      const original = folder();
      const root = await realpath(original);
      const config = v.workspace.getConfiguration(key);
      stage =
        "Node.js 24.20 以上と JSPI を確認してください。設定 nodePath で絶対パスを指定できます";
      const node = await runtime(
        config.get<string>("nodePath", ""),
        context.extensionPath,
      );
      log.appendLine(
        "Node " + node.version + " / unkernel 0.3.0-261211-8c60aa6",
      );
      stage = "forwards の形式、重複、ポート使用状況を確認してください";
      const list = ports(config.get("forwards", []));
      for (const pair of list) await checkPort(pair);
      const mode = await v.window.showQuickPick(["読み取り専用", "読み書き"], {
        title: "/work — " + root,
      });
      if (!mode) return;
      const write = mode === "読み書き";
      if (
        write &&
        (await v.window.showWarningMessage(
          "ゲストがファイルを変更・削除できます。",
          { modal: true, detail: root },
          "書き込みを許可",
        )) !== "書き込みを許可"
      )
        return;
      const storage = await v.window.showQuickPick(
        ["一時利用（終了時にゲストの変更を破棄）", "永続化（実験的・4 GiB）"],
        { title: "Debian の保存方法（共有ファイルは対象外）" },
      );
      if (!storage) return;
      stage =
        "共有パスまたは保存先を確認してください。永続ディスクが使用中または終了状態不明の場合は再利用できません";
      if (storage.startsWith("永続"))
        lease = await reserve(context.globalStorageUri.fsPath, root);
      if (folder() !== original || (await realpath(original)) !== root)
        throw Error("changed");
      const args = launchArgs(
        context.asAbsolutePath("node_modules/unkernel/dist/cli.mjs"),
        root,
        write,
        list,
        lease?.disk,
      );
      const term = v.window.createTerminal({
        name: "Debian ARM64 · " + mode,
        shellPath: node.path,
        shellArgs: args,
        cwd: lease?.dir ?? context.extensionPath,
        isTransient: true,
        env: { NODE_OPTIONS: null },
      });
      state.terminal = term;
      const close = v.window.onDidCloseTerminal(async (closed) => {
        if (closed !== term) return;
        close.dispose();
        state.terminal = undefined;
        const status = term.exitStatus;
        log.appendLine("終了 " + (status?.code ?? "不明"));
        if (!lease) return;
        if (
          status?.reason === v.TerminalExitReason.Process &&
          status.code === 0
        ) {
          try {
            await lease.release();
            return;
          } catch {
            log.appendLine("永続ディスクのロック解除に失敗");
          }
        }
        log.appendLine("永続ディスクのロックを保持");
        void v.window.showWarningMessage(
          "終了状態を確認できないため永続ディスクをロックしました。README を確認してください。",
        );
      });
      context.subscriptions.push(close);
      log.appendLine("端末を作成。Debian のプロンプトを確認してください");
      term.show();
    } catch {
      if (!state.terminal) await lease?.release().catch(() => {});
      log.appendLine(stage);
      void v.window.showErrorMessage(stage);
    } finally {
      state.starting = false;
    }
  }
  async function stop() {
    const term = state.terminal;
    if (!term)
      return v.window.showInformationMessage(
        state.starting
          ? "起動準備中です"
          : "このウィンドウで管理中の端末はありません",
      );
    term.show();
    if (
      (await v.window.showInformationMessage(
        "端末で sudo poweroff を実行してください。",
        "強制終了…",
      )) === "強制終了…" &&
      (await v.window.showWarningMessage(
        "未保存の変更を失い、ディスクが破損する可能性があります。",
        { modal: true },
        "強制終了",
      )) === "強制終了" &&
      state.terminal === term
    )
      term.dispose();
  }
  context.subscriptions.push(
    log,
    register("start", start),
    register("stop", stop),
    register("showLog", () => log.show()),
  );
}
