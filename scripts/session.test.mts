import assert from "node:assert/strict";
import { test } from "node:test";
import { allowed, Session } from "../out/session.js";

test("only a trusted single local folder is eligible", () => {
  assert.equal(allowed(true, undefined, ["file"]), true);
  assert.equal(allowed(false, undefined, ["file"]), false);
  assert.equal(allowed(true, "ssh-remote", ["file"]), false);
  assert.equal(allowed(true, undefined, []), false);
  assert.equal(allowed(true, undefined, ["file", "file"]), false);
  assert.equal(allowed(true, undefined, ["git"]), false);
});

test("session refuses overlapping starts and can retry after preparation ends", () => {
  const session = new Session();
  assert.equal(session.begin(), true);
  assert.equal(session.begin(), false);
  session.starting = false;
  assert.equal(session.begin(), true);
});

test("session refuses a start while a terminal exists", () => {
  const session = new Session();
  session.terminal = {} as NonNullable<Session["terminal"]>;
  assert.equal(session.begin(), false);
  assert.equal(session.starting, false);
  session.terminal = undefined;
  assert.equal(session.begin(), true);
});
