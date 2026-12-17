import { browserMembers } from "./guest-members.js";
import * as v from "vscode";
import type { DebianTerminal } from "./browser.js";
import { problem } from "./tool-path.js";
import { languageSession, registerDebugger } from "./guest-csharp.js";

type Project = { path: string; framework?: string; locked: boolean };
export function registerDotnet(
  context: v.ExtensionContext,
  start: () => DebianTerminal,
  upload: (guest: DebianTerminal, kind: string) => Promise<void>,
) {
  if (!v.languages || !v.debug) return;
  const output = v.window.createOutputChannel("Guest .NET");
  const trace = (line: string) =>
    output.appendLine(new Date().toISOString() + " " + line);
  const diagnostics = v.languages.createDiagnosticCollection("Guest build");
  let members: v.Disposable | undefined;
  function stopMembers() {
    members?.dispose();
    members = undefined;
  }
  let language: v.Disposable | undefined;
  async function startLanguage(guest: DebianTerminal, path: string) {
    language?.dispose();
    await languageSession(guest, path, trace, (session) => {
      language = session;
    });
  }
  let selected = context.workspaceState.get<string>("guestProject");
  const choose = async (
    guest: DebianTerminal,
    change = false,
  ): Promise<Project | undefined> => {
    const scan = Date.now();
    const { paths } = await guest.request({ op: "dotnet", action: "scan" });
    trace("project scan " + (Date.now() - scan) + " ms");
    const candidates = paths.filter((p) => /\.(csproj|slnx?)$/.test(p));
    if (!candidates.length)
      throw Error("No C# project or solution under ~/workspace");
    const path =
      !change && selected && candidates.includes(selected)
        ? selected
        : await v.window.showQuickPick(candidates, {
            title: "Select Debian project or solution",
          });
    if (!path) return;
    const inspect = Date.now();
    const { frameworks } = await guest.request({
      op: "dotnet",
      action: "inspect",
      path,
    });
    trace("project inspection " + (Date.now() - inspect) + " ms");
    const key = "framework:" + path;
    let framework = context.workspaceState.get<string>(key);
    if (change || !framework || !frameworks.includes(framework)) {
      framework =
        frameworks.length > 1
          ? await v.window.showQuickPick(frameworks, {
              title: "Target framework",
            })
          : frameworks[0];
      if (frameworks.length && !framework) return;
      await context.workspaceState.update(key, framework);
    }
    selected = path;
    await context.workspaceState.update("guestProject", path);
    const folder = path.slice(0, path.lastIndexOf("/") + 1);
    const locked = paths.some(
      (p) => p.startsWith(folder) && p.endsWith("/packages.lock.json"),
    );
    output.appendLine(
      [
        path,
        framework,
        ...paths.filter(
          (p) =>
            p.endsWith("/global.json") && folder.startsWith(p.slice(0, -11)),
        ),
      ]
        .filter(Boolean)
        .join(" "),
    );
    return { path, framework, locked };
  };
  async function execute(
    guest: DebianTerminal,
    action: string,
    args: object = {},
  ) {
    return v.window.withProgress(
      {
        location: v.ProgressLocation.Notification,
        title: "Debian .NET · " + action,
        cancellable: true,
      },
      async (_, token) => {
        const controller = new AbortController(),
          subscription = token.onCancellationRequested(() =>
            controller.abort(),
          );
        try {
          trace(action + " started");
          const compile = ["restore", "build", "test"].includes(action);
          if (compile) diagnostics.clear();
          const r = await guest.request(
            { op: "dotnet", action, ...args },
            undefined,
            controller.signal,
          );
          if (r.content) {
            output.appendLine(r.content);
            output.show(true);
            if (compile) {
              const seen = new Set<string>();
              for (const line of r.content.split(/\r?\n/)) {
                const p = problem(line.trimStart());
                if (!p || seen.has(line)) continue;
                seen.add(line);
                const uri = v.Uri.from({ scheme: "wlc", path: p.path });
                const d = new v.Diagnostic(
                  new v.Range(p.line, p.column, p.line, p.column + 1),
                  p.message,
                  p.error
                    ? v.DiagnosticSeverity.Error
                    : v.DiagnosticSeverity.Warning,
                );
                diagnostics.set(uri, [...(diagnostics.get(uri) ?? []), d]);
              }
            }
          }
          if (r.code)
            throw Error(
              "Guest .NET " + action + " failed. See Guest .NET output.",
            );
          return r;
        } finally {
          trace(action + " ended");
          subscription.dispose();
        }
      },
    );
  }
  const confirm = async (path: string) =>
    (await v.window.showWarningMessage(
      "Allow trusted project code to run in Debian? " + path,
      { modal: true },
      "Continue",
    )) === "Continue";
  async function prepare(debug: boolean) {
    trace(debug ? "debug requested" : "run requested");
    const guest = start(),
      project = await choose(guest);
    if (!project) return;
    const existing = "Use existing Debug build";
    const choice = debug
      ? await v.window.showWarningMessage(
          "Allow trusted project code to run in Debian? " + project.path,
          {
            modal: true,
            detail:
              "Build first unless you know the existing DLL and PDB match the saved source. Existing builds may run outdated code.",
          },
          "Build and debug",
          existing,
        )
      : (await confirm(project.path))
        ? "Run"
        : undefined;
    if (!choice) return;
    if (!project.path.endsWith(".csproj"))
      throw Error("Select an executable .csproj first");
    const port = await v.window.showInputBox({
      prompt: "Guest loopback port",
      value: "5127",
      validateInput: (x) =>
        /^\d+$/.test(x) && +x >= 1024 && +x <= 65535
          ? null
          : "Choose 1024–65535",
    });
    if (!port) return;
    const service = await v.window.showInputBox({
      prompt: "Compose PostgreSQL service (blank for none)",
    });
    if (service === undefined) return;
    const folder = service
      ? await v.window.showInputBox({
          prompt: "Compose project under ~/workspace",
          value: project.path.split("/")[1],
        })
      : undefined;
    if (service && !folder) return;
    const dirty = () =>
      v.workspace.textDocuments.some(
        (d) => d.uri.scheme === "wlc" && d.isDirty,
      );
    if (dirty()) throw Error("Save Debian files before launch");
    trace("launch options accepted");
    await execute(guest, "stop");
    let builtTarget: string | undefined;
    if (choice === existing)
      trace("Using existing Debug binary by explicit request");
    else {
      const build = await execute(guest, "build", {
        ...project,
        forLaunch: true,
      });
      if (!build.dll) throw Error("Build did not report a Debug target");
      builtTarget = build.dll;
      trace("TargetPath returned by this build");
    }
    if (dirty()) throw Error("Save edits and rebuild");
    const result = await execute(guest, debug ? "target" : "run", {
      ...project,
      builtTarget,
      folder,
      service,
      port: Number(port),
    });
    if (dirty() && debug) throw Error("Save edits and rebuild");
    return {
      guest,
      trace,
      path: project.path,
      dll: result.dll,
      env: result.environment,
    };
  }
  const debugging = registerDebugger(context, () => prepare(true));
  context.subscriptions.push(
    output,
    diagnostics,
    {
      dispose() {
        stopMembers();
        language?.dispose();
      },
    },
    v.commands.registerCommand("wasmLinuxContainers.dotnet", async () => {
      const action = await v.window.showQuickPick(
        [
          "info",
          "Select project",
          "Import SDK",
          "Import ICU",
          "Import LS",
          "Import DBG",
          "Import NuGet",
          "Download SDK",
          "Download NuGet",
          "restore",
          "build",
          "test",
          "run",
          "stop",
          "Browser C# members (experimental)",
          "Start C#",
          "Stop C#",
          "Debug",
        ],
        { title: "Debian .NET · " + (selected ?? "select a trusted project") },
      );
      if (!action) return;
      if (action === "Stop C#") {
        stopMembers();
        language?.dispose();
        language = undefined;
        return;
      }
      const guest = start();
      if (action.startsWith("Import "))
        return upload(guest, action.slice(7).toLowerCase());
      if (action.startsWith("Download ")) {
        const kindOfFile = action.slice(9).toLowerCase();
        let packageId, version;
        if (kindOfFile === "nuget") {
          packageId = await v.window.showInputBox({
            prompt: "Public nuget.org package ID",
          });
          if (!packageId) return;
          version = await v.window.showInputBox({
            prompt: "Normalized package version",
          });
          if (!version) return;
        } else if (
          (
            await execute(guest, "info").catch(() => undefined)
          )?.content.includes("10.0.")
        )
          throw Error("SDK detected. Check Guest .NET output.");
        return execute(guest, "download", { kindOfFile, packageId, version });
      }
      if (["stop", "info"].includes(action)) return execute(guest, action);
      if (action === "Debug") return debugging.start();
      if (action === "run") {
        if (debugging.active()) throw Error("End debugging first");
        return prepare(false);
      }
      if (["Select project", "restore", "build", "Start C#"].includes(action))
        stopMembers();
      const project = await choose(guest, action === "Select project");
      if (
        !project ||
        action === "Select project" ||
        !(await confirm(project.path))
      )
        return;
      if (action.startsWith("Browser C#")) {
        stopMembers();
        language?.dispose();
        language = undefined;
        const session = browserMembers(context, guest, project, trace);
        members = session;
        await session.start();
        return;
      }
      if (action === "Start C#") {
        await startLanguage(guest, project.path);
        return;
      }
      await execute(guest, action, project);
      if (action === "restore" && language) {
        await startLanguage(guest, project.path);
      }
    }),
  );
}
