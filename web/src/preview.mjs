export const GUEST_PREVIEW_URL = "http://127.0.0.1:5173/";
export const MAX_PREVIEW_BYTES = 512 * 1024;

const allowed = new Set(
  "article aside blockquote br caption code dd details div dl dt em figcaption figure footer h1 h2 h3 h4 h5 h6 header hr li main mark ol p pre s section small span strong sub summary sup table tbody td th thead time tr ul".split(
    " ",
  ),
);
const voidTags = new Set(["br", "hr"]);

function escapeHtml(text) {
  return text.replace(
    /[&<>]/gu,
    (symbol) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" })[symbol],
  );
}

export function makePassivePreview(source) {
  // Template content is inert. Do not insert parsed guest nodes into either
  // document, including for sanitization. Construct a new HTML string from
  // text and fixed, attribute-free HTML tags only.
  const template = document.createElement("template");
  template.innerHTML = source;
  let remaining = 20_000;
  const writeChildren = (node, depth) => {
    if (depth > 64 || remaining <= 0) return "";
    let output = "";
    for (const child of node.childNodes) {
      if (remaining-- <= 0) break;
      if (child.nodeType === Node.TEXT_NODE) {
        output += escapeHtml(child.data);
      } else if (
        child.nodeType === Node.ELEMENT_NODE &&
        child.namespaceURI === "http://www.w3.org/1999/xhtml"
      ) {
        const tag = child.localName;
        if (tag === "a") {
          output += writeChildren(child, depth + 1); // readable, never clickable
        } else if (allowed.has(tag)) {
          output += voidTags.has(tag)
            ? `<${tag}>`
            : `<${tag}>${writeChildren(child, depth + 1)}</${tag}>`;
        }
      }
    }
    return output;
  };
  return `<!doctype html><meta charset="utf-8"><meta name="referrer" content="no-referrer"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; form-action 'none'; base-uri 'none'"><style>html{color:#1d1b32;background:#f7f5ff;font:16px/1.6 system-ui,sans-serif}body{max-width:78ch;margin:1.4rem auto;padding:0 1rem;overflow-wrap:anywhere}pre{white-space:pre-wrap}code{color:#5834a8}table{border-collapse:collapse}td,th{border:1px solid #888;padding:.3em}</style><body>${writeChildren(template.content, 0)}</body>`;
}

export async function readGuestPreview(vm, signal) {
  const response = await vm.fetch(GUEST_PREVIEW_URL, {
    signal,
    redirect: "error",
  });
  try {
    if (!response.ok)
      throw new Error(`Guest returned HTTP ${response.status}.`);
    if (
      !/^text\/html(?:\s*;|\s*$)/iu.test(
        response.headers.get("content-type") ?? "",
      )
    ) {
      throw new Error("Preview requires a text/html response.");
    }
    if (!response.body)
      throw new Error("The guest did not return an HTML body.");
    if (Number(response.headers.get("content-length")) > MAX_PREVIEW_BYTES) {
      throw new Error("Preview exceeds 512 KiB.");
    }
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let html = "";
    let read = 0;
    try {
      while (true) {
        signal.throwIfAborted();
        const { done, value } = await reader.read();
        if (done) return html + decoder.decode();
        read += value.byteLength;
        if (read > MAX_PREVIEW_BYTES)
          throw new Error("Preview exceeds 512 KiB.");
        html += decoder.decode(value, { stream: true });
      }
    } finally {
      void reader.cancel().catch(() => {});
      reader.releaseLock();
    }
  } finally {
    if (!response.bodyUsed) void response.body?.cancel().catch(() => {});
  }
}
