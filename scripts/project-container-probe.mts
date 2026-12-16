import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { pathToFileURL } from "node:url";
import { stripVTControlCharacters } from "node:util";
import { dockerLaunchArgs } from "../out/docker.js";
import { readProjectPlan } from "../out/project-plan.mjs";

const extension = resolve(process.argv[2]);
const dir = await mkdtemp(join(tmpdir(), "WLC Project "));
const share = join(dir, "work");
const image =
  "docker.io/library/node:24-bookworm-slim@sha256:115c0283a4266dd3efe6c0cd3841738842d8fd66fb8b4fd2eebbaee2ff7d27b8";
try {
  await mkdir(join(share, ".devcontainer"), { recursive: true });
  await writeFile(
    join(share, ".devcontainer/devcontainer.json"),
    JSON.stringify({
      image,
      workspaceFolder: "/workspaces/desktop-fixture",
      remoteUser: "node",
      forwardPorts: [5173],
    }),
  );
  await writeFile(join(share, "project-proof.txt"), "source-from-vscode");
  await writeFile(
    join(share, "server.cjs"),
    `
    const http = require("node:http");
    const fs = require("node:fs");
    http.createServer((_, res) => res.end(fs.readFileSync("project-proof.txt")))
      .listen(5173, "0.0.0.0");
  `,
  );
  const config = await readProjectPlan(
    await import("node:fs/promises").then(({ realpath }) => realpath(share)),
    pathToFileURL(join(extension, "out/browser-relay/devcontainer.mjs")),
  );
  const child = spawn(
    process.execPath,
    dockerLaunchArgs(
      join(extension, "out/docker-terminal.mjs"),
      share,
      join(dir, "data.img"),
      [],
      { cpus: 1, memoryMiB: 2048 },
      { config: JSON.stringify(config), write: false },
    ),
    { cwd: dir, stdio: ["pipe", "pipe", "pipe"] },
  );
  const closed = once(child, "close");
  const timeout = setTimeout(() => child.kill(), 13 * 60_000);
  let log = "";
  child.stdout.setEncoding("utf8");
  child.stdout.on("data", (data: string) => {
    log = (log + data).slice(-128_000);
    process.stdout.write(data);
  });
  child.stderr.pipe(process.stderr, { end: false });
  child.stdin.on("error", () => {});
  async function observed(match: RegExp, time: number) {
    const until = Date.now() + time;
    while (child.exitCode === null && Date.now() < until) {
      const result = match.exec(stripVTControlCharacters(log));
      if (result) return result;
      await delay(500);
    }
    throw Error("Native project launcher did not report " + match);
  }
  try {
    await observed(/Debian console ready\./u, 12 * 60_000);
    const clean = stripVTControlCharacters(log);
    assert.match(clean, /Git ready: git version \d/u);
    const name = /Dev Container ready: (wlc-project-[a-f0-9-]+)/u.exec(
      clean,
    )?.[1];
    const port = /Dev Container port: http:\/\/127\.0\.0\.1:(\d+)\//u.exec(
      clean,
    )?.[1];
    assert.ok(
      name && port,
      "native project container and loopback port did not start",
    );
    const checks = [
      'test "$(pwd)" = "/workspaces/desktop-fixture"',
      'test "$(id -u):$(id -g)" = "1000:1000"',
      'test "$(cat project-proof.txt)" = "source-from-vscode"',
      "test ! -e /var/run/docker.sock",
      "! touch should-be-readonly",
    ].join(" && ");
    child.stdin.write(
      `docker exec --user 1000:1000 ${name} /bin/sh -ec '${checks}' && ` +
        `docker exec -d --user 1000:1000 ${name} node server.cjs && printf "WLC_%s\\n" PROJECT_READY\n`,
    );
    await observed(/WLC_PROJECT_READY/u, 45_000);
    const until = Date.now() + 20_000;
    let text = "";
    while (Date.now() < until && text !== "source-from-vscode") {
      text = await fetch("http://127.0.0.1:" + port, {
        signal: AbortSignal.timeout(1000),
      })
        .then((r) => r.text())
        .catch(() => "");
      if (!text) await delay(500);
    }
    assert.equal(text, "source-from-vscode");
    child.stdin.end("sudo poweroff\n");
    const [code] = await closed;
    assert.equal(code, 0);
    assert.match(log, /kw-shutdown: \/data is clean/u);
  } finally {
    clearTimeout(timeout);
    if (child.exitCode === null) {
      if (!child.stdin.destroyed && /Debian console ready/u.test(log)) {
        child.stdin.end("sudo poweroff\n");
        await Promise.race([closed, delay(20_000)]);
      }
      if (child.exitCode === null) child.kill();
    }
    await closed;
  }
} finally {
  await rm(dir, { recursive: true, force: true });
}
