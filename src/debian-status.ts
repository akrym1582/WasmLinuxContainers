import * as v from "vscode";

export type Phase =
  | "Starting"
  | "Terminal started"
  | "Connected"
  | "Stopping"
  | "Stopped"
  | "Failed";
export function debianStatus(context: v.ExtensionContext, desktop: boolean) {
  const item = v.window.createStatusBarItem(v.StatusBarAlignment.Left, 30);
  item.name = "Debian session";
  item.command = "wasmLinuxContainers.session";
  const ja = v.env.language === "ja";
  const options = ja ? "起動オプション…" : "Debian Launch Options…";
  const offline =
    desktop && context.extension.packageJSON.wlcOfflineTarget !== undefined;
  async function pick(title: string, actions: string[][]) {
    const choice = await v.window.showQuickPick(
      actions.map(([label, id]) => ({ label, id })),
      { title },
    );
    if (choice && v.workspace.isTrusted)
      await v.commands.executeCommand("wasmLinuxContainers." + choice.id);
  }
  context.subscriptions.push(
    v.commands.registerCommand("wasmLinuxContainers.launchOptions", () => {
      if (!v.workspace.isTrusted) return;
      return pick(
        options,
        desktop
          ? [
              [
                ja
                  ? "一時利用・読み取り専用 (Start Linux)"
                  : "Start Linux — temporary, read-only",
                "start",
              ],
              [
                ja
                  ? "共有権限と一時・永続の選択 (Choose Options)"
                  : "Start Linux (Choose Options) — access and persistence",
                "startWithOptions",
              ],
              ...(offline
                ? []
                : [
                    ["Start Linux with Docker", "startDocker"],
                    ["Start Linux with Dev Container", "startDevContainer"],
                  ]),
            ]
          : [
              [
                ja ? "端末のみ (Start Linux)" : "Terminal only (Start Linux)",
                "start",
              ],
              ["Open Debian Folder", "openFiles"],
            ],
      );
    }),
    item,
    v.commands.registerCommand(item.command, () =>
      pick(item.text, [
        ["Open in Debian / Show Terminal", "openInDebian"],
        ["Stop", "stop"],
        ["Show Log", "showLog"],
        [options, "launchOptions"],
        ...(desktop
          ? [["Forget this folder’s /work permission", "forgetPermission"]]
          : []),
      ]),
    ),
  );
  function update(phase: Phase) {
    const icon =
      phase === "Failed"
        ? "warning"
        : phase === "Stopped"
          ? "circle-outline"
          : phase === "Connected" || phase === "Terminal started"
            ? "terminal"
            : "sync~spin";
    item.text = "$(" + icon + ") Debian: " + phase;
    item.tooltip = desktop
      ? "Local Debian terminal · reconnect, stop, logs and folder options"
      : "Browser Debian · reconnect, stop, logs and launch options";
    item.show();
  }
  update("Stopped");
  return update;
}
