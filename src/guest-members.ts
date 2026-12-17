import * as v from "vscode";
import type { DebianTerminal } from "./browser.js";

export type Graph = {
  projects: { sources: string[]; path: string }[];
  count: number;
};
const config =
  /\.(csproj|props|targets|slnx?|dll|config|editorconfig|rsp)$|\/(global|project\.assets|packages\.lock)\.json$/i;
const local = (u: v.Uri) =>
  u.scheme === "wlc" && !u.authority && !u.query && !u.fragment;
type Query = {
  id: number;
  version: number;
  resolve: (x: v.CompletionItem[]) => void;
  payload: object;
  time: number;
};

export function browserMembers(
  context: v.ExtensionContext,
  guest: DebianTerminal,
  project: { path: string; framework?: string },
  trace: (s: string) => void,
) {
  if (
    !v.workspace.isTrusted ||
    project.framework !== "net10.0" ||
    !project.path.endsWith(".csproj")
  )
    throw Error("Select a trusted net10.0 .csproj in Manage Guest .NET.");
  if (
    v.workspace.textDocuments.some(
      (d) => local(d.uri) && config.test(d.uri.path) && d.isDirty,
    )
  )
    throw Error("Save project settings first.");
  const abort = new AbortController(),
    all: v.Disposable[] = [];
  let worker: Worker | undefined,
    closed = false,
    revision = 0,
    sequence = 0;
  let current: Query | undefined,
    waiting: Query | undefined,
    timer: ReturnType<typeof setTimeout> | undefined;
  const paths = new Set<string>(),
    changed = new Set<string>();
  function invalidate() {
    revision++;
    current?.resolve([]);
    waiting?.resolve([]);
    waiting = undefined;
  }
  function dispose() {
    if (closed) return;
    closed = true;
    abort.abort();
    clearTimeout(timer);
    invalidate();
    worker?.terminate();
    for (const x of all) x.dispose();
  }
  function stale(reason: string) {
    if (closed) return;
    trace("Browser C# stopped: " + reason);
    dispose();
    void v.window.showWarningMessage(
      "Browser completion stopped (" +
        reason +
        "). Save changes, restore if needed and restart Browser C# members from Manage Guest .NET.",
    );
  }
  function send(q: Query) {
    current = q;
    timer = setTimeout(() => stale("lookup timed out"), 60000);
    worker!.postMessage(q.payload);
  }
  function register() {
    all.push(
      v.languages.registerCompletionItemProvider(
        { scheme: "wlc", pattern: "**/*.cs" },
        {
          provideCompletionItems(doc, pos, token) {
            if (
              closed ||
              !local(doc.uri) ||
              !paths.has(doc.uri.path) ||
              token.isCancellationRequested ||
              !pos.character
            )
              return;
            const buffers: Record<string, string> = Object.create(null);
            let total = 0;
            for (const d of v.workspace.textDocuments) {
              if (!local(d.uri) || !paths.has(d.uri.path)) continue;
              const text = d.getText();
              if (text.length > 1048576 || (total += text.length) > 4194304) {
                stale("open sources exceed the buffer limit");
                return;
              }
              buffers[d.uri.path] = text;
            }
            const id = ++sequence,
              version = revision;
            return new Promise<v.CompletionItem[]>((resolve) => {
              let done = false;
              const cancel = token.onCancellationRequested(() => {
                if (waiting?.id === id) waiting = undefined;
                finish([]);
              });
              function finish(items: v.CompletionItem[]) {
                if (done) return;
                done = true;
                cancel.dispose();
                resolve(
                  !closed &&
                    !token.isCancellationRequested &&
                    id === sequence &&
                    version === revision
                    ? items
                    : [],
                );
              }
              const q = {
                id,
                version,
                resolve: finish,
                payload: {
                  id,
                  path: doc.uri.path,
                  offset: doc.offsetAt(pos),
                  buffers,
                },
                time: Date.now(),
              };
              if (current) {
                waiting?.resolve([]);
                waiting = q;
              } else send(q);
            });
          },
        },
        ".",
      ),
    );
  }
  async function start() {
    await v.window.withProgress(
      {
        location: v.ProgressLocation.Notification,
        cancellable: true,
        title: "Browser C# members",
      },
      async (progress, token) => {
        all.push(
          token.onCancellationRequested(dispose),
          guest.onDidClose(dispose),
        );
        const watch = v.workspace.createFileSystemWatcher(
          new v.RelativePattern(
            v.Uri.from({ scheme: "wlc", path: "/" }),
            "**/*",
          ),
        );
        all.push(watch);
        const shape = (u: v.Uri) => {
          if (local(u) && (config.test(u.path) || u.path.endsWith(".cs")))
            stale("project file added or removed");
        };
        // Subscribe before MSBuild can observe the first input. Until we know
        // the graph, any observed C# disk edit can invalidate its contents.
        let collecting = true;
        all.push(
          watch.onDidCreate(shape),
          watch.onDidDelete(shape),
          watch.onDidChange((u) => {
            if (!local(u)) return;
            if (config.test(u.path)) return stale("project inputs changed");
            if (collecting && u.path.endsWith(".cs"))
              return stale("source changed during preparation");
            if (!paths.has(u.path)) return;
            if (
              !v.workspace.textDocuments.some(
                (d) => local(d.uri) && d.uri.path === u.path,
              )
            )
              return stale("a closed source changed");
            changed.add(u.path);
            invalidate();
          }),
          v.workspace.onDidCloseTextDocument((d) => {
            if (!local(d.uri) || !paths.has(d.uri.path)) return;
            // VS Code can close and reopen an unchanged document when assigning
            // its language. Only a newer disk version invalidates the snapshot.
            if (changed.has(d.uri.path)) stale("a saved source was closed");
            else invalidate();
          }),
        );
        all.push(
          v.workspace.onDidSaveTextDocument((d) => {
            if (!local(d.uri)) return;
            if (config.test(d.uri.path)) return stale("project settings saved");
            if (!d.uri.path.endsWith(".cs")) return;
            if (collecting) return stale("source saved during preparation");
            changed.add(d.uri.path);
          }),
          v.workspace.onDidChangeTextDocument(({ document: d }) => {
            if (!local(d.uri)) return;
            if (config.test(d.uri.path)) stale("project settings changed");
            else if (d.uri.path.endsWith(".cs")) invalidate();
          }),
        );
        progress.report({ message: "Resolving Debug inputs in Debian…" });
        const t = Date.now();
        const { graph, bytes } = await guest.request(
          { op: "dotnet", action: "members", ...project },
          undefined,
          abort.signal,
        );
        if (closed) return;
        trace(
          "Browser C# MSBuild and transfer " +
            (Date.now() - t) +
            " ms, " +
            bytes.length +
            " bytes, " +
            graph.count +
            " references",
        );
        for (const p of graph.projects)
          for (const path of p.sources) paths.add(path);
        collecting = false;
        progress.report({ message: "Starting Roslyn in the browser…" });
        const url = v.Uri.joinPath(
          context.extensionUri,
          "out",
          "browser-web",
          "roslyn-worker.mjs",
        ).toString();
        const blob = URL.createObjectURL(
          new Blob(
            [
              "import(" +
                JSON.stringify(url) +
                ').catch(()=>postMessage({error:"Cannot load browser completion worker"}))',
            ],
            { type: "text/javascript" },
          ),
        );
        all.push({ dispose: () => URL.revokeObjectURL(blob) });
        const w = (worker = new Worker(blob)),
          boot = Date.now();
        await new Promise<void>((resolve, reject) => {
          function fail(reason: string) {
            if (closed) return;
            if (!loaded) reject(Error(reason));
            else void v.window.showErrorMessage(reason);
            dispose();
          }
          let loaded = false;
          timer = setTimeout(
            () =>
              fail(
                "Browser C# startup timed out. Check memory and extension assets.",
              ),
            120000,
          );
          abort.signal.addEventListener(
            "abort",
            () => reject(Error("Cancelled")),
            { once: true },
          );
          w.onerror = () =>
            fail("Browser C# Worker stopped. Restart Browser C# members.");
          w.onmessageerror = () => fail("Invalid browser completion response.");
          w.onmessage = ({ data: r }) => {
            if (closed) return;
            if (r.error) return fail(r.error);
            if (r.ready) {
              trace(
                "Browser C# runtime " +
                  (Date.now() - boot) +
                  " ms, reported transfer " +
                  r.size +
                  " bytes",
              );
              w.postMessage({ graph, bytes }, [bytes.buffer as ArrayBuffer]);
            } else if (r.loaded) {
              clearTimeout(timer);
              loaded = true;
              register();
              trace(
                "Browser C# metadata " +
                  r.ms +
                  " ms, " +
                  paths.size +
                  " sources",
              );
              v.window.setStatusBarMessage(
                "Browser C# members ready · " + paths.size + " files",
                7000,
              );
              resolve();
            } else if (current && current.id === r.id) {
              clearTimeout(timer);
              trace(
                "Browser C# members " +
                  (Date.now() - current.time) +
                  " ms, lookup " +
                  r.ms +
                  " ms, " +
                  r.items.length +
                  " candidates",
              );
              current.resolve(
                r.items.map(
                  (n: string) =>
                    new v.CompletionItem({
                      label: n,
                      description: "WLC Roslyn",
                    }),
                ),
              );
              current = undefined;
              const next = waiting;
              waiting = undefined;
              if (next && next.version === revision) send(next);
            }
          };
        });
      },
    );
  }
  return {
    dispose,
    start: async () => {
      try {
        await start();
      } catch (e) {
        if (!closed || !String(e).endsWith("Cancelled")) {
          dispose();
          throw e;
        }
      }
    },
  };
}
