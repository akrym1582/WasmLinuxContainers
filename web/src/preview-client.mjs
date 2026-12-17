// Runs in the opaque, script-only child. The parent retains the VS Code API.
const origin = "http://127.0.0.1:" + window.guestPort;
const pending = new Map(),
  modules = new Map();
let next = 0;
const send = (data) => parent.postMessage(data, "*");
window.addEventListener("message", (event) => {
  if (event.source !== parent) return;
  const data = event.data;
  pending.get(data.id)?.(data);
});
function local(url, base = origin) {
  const parsed = new URL(url, base);
  if (parsed.origin !== origin)
    throw Error("Preview only permits its guest port");
  return parsed.pathname + parsed.search;
}
window.fetch = async (input, init) => {
  const request = new Request(
    typeof input === "string" ? new URL(input, origin) : input,
    init,
  );
  const path = local(request.url);
  const id = ++next,
    bytes = new Uint8Array(await request.arrayBuffer());
  request.signal.throwIfAborted();
  return new Promise((resolve, reject) => {
    const abort = () => {
      pending.delete(id);
      send({ kind: "abort", id });
      reject(request.signal.reason);
    };
    request.signal.addEventListener("abort", abort, { once: true });
    pending.set(id, (data) => {
      request.signal.removeEventListener("abort", abort);
      pending.delete(id);
      if (data.error) return reject(Error("Guest request failed"));
      resolve(
        new Response(
          [204, 205, 304].includes(data.status) || request.method === "HEAD"
            ? null
            : new Uint8Array(data.bytes),
          { status: data.status, headers: { "Content-Type": data.mime } },
        ),
      );
    });
    send({
      kind: "http",
      id,
      path,
      method: request.method,
      mime: request.headers.get("content-type"),
      bytes,
    });
  });
};
window.WebSocket = class extends EventTarget {
  static OPEN = 1;
  static CLOSED = 3;
  static CONNECTING = 0;
  static CLOSING = 2;
  readyState = 0;
  id = ++next;
  constructor(url, protocol) {
    super();
    this.url = url;
    if (protocol !== "vite-hmr" && protocol !== "vite-ping")
      throw Error("Only Vite HMR is supported");
    const target = new URL(url);
    pending.set(this.id, ({ event, text }) => {
      if (event === "open") this.readyState = 1;
      if (event === "close") {
        this.readyState = 3;
        pending.delete(this.id);
      }
      const e =
        event === "message"
          ? new MessageEvent(event, { data: text })
          : new Event(event);
      this.dispatchEvent(e);
      this["on" + event]?.(e);
    });
    send({ kind: "open", id: this.id, path: target.pathname + target.search });
  }
  send(text) {
    send({ kind: "send", id: this.id, text });
  }
  close() {
    send({ kind: "close", id: this.id });
  }
};

async function load(path, inline, parents = []) {
  if (parents.includes(path)) throw Error("Cyclic preview import: " + path);
  if (modules.has(path)) return modules.get(path);
  const promise = (async () => {
    const base = origin + path;
    let source = inline;
    if (source === undefined) {
      const r = await fetch(path);
      if (!r.ok) throw Error(path + " returned HTTP " + r.status);
      source = await r.text();
    }
    // Resolve static module dependencies before building the child blob.
    const pattern = /(\bfrom\s*|\bimport\s*)(["'])(\.{0,2}\/[^"'\n]+)\2/g;
    let result = "",
      at = 0;
    for (const match of source.matchAll(pattern)) {
      const dep = local(match[3], base);
      const url = await load(dep, undefined, [...parents, path]);
      result += source.slice(at, match.index) + match[1] + JSON.stringify(url);
      at = match.index + match[0].length;
    }
    result += source.slice(at);
    result =
      "const __wlcUrl=" +
      JSON.stringify(base) +
      ", __wlcImport=globalThis.wlcImport.bind(null,__wlcUrl);\n" +
      result
        .replaceAll("import.meta.url", "__wlcUrl")
        .replace(/\bimport\s*\(/g, "__wlcImport(");
    return URL.createObjectURL(new Blob([result], { type: "text/javascript" }));
  })();
  modules.set(path, promise);
  try {
    return await promise;
  } catch (e) {
    modules.delete(path);
    throw e;
  }
}
globalThis.wlcImport = async (base, url) =>
  import(await load(local(url, base)));
async function render() {
  const r = await fetch("/");
  if (!r.ok || !r.headers.get("content-type")?.startsWith("text/html"))
    throw Error("Expected guest HTML");
  const page = new DOMParser().parseFromString(await r.text(), "text/html");
  const scripts = [...page.querySelectorAll("script")];
  for (const s of scripts) s.remove();
  for (const tag of page.querySelectorAll("base,meta,iframe,object,embed"))
    tag.remove();
  for (const img of page.querySelectorAll("img[src],link[rel=stylesheet]")) {
    const attr = img.tagName === "IMG" ? "src" : "href";
    const asset = await fetch(img.getAttribute(attr));
    img.setAttribute(attr, URL.createObjectURL(await asset.blob()));
  }
  document.head.append(...page.head.childNodes);
  document.body.replaceChildren(...page.body.childNodes);
  for (const [i, s] of scripts.entries()) {
    if (s.type && s.type !== "module" && s.type !== "text/javascript") continue;
    const path = s.getAttribute("src");
    await import(
      await load(
        path ? local(path) : "/inline-" + i,
        path ? undefined : s.textContent,
      )
    );
  }
}
render().catch((error) => {
  const pre = document.createElement("pre");
  pre.textContent = error.message;
  document.body.prepend(pre);
});
