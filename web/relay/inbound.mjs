import { randomUUID } from "node:crypto";
import { Agent, createServer, request } from "node:http";
import { Duplex } from "node:stream";
import { WebSocketServer } from "ws";

const host = "127.0.0.1";
const prefix = "/__wlc/inbound/";
const channelsPerPort = 16;
const maxPorts = 4;
const maxTotalChannels = 48;
const maxTotalSockets = 48;
const maxIssuedPorts = 1024;

export function attachInbound(workspace, getOrigin) {
  const wsServer = new WebSocketServer({
    noServer: true,
    maxPayload: 256 * 1024,
  });
  const sessions = new Set();
  const pending = new Map();
  const issuedPorts = new Set();
  let totalSockets = 0;
  let totalChannels = 0;

  function upgrade(req, socket, head) {
    const path = req.url;
    if (!path?.startsWith(prefix)) return;
    const origin = getOrigin();
    if (
      !origin ||
      req.socket.remoteAddress !== host ||
      req.headers.host !== new URL(origin).host ||
      req.headers.origin !== origin
    ) {
      socket.destroy();
      return;
    }
    const token = path.slice(prefix.length);
    if (token === "control" && sessions.size < maxPorts) {
      wsServer.handleUpgrade(req, socket, head, start);
      return;
    }
    const accept = pending.get(token);
    if (!accept) socket.destroy();
    else {
      pending.delete(token);
      wsServer.handleUpgrade(req, socket, head, accept);
    }
  }
  workspace.on("upgrade", upgrade);

  function start(control) {
    const sockets = new Set();
    const channels = new Set();
    const waiting = new Set();
    let app, hostHeader;
    let closed = false;
    let answered = true;
    const heartbeat = setInterval(() => {
      if (!answered) {
        close();
        return;
      }
      answered = false;
      control.ping();
    }, 15_000).unref();
    control.on("pong", () => {
      answered = true;
    });
    const close = () => {
      if (closed) return;
      closed = true;
      clearInterval(heartbeat);
      sessions.delete(close);
      control.terminate();
      app?.close();
      for (const socket of sockets) socket.destroy();
      for (const channel of channels) channel.destroy();
      for (const cancel of waiting) cancel();
    };
    sessions.add(close);
    control.once("close", close);
    control.on("error", close);
    control.once("message", (raw, binary) => {
      if (
        binary ||
        !/^[1-9][0-9]{0,4}$/u.test(raw.toString()) ||
        Number(raw) > 65535
      ) {
        close();
        return;
      }
      app = createServer((req, res) => {
        if (!allowed(req)) return res.writeHead(403).end();
        const proxy = upstream(req);
        proxy.on("response", (remote) => {
          res.writeHead(remote.statusCode ?? 502, headers(remote.headers));
          remote.on("error", () => res.destroy());
          remote.pipe(res);
        });
        proxy.on("error", () => {
          if (!res.headersSent)
            res.writeHead(502).end("Guest port unavailable.");
          else res.destroy();
        });
        res.on("close", () => proxy.destroy());
        req.pipe(proxy);
      });
      app.on("connection", (socket) => {
        if (sockets.size >= channelsPerPort || totalSockets >= maxTotalSockets)
          return socket.destroy();
        sockets.add(socket);
        totalSockets++;
        socket.once("close", () => {
          if (sockets.delete(socket)) totalSockets--;
        });
      });
      app.on("upgrade", (req, socket, head) => {
        if (
          !allowed(req) ||
          req.headers.upgrade?.toLowerCase() !== "websocket"
        ) {
          socket.destroy();
          return;
        }
        const proxy = upstream(req, true);
        proxy.on("error", () => socket.destroy());
        proxy.on("response", (res) => {
          res.resume();
          socket.destroy();
        });
        proxy.on("upgrade", (res, guest, first) => {
          guest.on("error", () => socket.destroy());
          socket.on("error", () => guest.destroy());
          socket.on("close", () => guest.destroy());
          guest.on("close", () => socket.destroy());
          const safe = headers(res.headers, true);
          const lines = ["HTTP/1.1 101 Switching Protocols"];
          for (const [k, v] of Object.entries(safe)) lines.push(k + ": " + v);
          socket.write(lines.join("\r\n") + "\r\n\r\n");
          if (head.length) guest.write(head);
          if (first.length) socket.write(first);
          socket.pipe(guest).pipe(socket);
        });
        socket.once("close", () => {
          if (!proxy.upgradeOrConnect) proxy.destroy();
        });
        proxy.end();
      });
      app.on("error", close);
      bindUniquePort(0);
      function bindUniquePort(retries) {
        if (closed || retries >= 10 || issuedPorts.size >= maxIssuedPorts)
          return close();
        app.listen(0, host, () => {
          if (closed) return app.close();
          const assigned = app.address().port;
          // Never give a stopped URL a new guest target during this launcher lifetime.
          if (issuedPorts.has(assigned))
            return app.close(() => bindUniquePort(retries + 1));
          issuedPorts.add(assigned);
          hostHeader = host + ":" + assigned;
          control.send(JSON.stringify({ url: "http://" + hostHeader + "/" }));
        });
      }
    });
    const timer = setTimeout(() => close(), 5_000).unref();
    control.once("message", () => clearTimeout(timer));
    control.once("close", () => clearTimeout(timer));

    function allowed(req) {
      const origin = req.headers.origin;
      const site = req.headers["sec-fetch-site"];
      // The workspace link crosses origins by design. Permit only an
      // explicitly activated top-level GET, not a cross-origin subresource,
      // iframe, service worker, or state-changing request.
      const openFromWorkspace =
        site === "same-site" &&
        req.method === "GET" &&
        req.url === "/" &&
        req.headers["sec-fetch-mode"] === "navigate" &&
        req.headers["sec-fetch-dest"] === "document" &&
        req.headers["sec-fetch-user"] === "?1";
      return (
        req.socket.remoteAddress === host &&
        req.headers.host === hostHeader &&
        (!origin || origin === "http://" + hostHeader) &&
        (!site ||
          site === "same-origin" ||
          site === "none" ||
          openFromWorkspace) &&
        req.headers["sec-fetch-dest"] !== "serviceworker" &&
        req.url?.startsWith("/") &&
        !req.url.startsWith("//") &&
        req.method !== "CONNECT"
      );
    }

    function upstream(req, websocket = false) {
      const agent = new Agent();
      agent.createConnection = (_options, callback) => {
        const id = randomUUID();
        const cancel = () => finish(new Error("Guest connection unavailable"));
        const timeout = setTimeout(cancel, 7_000).unref();
        const finish = (error, channel) => {
          clearTimeout(timeout);
          pending.delete(id);
          const held = waiting.delete(cancel);
          if (held && !channel) totalChannels--;
          callback(error, channel);
        };
        if (
          closed ||
          waiting.size + channels.size >= channelsPerPort ||
          totalChannels >= maxTotalChannels
        ) {
          cancel();
          return;
        }
        waiting.add(cancel);
        totalChannels++;
        pending.set(id, (ws) => {
          const channel = bridge(ws);
          channels.add(channel);
          channel.once("close", () => {
            if (channels.delete(channel)) totalChannels--;
          });
          finish(null, channel);
        });
        control.send(JSON.stringify({ connect: id }), (error) => {
          if (error && waiting.has(cancel)) cancel();
        });
      };
      return request({
        agent,
        host,
        method: req.method,
        path: req.url,
        headers: { ...headers(req.headers, websocket), host: hostHeader },
      });
    }
  }

  return () => {
    workspace.off("upgrade", upgrade);
    for (const close of sessions) close();
    wsServer.close();
  };
}

