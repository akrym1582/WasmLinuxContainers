import {
  createServer,
  type IncomingMessage,
  type ServerResponse,
} from "node:http";
import { stat } from "node:fs/promises";
import type { Socket } from "node:net";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import send from "send";

const host = "127.0.0.1";
export const browserWorkspacePort = 41724;
type Next = () => void;
type Middleware = (
  req: IncomingMessage,
  res: ServerResponse,
  next: Next,
) => void;

export async function startBrowserWorkspace(
  packageDirectory: string,
  options: { port?: number; allow?: string; lan?: string } = {},
) {
  const root = join(packageDirectory, "out", "browser-web");
  const required = ["index.html", "debian.erofs", "runtime/web.mjs"];
  if (
    !(
      await Promise.all(
        required.map(async (path) => {
          return !!(await stat(join(root, path)).catch(() => null))?.isFile();
        }),
      )
    ).every(Boolean)
  )
    throw new Error(
      "ブラウザワークスペース同梱版の VSIX をインストールしてください。",
    );

  const relayUrl = pathToFileURL(
    join(packageDirectory, "out", "browser-relay", "server.mjs"),
  );
  const { relayPlugin } = await import(relayUrl.href);
  const { attachInbound } = await import(
    new URL("./inbound.mjs", relayUrl).href
  );
  const middleware: Middleware[] = [];
  const sockets = new Set<Socket>();
  let origin: URL;
  const server = createServer((req, res) => {
    const site = req.headers["sec-fetch-site"];
    if (
      req.socket.remoteAddress !== host ||
      req.headers.host !== origin?.host ||
      (req.headers.origin && req.headers.origin !== origin.origin) ||
      (site && site !== "same-origin" && site !== "none")
    ) {
      res.writeHead(403).end();
      return;
    }
    if (req.method !== "GET" && req.method !== "HEAD") {
      res.writeHead(405, { Allow: "GET, HEAD" }).end();
      return;
    }
    res.setHeader("Cross-Origin-Opener-Policy", "same-origin");
    res.setHeader("Cross-Origin-Embedder-Policy", "require-corp");
    res.setHeader("Cross-Origin-Resource-Policy", "same-origin");
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Cache-Control", "no-store");
    if (req.url === "/__wlc/inbound-enabled") {
      res.writeHead(204).end();
      return;
    }
    let index = 0;
    const next = () => {
      const handler = middleware[index++];
      if (handler) handler(req, res, next);
      else {
        const path = req.url?.split("?", 1)[0] ?? "/";
        if (!path.startsWith("/") || path.startsWith("//")) {
          res.writeHead(400).end();
          return;
        }
        const stream = send(req, path, {
          root,
          dotfiles: "deny",
          cacheControl: false,
          lastModified: false,
          etag: false,
        });
        stream.on("directory", () => res.writeHead(404).end());
        stream.on("error", (error) => {
          if (res.headersSent) res.destroy();
          else res.writeHead(error.statusCode ?? 500).end();
        });
        stream.pipe(res);
      }
    };
    next();
  });
  server.on("connection", (socket: Socket) => {
    sockets.add(socket);
    socket.once("close", () => sockets.delete(socket));
  });

  relayPlugin(options.allow, { lan: options.lan }).configurePreviewServer({
    config: { preview: { host } },
    httpServer: server,
    middlewares: { use: (handler: Middleware) => middleware.push(handler) },
  });
  const closeInbound = attachInbound(server, () => origin?.origin);
  server.on("upgrade", (req, socket) => {
    if (req.url?.startsWith("/__wlc/inbound/")) return;
    if (!middleware.length || !req.url?.startsWith("/__wlc/wisp/"))
      socket.destroy();
  });

  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(options.port ?? browserWorkspacePort, host, () => {
      server.off("error", reject);
      const address = server.address();
      if (!address || typeof address === "string") {
        server.close();
        reject(new Error("Could not bind browser workspace"));
        return;
      }
      origin = new URL(`http://${host}:${address.port}/`);
      resolve();
    });
  });
  return {
    url: origin!.href,
    dispose() {
      closeInbound();
      server.close();
      for (const socket of sockets) socket.destroy();
    },
  };
}
