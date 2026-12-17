// Dedicated .NET WASM context. No MSBuild, assembly loading from project
// inputs, analyzer discovery or project-specified network locations.
const now = () => Math.round(performance.now());
async function boot() {
  const { dotnet } = await import("./roslyn/dotnet.js");
  const runtime = await dotnet.create();
  const { Members } = await runtime.getAssemblyExports("BrowserMembers.dll");
  const size = performance
    .getEntriesByType("resource")
    .reduce((n, r) => n + r.encodedBodySize, 0);
  postMessage({ ready: true, size });
  return Members;
}
const runtime = boot();
runtime.catch(() =>
  postMessage({
    error:
      "Could not load the browser .NET runtime. Check the extension installation and browser storage.",
  }),
);
// Leave onmessage unset during import: the runtime uses it to detect pthreads.
self.addEventListener("message", async ({ data: q }) => {
  try {
    const api = await runtime,
      start = now();
    if (q.graph) {
      api.Start(JSON.stringify(q.graph), q.bytes);
      postMessage({ loaded: true, ms: now() - start });
    } else {
      const items = JSON.parse(
        api.Complete(q.path, q.offset, JSON.stringify(q.buffers)),
      );
      postMessage({ id: q.id, items, ms: now() - start });
    }
  } catch {
    postMessage({
      error:
        "Roslyn could not read this project. Check UTF-8 sources, restore and build, then restart browser completion.",
    });
  }
});
