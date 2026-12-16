import assert from "node:assert/strict";
import {
  mkdir,
  mkdtemp,
  realpath,
  rm,
  symlink,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { projectDockerArgs } from "../out/project-container.mjs";
import { readProjectPlan, parseProjectPlan } from "../out/project-plan.mjs";
import { dockerLaunchArgs } from "../out/docker.js";

const parser = new URL("../web/src/devcontainer.mjs", import.meta.url);
const input = `{
  // Exactly the same subset as the browser project mode.
  "image": "docker.io/library/node:24-bookworm-slim",
  "workspaceFolder": "/workspaces/example",
  "remoteUser": "node",
  "forwardPorts": [5173],
}`;

test("reads only the bounded local project configuration", async () => {
  const root = await realpath(
    await mkdtemp(join(tmpdir(), "wlc-project-plan-")),
  );
  try {
    const config = join(root, ".devcontainer");
    await mkdir(config);
    await writeFile(join(config, "devcontainer.json"), input);
    const plan = await readProjectPlan(root, parser);
    assert.equal(plan.workspaceFolder, "/workspaces/example");
    assert.equal(plan.remoteUser, "node");
    assert.deepEqual(plan.forwardPorts, [5173]);
    for (const bad of [
      input.replace('"/workspaces/example"', '"/etc"'),
      input.replace('"node"', '"root"'),
      input.replace("[5173]", "[5173, 3000]"),
      input.replace('"forwardPorts"', '"initializeCommand"'),
      " ".repeat(65_537),
    ])
      await assert.rejects(parseProjectPlan(bad, parser));
    if (process.platform !== "win32") {
      const elsewhere = join(root, "outside");
      await mkdir(elsewhere);
      await rm(config, { recursive: true });
      await symlink(elsewhere, config, "dir");
      await assert.rejects(
        readProjectPlan(root, parser),
        /regular local directory/,
      );
    }
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("projects pass only validated argv, one loopback port and the selected workspace", async () => {
  const plan = await parseProjectPlan(input, parser);
  const args = projectDockerArgs(
    "fixture",
    "sha256:" + "a".repeat(64),
    plan,
    false,
  );
  assert.ok(
    args.includes(
      "type=bind,source=/work,target=/workspaces/example,bind-recursive=disabled,readonly",
    ),
  );
  assert.ok(args.includes("127.0.0.1:5173:5173/tcp"));
  assert.ok(args.includes("1000:1000"));
  assert.ok(args.includes("--read-only"));
  assert.ok(args.includes("no-new-privileges"));
  assert.ok(!args.includes("--privileged"));
  assert.ok(!args.includes("host"));
  const write = projectDockerArgs(
    "fixture",
    "sha256:" + "a".repeat(64),
    { ...plan, forwardPorts: [] },
    true,
  );
  assert.ok(
    write.includes(
      "type=bind,source=/work,target=/workspaces/example,bind-recursive=disabled",
    ),
  );
  assert.ok(!write.includes("--publish"));
  const allocate = { cpus: 1, memoryMiB: 2048 };
  const absolute = process.platform === "win32" ? "C:\\root" : "/root";
  assert.throws(
    () =>
      dockerLaunchArgs(absolute, absolute, absolute, ["18081:8080"], allocate, {
        config: JSON.stringify(plan),
        write: false,
      }),
    /port options/,
  );
});
