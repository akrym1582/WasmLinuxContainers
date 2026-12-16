import assert from "node:assert/strict";
import { once } from "node:events";
import { createServer } from "node:http";
import { test } from "node:test";
import { WebSocket } from "ws";
import { attachInbound } from "./inbound.mjs";

test("forwards have distinct loopback URLs, strict limits, independent stop, and disposal", async () => {
  const launcher = createServer();
  await new Promise((resolve) => launcher.listen(0, "127.0.0.1", resolve));
  const origin = "http://127.0.0.1:" + launcher.address().port;
  const dispose = attachInbound(launcher, () => origin);
  const clients = [];
  const control = () => {
    const ws = new WebSocket(
      origin.replace("http:", "ws:") + "/__wlc/inbound/control",
      { origin },
    );
    clients.push(ws);
    return ws;
  };
  const forward = async (port) => {
    const ws = control();
    await once(ws, "open");
    const reply = once(ws, "message");
    ws.send(String(port));
    const { url } = JSON.parse((await reply)[0]);
    assert.equal(new URL(url).hostname, "127.0.0.1");
    return { ws, url };
  };
  const stop = async (ws) => {
    const closed = once(ws, "close");
    ws.close();
    await closed;
  };
  const assertClosed = async (url) => {
    for (let i = 0; i < 12; i++) {
      try {
        await fetch(url, { signal: AbortSignal.timeout(500) });
      } catch (error) {
        if (error.cause?.code === "ECONNREFUSED") return;
      }
      await new Promise((resolve) => setTimeout(resolve, 15));
    }
    assert.fail("A stopped forwarded address still accepted connections");
  };
  try {
    const a = await forward(3173);
    const b = await forward(3100);
    const c = await forward(3110);
    const e = await forward(3120);
    assert.equal(new Set([a.url, b.url, c.url, e.url]).size, 4);
    await assert.rejects(once(control(), "open"));
    assert.equal(
      (await fetch(b.url, { headers: { Origin: origin } })).status,
      403,
    );
    await stop(a.ws);
    await assertClosed(a.url);
    assert.equal(
      (await fetch(b.url, { headers: { Origin: origin } })).status,
      403,
    );
    const reopened = await forward(3173);
    assert.notEqual(reopened.url, a.url);
    dispose();
    await Promise.all([b.url, c.url, e.url, reopened.url].map(assertClosed));
  } finally {
    for (const ws of clients) ws.terminate();
    dispose();
    await new Promise((resolve) => launcher.close(resolve));
  }
});
