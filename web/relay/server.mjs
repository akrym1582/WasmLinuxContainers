import { randomBytes } from "node:crypto";
import { createConnection } from "node:net";
import { WebSocketServer } from "ws";
import {
  canonicalHost,
  destination,
  isLanAddress,
  lanEnabled,
  parseAllowList,
} from "./policy.mjs";

const CONNECT = 1,
  DATA = 2,
  CONTINUE = 3,
  CLOSE = 4;
const CREDIT = 16;
const MAX_STREAMS = 24;
const MAX_CLIENTS = 4;
const MAX_FRAME = 72 * 1024;
const MAX_BUFFER = 2 * 1024 * 1024;
const SESSION_MS = 4 * 60 * 60_000;
const metadataPath = "/__wlc/egress";
const prefix = "/__wlc/wisp/";

function packet(type, id, payload) {
  const header = Buffer.allocUnsafe(5);
  header[0] = type;
  header.writeUInt32LE(id, 1);
  return Buffer.concat([header, payload]);
}

function credits(n) {
  const buffer = Buffer.allocUnsafe(4);
  buffer.writeUInt32LE(n);
  return buffer;
}

function serveClient(ws, policy, onDenied) {
  const streams = new Map();
  let sent = 0;
  let abuse = 0;
  const lifetime = setTimeout(
    () => ws.close(1000, "Relay session expired"),
    SESSION_MS,
  );
  lifetime.unref();

  function send(type, id, data, callback) {
    if (ws.readyState !== 1) return;
    sent += data.length;
    if (sent > 4 * 1024 ** 3 || ws.bufferedAmount > 4 * MAX_BUFFER) {
      ws.close(1008, "Relay session limit");
      return;
    }
    ws.send(packet(type, id, data), callback);
  }

  function finish(id, code, notify = true) {
    const s = streams.get(id);
    if (!s) return;
    streams.delete(id);
    clearTimeout(s.connectTimer);
    s.socket?.destroy();
    if (notify) send(CLOSE, id, Buffer.from([code]));
  }

  function deny(id, code) {
    send(CLOSE, id, Buffer.from([code]));
    if (++abuse >= 128) ws.close(1008, "Too many rejected relay streams");
  }

  async function open(id, frame) {
    if (
      !id ||
      frame.length < 9 ||
      frame.length > 261 ||
      frame[5] !== 1 ||
      streams.has(id)
    )
      return deny(id, 0x41);
    if (streams.size >= MAX_STREAMS) return deny(id, 0x49);
    const s = { queue: [], bytes: 0, received: 0, socket: null };
    streams.set(id, s);
    s.connectTimer = setTimeout(() => finish(id, 0x43), 10_000);
    const port = frame.readUInt16LE(6);
    const host = frame.subarray(8).toString("utf8");
    let address;
    try {
      address = await destination(policy, host, port);
    } catch {
      finish(id, 0x42);
      return;
    }
    if (streams.get(id) !== s) return;
    if (!address) {
      onDenied?.(
        canonicalHost(host) ?? (isLanAddress(host) ? host : null),
        port,
      );
      finish(id, 0x48);
      return;
    }
    const sock = createConnection({ host: address, port, family: 4 });
    s.socket = sock;
    sock.setTimeout(90_000);
    sock.once("connect", () => {
      clearTimeout(s.connectTimer);
      s.connected = true;
      for (const bytes of s.queue) sock.write(bytes);
      s.queue = [];
      advertise(id, s);
    });
    sock.on("drain", () => advertise(id, s));
    sock.on("data", (bytes) => {
      sock.pause();
      send(DATA, id, bytes, (error) => {
        if (error) finish(id, 0x03);
        else sock.resume();
      });
    });
    sock.on("timeout", () => finish(id, 0x47));
    sock.on("error", () => finish(id, 0x44));
    sock.on("close", () => finish(id, 0x02));
  }

  function advertise(id, s) {
    if (streams.get(id) !== s || !s.connected || s.socket.writableNeedDrain)
      return;
    if (s.received >= CREDIT / 2) {
      s.received = 0;
      send(CONTINUE, id, credits(CREDIT));
    }
  }

  ws.on("close", () => {
    clearTimeout(lifetime);
    for (const id of streams.keys()) finish(id, 0x02, false);
  });
  ws.on("error", () => ws.terminate());
  ws.on("message", (frame, binary) => {
    if (!binary || !Buffer.isBuffer(frame) || frame.length < 5) {
      ws.close(1002, "Expected a Wisp binary packet");
      return;
    }
    const type = frame[0],
      id = frame.readUInt32LE(1);
    if (type === CONNECT) {
      void open(id, frame).catch(() => finish(id, 0x03));
      return;
    }
    const s = streams.get(id);
    if (!s) return;
    if (type === CLOSE) {
      finish(id, 0x02, false);
      return;
    }
    if (type !== DATA) {
      ws.close(1002, "Unexpected Wisp packet");
      return;
    }
    const bytes = frame.subarray(5);
    s.received++;
    if (!s.connected) {
      s.bytes += bytes.length;
      if (s.bytes > MAX_BUFFER || s.queue.length >= CREDIT) {
        finish(id, 0x49);
        return;
      }
      s.queue.push(bytes);
    } else {
      if (s.socket.writableLength + bytes.length > MAX_BUFFER) {
        finish(id, 0x49);
        return;
      }
      s.socket.write(bytes);
      advertise(id, s);
    }
  });
  send(CONTINUE, 0, credits(CREDIT));
}

