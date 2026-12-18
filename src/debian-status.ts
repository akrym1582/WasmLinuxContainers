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
  context.subscriptions.push(
    item,
    v.commands.registerCommand(item.command, async () => {
      const actions = [
        ["Open in Debian / Show Terminal", "openInDebian"],
        ["Stop", "stop"],
        ["Show Log", "showLog"],
        ...(desktop
          ? [
              ["Start Linux with Dev Container…", "startDevContainer"],
              ["Forget this folder’s /work permission", "forgetPermission"],
            ]
          : []),
      ];
      const choice = await v.window.showQuickPick(
        actions.map(([label, id]) => ({ label, id })),
        { title: item.text },
      );
      if (choice)
        await v.commands.executeCommand("wasmLinuxContainers." + choice.id);
    }),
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
      : "Browser Debian · reconnect, stop and logs";
    item.show();
  }
  update("Stopped");
  return update;
}
