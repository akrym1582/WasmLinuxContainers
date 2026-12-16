import * as v from "vscode";
import { realpath } from "node:fs/promises";
import { availableParallelism } from "node:os";
import { allowed, Session } from "./session";
import {
  bundledRuntime,
  checkPort,
  launchArgs,
  ports,
  resources,
  runtime,
} from "./launch";
import { reserve, storageOutsideShare } from "./storage";
import { assetFor, ensureManagedNode } from "./managed-node";
import { dockerLaunchArgs } from "./docker";
import { offlineAssets } from "./offline";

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

  async function start(mode: "default" | "options" | "docker" | "project") {
    const projectMode = mode === "project";
    const docker = mode === "docker" || projectMode;
    if (!state.begin()) {
      state.terminal?.show();
      if (docker)
        void v.window.showInformationMessage(
          "起動中の Debian を sudo poweroff で終了してから Start Linux with Docker を実行してください。",
        );
      return;
    }
    let stage = "信頼済みのローカルフォルダーを1つ開いてください";
    let lease: Awaited<ReturnType<typeof reserve>> | undefined;
    try {
      const original = folder();
      const root = await realpath(original);
      const config = v.workspace.getConfiguration(key);
      const offlineTarget: unknown =
        context.extension.packageJSON.wlcOfflineTarget;
      const offline = offlineTarget !== undefined;
      if (offline && docker) {
        void v.window.showInformationMessage(
          "オフライン版は Docker の初回セットアップに対応しません。",
        );
        return;
      }
      stage =
        "CPU またはメモリの設定を確認してください。cpus は 1〜8、memoryMiB は 512〜4096（256 MiB 刻み）です";
      const allocation = resources(
        config.get("cpus", 1),
        config.get("memoryMiB", 2048),
      );
      const memoryMiB = docker
        ? Math.max(2048, allocation.memoryMiB)
        : allocation.memoryMiB;
      log.appendLine(`Debian: ${allocation.cpus} vCPU / ${memoryMiB} MiB`);
      if (allocation.cpus > availableParallelism())
        log.appendLine(
          "ホストで利用できる論理 CPU より多くの vCPU を指定しています。処理が遅くなることがあります",
        );
      stage = "forwards の形式、重複、ポート使用状況を確認してください";
      const list = projectMode ? [] : ports(config.get("forwards", []));
      for (const pair of list) await checkPort(pair);
      let write = false;
      let persistent = docker;
      let project: { config: string; write: boolean } | undefined;
      if (projectMode) {
        stage = "Dev Container: ワークスペース設定を確認できませんでした";
        await storageOutsideShare(context.extensionPath, root);
        const { readProjectPlan } = await import("./project-plan.mjs");
        const plan = await readProjectPlan(root);
        const readOnly = "読み取り専用で起動";
        const readWrite = "読み書きを許可して起動";
        const choice = await v.window.showWarningMessage(
          "このプロジェクトのコンテナイメージを取得して実行しますか？",
          {
            modal: true,
            detail:
              "イメージ: " +
              plan.image +
              "\n共有元: " +
              root +
              "\n作業フォルダー: " +
              plan.workspaceFolder +
              (plan.forwardPorts.length
                ? "\nローカル転送: " + plan.forwardPorts[0]
                : "") +
              "\n信頼できるプロジェクトとイメージにだけ許可してください。",
          },
          readOnly,
          readWrite,
        );
        if (!choice) return;
        write = choice === readWrite;
        project = { config: JSON.stringify(plan), write };
      }
      if (mode === "options") {
        const mode = await v.window.showQuickPick(
          ["読み取り専用", "読み書き"],
          {
            title: "/work — " + root,
          },
        );
        if (!mode) return;
        write = mode === "読み書き";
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
        persistent = storage.startsWith("永続");
      }
      const override = config.get<string>("nodePath", "");
      const base = context.globalStorageUri.fsPath;
      if (!offline && !override) {
        stage = "共有パスまたは保存先を確認してください";
        await storageOutsideShare(base, root);
      }
      let bundled: Awaited<ReturnType<typeof bundledRuntime>> | undefined;
      let nodePath = override;
      let source = "nodePath";
      let offlineDistro: string | undefined;
      if (offline) {
        stage = "オフライン版の同梱ファイルを検証できませんでした";
        await storageOutsideShare(context.extensionPath, root);
        const assets = await offlineAssets(
          context.extensionPath,
          offlineTarget,
        );
        nodePath = assets.node;
        offlineDistro = assets.distro;
        source = "オフライン同梱";
      } else if (!override && !docker) {
        stage =
          "Start Linux には JSPI が動作する VS Code 内蔵 Node.js 24.20 以上が必要です。VS Code を更新してください。";
        bundled = await bundledRuntime(context.extensionPath);
        source = "VS Code 内蔵";
      } else if (!override && docker) {
        stage = "専用 Node.js を準備できませんでした";
        const asset = assetFor(process.platform, process.arch);
        const managed = await v.window.withProgress(
          {
            location: v.ProgressLocation.Notification,
            title:
              "Wasm Linux Containers: Node.js を準備中（初回は nodejs.org から取得）",
            cancellable: true,
          },
          async (_progress, token) => {
            const cancel = new AbortController();
            const subscription = token.onCancellationRequested(() =>
              cancel.abort(),
            );
            if (token.isCancellationRequested) cancel.abort();
            try {
              return await ensureManagedNode(base, asset, cancel.signal);
            } catch (error) {
              if (cancel.signal.aborted) return undefined;
              throw error;
            } finally {
              subscription.dispose();
            }
          },
        );
        if (!managed) return;
        nodePath = managed.path;
        source = managed.cached ? "専用・キャッシュ" : "専用・初回取得";
      }
      stage =
        "Node.js 24.20 以上と JSPI を確認してください。設定 nodePath で絶対パスを指定できます";
      const node = bundled ?? (await runtime(nodePath, context.extensionPath));
      log.appendLine(
        "Node " +
          node.version +
          " (" +
          source +
          ") / unkernel 0.3.0-261211-8c60aa6",
      );
      stage =
        "共有パスまたは保存先を確認してください。永続ディスクが使用中または終了状態不明の場合は再利用できません";
      if (persistent)
        lease = await reserve(context.globalStorageUri.fsPath, root);
      if (folder() !== original || (await realpath(original)) !== root)
        throw Error("changed");
      const args =
        docker && lease
          ? dockerLaunchArgs(
              context.asAbsolutePath("out/docker-terminal.mjs"),
              root,
              lease.disk,
              list,
              allocation,
              project,
            )
          : launchArgs(
              context.asAbsolutePath("node_modules/unkernel/dist/cli.mjs"),
              root,
              write,
              list,
              lease?.disk,
              allocation,
              offlineDistro,
            );
      const term = v.window.createTerminal({
        name: projectMode
          ? "Debian ARM64 · Dev Container"
          : docker
            ? "Debian ARM64 · Docker"
            : "Debian ARM64 · " + (write ? "読み書き" : "読み取り専用"),
        shellPath: node.path,
        shellArgs: args,
        cwd: lease?.dir ?? context.extensionPath,
        isTransient: true,
        env: {
          NODE_OPTIONS: null,
          ...bundled?.env,
        },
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
    } catch (error) {
      if (!state.terminal) await lease?.release().catch(() => {});
      const detail =
        (stage === "専用 Node.js を準備できませんでした" ||
          stage === "オフライン版の同梱ファイルを検証できませんでした" ||
          stage.startsWith("Dev Container:")) &&
        error instanceof Error
          ? ": " + error.message
          : "";
      log.appendLine(stage + detail);
      void v.window.showErrorMessage(stage + detail);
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
  let browserStart: Promise<{ url: string; dispose(): void }> | undefined;
  let disposed = false;

  async function openBrowserWorkspace() {
    if (v.env.remoteName || v.env.uiKind !== v.UIKind.Desktop) {
      void v.window.showErrorMessage(
        "このコマンドはローカルのデスクトップ版 VS Code 用です。",
      );
      return;
    }
    browserStart ??= import("./browser-workspace.mjs").then(
      ({ startBrowserWorkspace }) =>
        startBrowserWorkspace(context.extensionPath, {
          allow: process.env.WLC_RELAY_ALLOW,
          lan: process.env.WLC_RELAY_LAN,
        }),
    );
    const pending = browserStart;
    try {
      const server = await pending;
      if (!disposed && !(await v.env.openExternal(v.Uri.parse(server.url)))) {
        void v.window.showErrorMessage(
          "ブラウザを開けませんでした。対応 Chromium で " +
            server.url +
            " を開いてください。",
        );
      }
    } catch (error) {
      if (browserStart === pending) browserStart = undefined;
      const detail = error instanceof Error ? error.message : String(error);
      log.appendLine("Browser Workspace: " + detail);
      void v.window.showErrorMessage(
        "ブラウザワークスペースを起動できませんでした: " + detail,
      );
    }
  }

  context.subscriptions.push(
    {
      dispose() {
        disposed = true;
        void browserStart?.then(
          (server) => server.dispose(),
          () => {},
        );
      },
    },
    log,
    register("openBrowserWorkspace", openBrowserWorkspace),
    register("start", () => start("default")),
    register("startWithOptions", () => start("options")),
    register("startDocker", () => start("docker")),
    register("startDevContainer", () => start("project")),
    register("stop", stop),
    register("showLog", () => log.show()),
  );
}
