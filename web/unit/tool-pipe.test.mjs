import { test } from "node:test";
import assert from "node:assert/strict";
import { Frames, encodeFrame, openPipe } from "../src/tool-pipe.mjs";
test("pipes count UTF-8 bytes across split and coalesced messages", () => {
  const a = { id: 1, text: "日本語😀\r\n" },
    b = { seq: 2 };
  const bytes = Buffer.concat([encodeFrame(a), encodeFrame(b)]);
  for (let i = 0; i <= bytes.length; i++) {
    const f = new Frames(),
      out = [];
    for (const part of [bytes.subarray(0, i), bytes.subarray(i)])
      f.push(part, (x) => out.push(x));
    f.end();
    assert.deepEqual(out, [a, b]);
  }
});
test("reject ambiguous, incomplete and oversized tool packets", () => {
  for (const value of ["0", "-1", "5000000", "2\r\nContent-Length: 2", "NaN"])
    assert.throws(() =>
      new Frames().push(
        Buffer.from("Content-Length: " + value + "\r\n\r\n{}"),
        () => {},
      ),
    );
  const f = new Frames();
  f.push(encodeFrame({}).slice(0, -1), () => {});
  assert.throws(() => f.end(), /Truncated/);
  assert.throws(() => encodeFrame({ text: "a".repeat(4194304) }));
});
test("failed tool drops further sends and reports exit once", async () => {
  const ended = Promise.withResolvers(),
    events = [];
  const pipe = await openPipe(
    {
      spawn: async (file, args, opts) => {
        assert.equal(opts.pty, false);
        return {
          stdin: new WritableStream(),
          stdout: new ReadableStream(),
          stderr: new ReadableStream(),
          ended: ended.promise,
          kill() {},
          async close() {},
        };
      },
    },
    "tool",
    [],
    {},
    () => {},
    (reason) => events.push(reason),
  );
  ended.reject(Error("crash"));
  await new Promise((r) => setImmediate(r));
  pipe.close();
  await assert.rejects(pipe.send({}), /stopped/);
  assert.deepEqual(events, ["Tool pipe failed"]);
});
test("wait for signal delivery before closing a tool transport", async () => {
  const { terminate } = await import("../src/tool-pipe.mjs");
  const ended = Promise.withResolvers(),
    events = [];
  const stop = terminate({
    ended: ended.promise,
    kill: (s) => events.push(s),
    async close() {
      events.push("close");
    },
  });
  await Promise.resolve();
  assert.deepEqual(events, ["SIGKILL"]);
  ended.resolve({ type: "signal" });
  await stop;
  assert.deepEqual(events, ["SIGKILL", "close"]);
});