function headers(values, websocket = false) {
  const connection = new Set(
    (values.connection ?? "")
      .toLowerCase()
      .split(",")
      .map((x) => x.trim()),
  );
  const blocked = new Set([
    "connection",
    "keep-alive",
    "proxy-authenticate",
    "proxy-authorization",
    "te",
    "trailer",
    "transfer-encoding",
    "upgrade",
    "cookie",
    "set-cookie",
    "service-worker-allowed",
    "clear-site-data",
  ]);
  return Object.fromEntries(
    Object.entries(values).filter(
      ([key]) =>
        (websocket && (key === "connection" || key === "upgrade")) ||
        (!blocked.has(key) && !connection.has(key)),
    ),
  );
}

function bridge(ws) {
  const socket = new Duplex({
    read() {
      ws.resume();
    },
    write(bytes, _encoding, callback) {
      ws.send(bytes, callback);
    },
    final(callback) {
      ws.send("eof", callback);
    },
    destroy(error, callback) {
      ws.terminate();
      callback(error);
    },
  });
  ws.on("message", (bytes, binary) => {
    if (binary) {
      if (!socket.push(bytes)) ws.pause();
    } else if (bytes.toString() === "eof") socket.push(null);
    else socket.destroy();
  });
  ws.on("error", (error) => socket.destroy(error));
  ws.once("close", () => socket.destroy());
  return socket;
}
