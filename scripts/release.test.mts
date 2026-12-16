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
  const validator = readFileSync(path("./release-gate.mjs"));
  const run = () =>
    spawnSync(process.execPath, ["--input-type=module", "-"], {
      cwd: dir,
      input: validator,
      encoding: "utf8",
    });
  const missing = run();
  assert.equal(missing.status, 1);
  assert.match(missing.stderr, /Public distribution is blocked/);
  assert.match(missing.stderr, /Missing release\/redistribution\.json/);
  assert.match(missing.stderr, /docs\/distribution\.md/);
  assert.match(
    missing.stderr,
    /publish_github and publish_marketplace both off/,
  );
  const runtime = { version: "1.0.0", integrity: "TEST" };
  const deps = {
    packages: {
      "": { version: "0.0.2" },
      "node_modules/test-only": { version: "2.0.0", dev: true },
      "node_modules/runtime": runtime,
    },
  };
  writeFileSync(join(dir, "package-lock.json"), JSON.stringify(deps));
  mkdirSync(join(dir, "release"));
  const record = join(dir, "release/redistribution.json");
  writeFileSync(record, "{");
  const malformed = run();
  assert.equal(malformed.status, 1);
  assert.match(
    malformed.stderr,
    /Invalid JSON in release\/redistribution\.json/,
  );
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
  const approval = {
    runtimeLockSha256: digest(
      JSON.stringify([["node_modules/runtime", runtime]]),
    ),
    files,
  };
  writeFileSync(record, JSON.stringify({ ...approval, files: {} }));
  const incomplete = run();
  assert.equal(incomplete.status, 1);
  assert.match(incomplete.stderr, /LICENSE.*reviewed distribution record/);
  writeFileSync(record, JSON.stringify(approval));
  const valid = run();
  assert.equal(valid.status, 0, valid.stderr);
  writeFileSync(join(dir, paths[0]), "unexpected change");
  const changed = run();
  assert.equal(changed.status, 1);
  assert.match(changed.stderr, /LICENSE.*reviewed distribution record/);
  writeFileSync(join(dir, paths[0]), "reviewed test fixture: " + paths[0]);
  runtime.version = "2.0.0";
  writeFileSync(join(dir, "package-lock.json"), JSON.stringify(deps));
  const stale = run();
  assert.equal(stale.status, 1);
  assert.match(stale.stderr, /Runtime dependencies differ/);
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
