import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const path = (name: string) => fileURLToPath(new URL(name, import.meta.url));
const digest = (data: string) =>
  createHash("sha256").update(data).digest("hex");

test("release validator fails closed and detects changed reviewed inputs", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "wlc-release-gate-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const run = () =>
    spawnSync(process.execPath, [path("./release-gate.mjs")], {
      cwd: dir,
      encoding: "utf8",
    });
  assert.match(run().stderr, /Public distribution is blocked/);
  assert.notEqual(run().status, 0);
  const runtime = { version: "1.0.0", integrity: "TEST" };
  const deps = { packages: { "node_modules/runtime": runtime } };
  writeFileSync(join(dir, "package-lock.json"), JSON.stringify(deps));
  mkdirSync(join(dir, "release"));
  const paths = [
    "LICENSE",
    "THIRD-PARTY-NOTICES.md",
    "release/CORRESPONDING-SOURCE.md",
  ];
  const files = Object.fromEntries(
    paths.map((file) => {
      const fixture = "reviewed test fixture: " + file;
      writeFileSync(join(dir, file), fixture);
      return [file, digest(fixture)];
    }),
  );
  writeFileSync(
    join(dir, "release/redistribution.json"),
    JSON.stringify({
      runtimeLockSha256: digest(
        JSON.stringify([["node_modules/runtime", runtime]]),
      ),
      files,
    }),
  );
  assert.equal(run().status, 0);
  writeFileSync(join(dir, paths[0]), "unexpected change");
  assert.match(run().stderr, /has not been reviewed/);
  writeFileSync(join(dir, paths[0]), "reviewed test fixture: " + paths[0]);
  runtime.version = "2.0.0";
  writeFileSync(join(dir, "package-lock.json"), JSON.stringify(deps));
  assert.match(run().stderr, /Runtime dependencies differ/);
});

test(
  "release retry verifies and completes missing assets and drafts without overwrites",
  { skip: process.platform !== "linux" },
  (t) => {
    const dir = mkdtempSync(join(tmpdir(), "wlc-release-retry-"));
    t.after(() => rmSync(dir, { recursive: true, force: true }));
    const vsix = "wasm-linux-containers-0.0.2.vsix";
    const payload = "fixture VSIX";
    const asset = {
      state: "uploaded",
      name: vsix,
      digest: "sha256:" + digest(payload),
    };
    const file = join(dir, "state");
    const calls = join(dir, "calls");
    writeFileSync(join(dir, vsix), payload);
    writeFileSync(
      join(dir, "gh"),
      '#!/bin/sh\nexec "' +
        process.execPath +
        '" "' +
        path("./release-fixture.mjs") +
        '" "$@"\n',
      { mode: 0o700 },
    );
    const run = (
      state: null | { draft: boolean; assets: (typeof asset)[] },
    ) => {
      writeFileSync(
        file,
        JSON.stringify(state && { ...state, tag_name: "v0.0.2" }),
      );
      writeFileSync(calls, "");
      const result = spawnSync(
        "bash",
        [path("./ensure-github-release.sh"), "v0.0.2", join(dir, vsix)],
        {
          encoding: "utf8",
          env: {
            ...process.env,
            GH_REPO: "test/example",
            GH_FIXTURE_STATE: file,
            GH_FIXTURE_CALLS: calls,
            PATH: dir + delimiter + process.env.PATH,
          },
        },
      );
      return {
        status: result.status,
        error: result.stderr,
        writes: readFileSync(calls, "utf8"),
      };
    };
    assert.deepEqual(run(null), {
      status: 0,
      error: "",
      writes: "create\nupload\nedit\n",
    });
    assert.deepEqual(run({ draft: true, assets: [] }), {
      status: 0,
      error: "",
      writes: "upload\nedit\n",
    });
    assert.deepEqual(run({ draft: true, assets: [asset] }), {
      status: 0,
      error: "",
      writes: "edit\n",
    });
    assert.deepEqual(run({ draft: false, assets: [] }), {
      status: 0,
      error: "",
      writes: "upload\n",
    });
    assert.deepEqual(run({ draft: false, assets: [asset] }), {
      status: 0,
      error: "",
      writes: "",
    });
    const unsafe = run({
      draft: true,
      assets: [{ ...asset, digest: "sha256:wrong" }],
    });
    assert.notEqual(unsafe.status, 0);
    assert.match(unsafe.error, /not replacing it automatically/);
    assert.equal(unsafe.writes, "");
  },
);
