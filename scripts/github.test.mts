import { test } from "node:test";
import assert from "node:assert/strict";
import { github, validateTree, difference } from "../out/github.js";

const base = "b".repeat(40),
  sha = "c".repeat(40),
  repo = "org/project",
  branch = "topic/one";
const file = { path: "日本 語", sha, mode: "100755", size: 1 };
test("snapshot rejects ambiguous paths, links, submodules and oversize files", () => {
  for (const path of ["../out", "/absolute", "x/.Git/config", "x//y", "a\\b"])
    assert.throws(() => validateTree([{ ...file, path }]));
  for (const mode of ["120000", "160000"])
    assert.throws(() => validateTree([{ ...file, mode }]));
  assert.throws(() => validateTree([{ ...file, size: 4194305 }]));
});
for (const [name, actual] of [
  ["unchanged", base],
  ["advance", "d".repeat(40)],
  ["rewind", "a".repeat(40)],
]) {
  test("atomic expected ref after final read: " + name, async (t) => {
    let mutations = 0;
    t.mock.method(
      globalThis,
      "fetch",
      async (url: string, opts: RequestInit) => {
        assert.equal(opts.redirect, "error");
        assert.equal(opts.credentials, "omit");
        const body = opts.body ? JSON.parse(String(opts.body)) : null;
        if (url.endsWith("/graphql")) {
          mutations++;
          const input = body.variables.input;
          assert.equal(input.repositoryId, "test");
          assert.deepEqual(input.refUpdates, [
            {
              name: "refs/heads/topic/one",
              beforeOid: base,
              afterOid: sha,
              force: false,
            },
          ]);
          return Response.json(
            input.refUpdates[0].beforeOid === actual
              ? { data: { updateRefs: { clientMutationId: null } } }
              : { errors: [{ message: "conflict" }] },
          );
        }
        if (url.endsWith("/trees"))
          assert.deepEqual(
            body.tree.map((e) => [e.path, e.mode, e.sha]),
            [
              ["old", "100755", null],
              [file.path, "100755", sha],
            ],
          );
        assert.notEqual(opts.method, "PATCH");
        return Response.json({
          object: { sha: base },
          tree: { sha },
          sha,
          node_id: "test",
        });
      },
    );
    const update = github({ repo, branch }, "mock").publish(
      base,
      difference([{ ...file, path: "old" }], [file]),
      "change",
      async () => "YQ==",
    );
    if (actual === base) assert.equal(await update, sha);
    else await assert.rejects(update, /rejected/);
    assert.equal(mutations, 1);
  });
}
test("expired authorization stops before writing", async (t) => {
  t.mock.method(
    globalThis,
    "fetch",
    async () => new Response(null, { status: 401 }),
  );
  await assert.rejects(
    github({ repo, branch }, "mock").publish(
      base,
      difference([], []),
      "",
      async () => "",
    ),
    /401/,
  );
});
