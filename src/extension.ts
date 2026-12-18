import { debianStatus } from "./debian-status";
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
import {
  DiskBusy,
  permissionKey,
  reserve,
  storageOutsideShare,
} from "./storage";
import { dockerLaunchArgs } from "./docker";
import { WindowsTerminal } from "./windows-terminal";
import { combinedDistro, offlineAssets } from "./offline";

export function activate(context: v.ExtensionContext) {
  const key = "wasmLinuxContainers";
  const log = v.window.createOutputChannel("Wasm Linux Containers");
  const state = new Session();
  const status = debianStatus(context, true);
  let cancelled = false;
  let windowsTerminal: WindowsTerminal | undefined;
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

  const japanese = v.env.language === "ja";
  function locked(dir: string) {
    const message = japanese
      ? "Debian のディスクがロックされています。"
      : "The Debian disk is locked.";
    log.appendLine(message);
    const help = japanese
      ? "使用中の端末があれば sudo poweroff で停止してください。所有者が不明ならロックを残し、Debian の起動オプションから「一時利用・読み取り専用」を選んでください。全ウィンドウと該当プロセスの終了を確認し、data.img をバックアップした場合に限り、下記の空の active.lock ディレクトリだけを手動で取り除けます。data.img は削除しないでください。"
      : "If another terminal owns this disk, run sudo poweroff there. If unsure, keep the lock and choose Start Linux (temporary, read-only) in Debian Launch Options. Only after verifying all windows and guest processes have exited and backing up data.img, manually remove just the empty active.lock directory here. Never delete data.img.";
    void v.window.showErrorMessage(message, {
      modal: true,
      detail: help + "\n\n" + dir,
    });
  }

  async function start(
    mode: "open" | "default" | "options" | "docker" | "project",
  ) {
    const projectMode = mode === "project";
    const docker = mode === "docker" || projectMode;
    if (!state.begin()) {
      state.terminal?.show();
      if (docker)
        void v.window.showInformationMessage(
          "起動中の Debian を sudo poweroff で終了してから Debian の起動オプションで起動方法を選んでください。",
        );
      return;
    }
    cancelled = false;
    status("Starting");
    let failed = false;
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
      let grant: string | undefined;
      if (mode === "open") {
        stage = "Cannot verify the trusted /work folder.";
        grant = await permissionKey(original, root);
        const saved = context.globalState.get<unknown>(grant);
        if (typeof saved === "boolean") write = saved;
        else {
          const readWrite = japanese ? "読み書きで開く" : "Open read/write";
          const readOnly = japanese ? "読み取り専用で開く" : "Open read-only";
          const choice = await v.window.showWarningMessage(
            japanese
              ? "Debian の /work で共有するフォルダーのアクセス権を選んでください。"
              : "How should Debian access this folder at /work?",
            {
              modal: true,
              detail:
                JSON.stringify(root) +
                (japanese
                  ? "\n読み書きで開くと、Debian からこの PC の元ファイルを変更・削除できます。選択はフォルダーごとに保存され、Debian メニューから取り消せます。\nゲストは一時利用です。ツールを残すには Debian の起動オプションから永続化を選んでください。"
                  : "\nOpening read/write lets Debian change or delete the original files on this PC. Your choice is remembered for this folder. Forget it from the Debian menu.\nThe guest is temporary. To keep installed tools, select persistent storage via Debian Launch Options."),
            },
            readWrite,
            readOnly,
          );
          if (cancelled || (choice !== readWrite && choice !== readOnly))
            return;
          if (
            folder() !== original ||
            (await permissionKey(original, root)) !== grant
          )
            throw Error("changed");
          if (cancelled) return;
          write = choice === readWrite;
          await context.globalState.update(grant, write);
        }
      }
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
      if (!offline && !override) {
        stage = "共有パスまたは保存先を確認してください";
        await storageOutsideShare(context.globalStorageUri.fsPath, root);
      }
      let bundled: Awaited<ReturnType<typeof bundledRuntime>> | undefined;
      let nodePath = override;
      let source = "nodePath";
      let distro: string | undefined;
      if (offline) {
        stage = "オフライン版の同梱ファイルを検証できませんでした";
        await storageOutsideShare(context.extensionPath, root);
        const assets = await offlineAssets(
          context.extensionPath,
          offlineTarget,
        );
        nodePath = assets.node;
        distro = assets.distro;
        source = "オフライン同梱";
      } else if (!override) {
        stage =
          "Start Linux には JSPI が動作する VS Code 内蔵 Node.js 24.20 以上が必要です。VS Code を更新してください。";
        bundled = await bundledRuntime(context.extensionPath);
        source = "VS Code 内蔵";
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
      if (!offline && context.extension.packageJSON.browser) {
        stage = "共有パスまたは保存先を確認してください";
        await storageOutsideShare(context.extensionPath, root);
        stage =
          "同梱 Debian イメージを検証できませんでした。拡張機能を再インストールしてください。";
        distro = await combinedDistro(context.extensionPath);
        if (!distro) throw Error("Missing combined package metadata");
        log.appendLine("同梱 Debian イメージを検証しました");
      }
      stage =
        "共有パスまたは保存先を確認してください。永続ディスクが使用中または終了状態不明の場合は再利用できません";
      if (cancelled) return;
      if (persistent)
        lease = await reserve(context.globalStorageUri.fsPath, root);
      if (
        (await realpath(original)) !== root ||
        (grant && (await permissionKey(original, root)) !== grant) ||
        folder() !== original ||
        cancelled
      )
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
              distro ? { path: distro, offline } : undefined,
            );
      const name = projectMode
        ? "Debian ARM64 · Dev Container"
        : docker
          ? "Debian ARM64 · Docker"
          : "Debian ARM64 · " +
            (mode === "open"
              ? japanese
                ? "一時利用 · "
                : "Temporary · "
              : "") +
            (write ? "読み書き" : "読み取り専用");
      const cwd = lease?.dir ?? context.extensionPath;
      const pty =
        bundled && process.platform === "win32"
          ? new WindowsTerminal(
              node.path,
              args,
              cwd,
              bundled.env,
              docker,
              log,
              () => {
                if (state.terminal === term) status("Terminal started");
              },
            )
          : undefined;
      const term: v.Terminal = pty
        ? v.window.createTerminal({ name, pty, isTransient: true })
        : v.window.createTerminal({
            name,
            shellPath: node.path,
            shellArgs: args,
            cwd,
            isTransient: true,
            env: { NODE_OPTIONS: null, ...bundled?.env },
          });
      windowsTerminal = pty;
      state.terminal = term;
      if (!pty)
        void term.processId.then(
          (pid) => {
            if (state.terminal === term)
              status(pid ? "Terminal started" : "Failed");
          },
          () => {
            if (state.terminal === term) status("Failed");
          },
        );
      const close = v.window.onDidCloseTerminal(async (closed) => {
        if (closed !== term) return;
        close.dispose();
        windowsTerminal = undefined;
        state.terminal = undefined;
        const exit = term.exitStatus;
        log.appendLine("終了 " + (exit?.code ?? "不明"));
        if (!lease) {
          status(exit?.code === 0 ? "Stopped" : "Failed");
          if (pty && exit?.code)
            void v.window.showErrorMessage(
              "Debian が異常終了しました。Wasm Linux Containers の出力を確認してください。",
            );
          return;
        }
        if (
          pty
            ? pty.cleanExit
            : exit?.reason === v.TerminalExitReason.Process && exit.code === 0
        ) {
          try {
            state.starting = true;
            status("Stopping");
            await lease.release();
            status("Stopped");
            state.starting = false;
            return;
          } catch {
            log.appendLine("永続ディスクのロック解除に失敗");
          }
        }
        state.starting = false;
        status("Failed");
        locked(lease.dir);
      });
      context.subscriptions.push(close);
      log.appendLine("端末を作成。Debian のプロンプトを確認してください");
      term.show();
      if (mode === "options" && persistent)
        void v.window.showInformationMessage(
          japanese
            ? "ウィンドウを閉じる・再読み込みする前に Debian で sudo poweroff を実行し、Stopped を待ってください。中断するとディスクがロックされます。"
            : "Before closing or reloading this window, run sudo poweroff in Debian and wait for Stopped. Interrupting the guest can lock its disk.",
        );
    } catch (error) {
      if (!state.terminal) await lease?.release().catch(() => {});
      if (cancelled) return;
      failed = true;
      if (error instanceof DiskBusy) return locked(error.dir);
      const detail =
        (stage === "オフライン版の同梱ファイルを検証できませんでした" ||
          stage.startsWith("Dev Container:")) &&
        error instanceof Error
          ? ": " + error.message
          : "";
      log.appendLine(stage + detail);
      void v.window.showErrorMessage(stage + detail);
    } finally {
      if (!state.terminal) status(failed ? "Failed" : "Stopped");
      state.starting = false;
    }
  }
  async function stop() {
    const term = state.terminal;
    if (!term && state.starting) {
      cancelled = true;
      return;
    }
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
        windowsTerminal?.close();
        void browserStart?.then(
          (server) => server.dispose(),
          () => {},
        );
      },
    },
    log,
    register("openBrowserWorkspace", openBrowserWorkspace),
    register("openInDebian", () => start("open")),
    register("forgetPermission", async () => {
      if (state.starting || state.terminal)
        return v.window.showWarningMessage(
          "Stop Debian first. Existing sessions keep their mount until stopped.",
        );
      const original = folder();
      const root = await realpath(original);
      await context.globalState.update(
        await permissionKey(original, root),
        undefined,
      );
      void v.window.showInformationMessage(
        "Forgot /work permission for " + JSON.stringify(root),
      );
    }),
    register("start", () => start("default")),
    register("startWithOptions", () => start("options")),
    register("startDocker", () => start("docker")),
    register("startDevContainer", () => start("project")),
    register("stop", stop),
    register("showLog", () => log.show()),
  );
}