export function relayPlugin(value, { onDenied, lan } = {}) {
  const publicPolicy = parseAllowList(value);
  const policy = publicPolicy
    ? { ...publicPolicy, lan: lanEnabled(lan) }
    : null;
  const path = `${prefix}${randomBytes(24).toString("hex")}/`;
  function install(server, host) {
    if (!policy) return;
    if (host !== "127.0.0.1" || !server.httpServer)
      throw new Error(
        "The experimental outbound relay must bind to 127.0.0.1.",
      );
    const http = server.httpServer;
    const ws = new WebSocketServer({
      noServer: true,
      perMessageDeflate: false,
      maxPayload: MAX_FRAME,
    });
    const authority = (req) => {
      const port = http.address()?.port;
      return req.socket.remoteAddress === "127.0.0.1" &&
        !!port &&
        req.headers.host === `127.0.0.1:${port}`
        ? `http://127.0.0.1:${port}`
        : null;
    };

    server.middlewares.use((req, res, next) => {
      if (req.url !== metadataPath) return next();
      const trusted = authority(req);
      if (
        req.method !== "GET" ||
        !trusted ||
        (req.headers.origin && req.headers.origin !== trusted) ||
        (req.headers["sec-fetch-site"] &&
          req.headers["sec-fetch-site"] !== "same-origin")
      ) {
        res.writeHead(403).end();
        return;
      }
      res.writeHead(200, {
        "Content-Type": "application/json",
        "Cache-Control": "no-store",
        "Cross-Origin-Resource-Policy": "same-origin",
      });
      res.end(JSON.stringify({ ...policy, path }));
    });
    http.on("upgrade", (req, socket, head) => {
      if (!req.url?.startsWith(prefix)) return;
      const trusted = authority(req);
      if (
        !trusted ||
        req.headers.origin !== trusted ||
        req.url !== path ||
        ws.clients.size >= MAX_CLIENTS
      ) {
        socket.end(
          "HTTP/1.1 403 Forbidden\r\nConnection: close\r\nContent-Length: 0\r\n\r\n",
        );
        return;
      }
      ws.handleUpgrade(req, socket, head, (client) =>
        serveClient(client, policy, onDenied),
      );
    });
    http.on("close", () => {
      for (const client of ws.clients) client.terminate();
      ws.close();
    });
  }
  return {
    name: "wlc-local-outbound-relay",
    configureServer(server) {
      install(server, server.config.server.host);
    },
    configurePreviewServer(server) {
      install(server, server.config.preview.host);
    },
  };
}
