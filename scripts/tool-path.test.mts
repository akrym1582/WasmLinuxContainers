import { test } from "node:test";
import assert from "node:assert/strict";
import { guestFile, virtualFile, problem } from "../out/tool-path.js";
test("guest paths round-trip only inside the virtual root", () => {
  const name = "/日本 語/100% #😀.cs";
  assert.equal(virtualFile(guestFile(name)), name);
  for (const file of [
    "file://host/etc",
    "file:///home/user/workspace/../bad",
    "file:///home/user/workspace/%2e%2e/bad",
    "file:///home/user/workspace/a%2fb",
    "/home/user/workspace2/a",
    "file:///home/user/workspace/%",
  ])
    assert.equal(virtualFile(file), undefined);
  assert.throws(() => guestFile("/../bad"));
  assert.deepEqual(
    problem("/home/user/workspace/例 test.cs(3,10): error CS123: issue"),
    {
      path: "/例 test.cs",
      line: 2,
      column: 9,
      error: true,
      message: "CS123: issue",
    },
  );
});
