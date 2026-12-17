// Disposable sideload source for a trusted, extracted combined VSIX only.
import { readFileSync } from "node:fs";
import { createServer } from "node:https";
import { resolve } from "node:path";
import send from "send";
import { gzipSync } from "node:zlib";

const [directory, certificate, key] = process.argv.slice(2);
if (!directory || !certificate || !key)
  throw Error(
    "Expected extracted extension directory, localhost certificate and key",
  );
const root = resolve(directory);
const manifest = JSON.parse(
  readFileSync(resolve(root, "package.json"), "utf8"),
);
if (
  manifest.browser !== "./out/browser.js" ||
  manifest.name !== "wasm-linux-containers"
)
  throw Error("Expected the extension/ directory from the combined VSIX");

// Exercise a compressed full GET without changing the 206 probe.
const compressed = process.argv.includes("--gzip-image")
  ? gzipSync(readFileSync(resolve(root, "out/browser-web/debian.erofs")), {
      level: 1,
    })
  : undefined;

createServer(
  { cert: readFileSync(certificate), key: readFileSync(key) },
  (request, response) => {
    const origin = request.headers.origin;
    if (
      request.headers.host !== "localhost:5000" ||
      !origin ||
      !/^https:\/\/(?:vscode\.dev|v--[a-z0-9]+\.vscode-cdn\.net)$/u.test(
        origin,
      ) ||
      !["OPTIONS", "GET", "HEAD"].includes(request.method ?? "")
    ) {
      response.writeHead(403).end();
      return;
    }
    response.setHeader("Access-Control-Allow-Origin", origin);
    response.setHeader("Access-Control-Allow-Headers", "*");
    if (!process.argv.includes("--gallery-headers"))
      response.setHeader(
        "Access-Control-Expose-Headers",
        "Content-Range, Accept-Ranges, Content-Length",
      );
    response.setHeader("Cross-Origin-Resource-Policy", "cross-origin");
    response.setHeader("Cache-Control", "no-store");
    if (request.method === "OPTIONS") return response.writeHead(204).end();
    if (
      compressed &&
      request.url === "/out/browser-web/debian.erofs" &&
      !request.headers.range &&
      /\bgzip\b/u.test(request.headers["accept-encoding"] ?? "")
    ) {
      response.writeHead(200, {
        "Content-Type": "application/octet-stream",
        "Content-Encoding": "gzip",
        "Content-Length": compressed.length,
        Vary: "Accept-Encoding",
      });
      console.log("Serving compressed Debian image", compressed.length);
      response.end(compressed);
      return;
    }
    const stream = send(request, (request.url ?? "/").split("?")[0], {
      root,
      dotfiles: "deny",
    });
    stream.on("error", () => {
      if (response.headersSent) response.destroy();
      else response.writeHead(404).end();
    });
    stream.on("directory", () => response.writeHead(404).end());
    stream.pipe(response);
  },
).listen(5000, "127.0.0.1", () =>
  console.log(
    "Sideload https://localhost:5000 on vscode.dev. Stop with Ctrl+C.",
  ),
);
