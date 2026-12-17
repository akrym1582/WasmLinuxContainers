import { test } from "node:test";
import assert from "node:assert/strict";
import { GuestQueue } from "../src/guest-queue.mjs";

for (const op of ["restore", "compose"])
  test("preview and Stop during " + op, { timeout: 3000 }, async () => {
    const q = new GuestQueue(),
      events = [];
    const block = async (signal) =>
      new Promise((resolve) =>
        signal.addEventListener("abort", () => resolve("aborted"), {
          once: true,
        }),
      );
    const long = q.enqueue({ id: 1, op }, block);
    const http = q.enqueue({ id: 2, op: "http" }, block);
    const write = q.enqueue({ id: 3, op: "writeFile" }, async (signal) => {
      signal.throwIfAborted();
      events.push("saved");
    });
    await Promise.all(
      ["open", "send", "close", "http"].map((action, i) =>
        q.enqueue(
          { id: 4 + i, op: action, preview: "a", socket: 1 },
          async () => {
            events.push(action);
          },
        ),
      ),
    );
    assert.deepEqual(
      events.filter((x) => x !== "http"),
      ["open", "send", "close"],
    );
    q.cancel(2);
    assert.equal(await http, "aborted");
    const active = q.enqueue({ id: 9, op: "http" }, block);
    await Promise.resolve();
    await q.stop();
    assert.equal(await active, "aborted");
    assert.equal(await long, "aborted");
    await write;
    assert.equal(events.at(-1), "saved");
    assert.equal(
      q.enqueue({ id: 10, op: "open" }, () => assert.fail()),
      undefined,
    );
  });
test("only archive assembly can bypass guest writes", async () => {
  const queue = new GuestQueue(),
    gate = Promise.withResolvers();
  const events = [];
  queue.enqueue({ id: 1, op: "write" }, () => gate.promise);
  const load = (id, last) =>
    queue.enqueue({ id, op: "compose", action: "load", last }, () =>
      events.push(id),
    );
  await load(2, false);
  const install = load(3, true);
  await Promise.resolve();
  assert.deepEqual(events, [2]);
  gate.resolve();
  await install;
  assert.deepEqual(events, [2, 3]);
});
test(
  "suspended debugger and build leave saves, API stop and other tools responsive",
  { timeout: 3000 },
  async () => {
    const queue = new GuestQueue();
    const wait = (signal) =>
      new Promise((resolve) => signal.addEventListener("abort", resolve));
    const debuggerWrite = queue.enqueue(
      { op: "tool", processId: "dap", id: 1 },
      wait,
    );
    const build = queue.enqueue({ op: "dotnet", action: "build", id: 2 }, wait);
    for (const request of [
      { op: "write", id: 3 },
      { op: "tool", processId: "ls", id: 4 },
      { op: "dotnet", action: "stop", id: 5 },
    ]) {
      assert.equal(await queue.enqueue(request, () => 42), 42);
    }
    await queue.stop();
    await Promise.all([debuggerWrite, build]);
    assert.equal(
      queue.enqueue({ id: 6, op: "tool" }, () => {}),
      undefined,
    );
  },
);
