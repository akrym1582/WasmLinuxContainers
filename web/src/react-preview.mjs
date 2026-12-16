function data(type, text) {
  const bytes = new TextEncoder().encode(text);
  let binary = "";
  for (let offset = 0; offset < bytes.length; offset += 8192)
    binary += String.fromCharCode(...bytes.subarray(offset, offset + 8192));
  return `data:${type};base64,${btoa(binary)}`;
}

export function makeReactPreview({ js, css }) {
  // Guest source is only placed into data resources, never interpolated as HTML.
  // The inner context has an opaque origin and cannot read workspace storage.
  // The outer context restricts child navigations to data: URLs.
  const policy =
    "default-src 'none'; script-src data:; style-src data: 'unsafe-inline'; img-src data:; font-src data:; base-uri 'none'; form-action 'none'";
  const html = `<!doctype html><meta charset="utf-8"><meta name="referrer" content="no-referrer"><meta http-equiv="Content-Security-Policy" content="${policy}"><link rel="stylesheet" href="${data("text/css", css)}"><div id="root"></div><script src="${data("text/javascript", js)}" defer></script>`;
  return `<!doctype html><meta charset="utf-8"><meta name="referrer" content="no-referrer"><meta http-equiv="Content-Security-Policy" content="${policy}; frame-src data:"><style>html,body,iframe{margin:0;width:100%;height:100%;border:0;display:block}</style><iframe title="React app" sandbox="allow-scripts" referrerpolicy="no-referrer" src="${data("text/html", html)}"></iframe>`;
}
