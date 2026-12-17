/* global require, exports */
/* eslint @typescript-eslint/no-require-imports: "off" */
const assert = require("node:assert/strict");
const {
  appendFileSync,
  existsSync,
  readdirSync,
  readFileSync,
  writeFileSync,
} = require("node:fs");
const { join } = require("node:path");
const process = require("node:process");
const { spawnSync } = require("node:child_process");
const { setTimeout: delay } = require("node:timers/promises");
const v = require("vscode");
const { WLC_RUN: root, UNKERNEL_CACHE_DIR: cache } = process.env;
const log = (...items) =>
  appendFileSync(join(root, "result.log"), JSON.stringify(items) + "\n");
const command = v.commands.executeCommand;
async function output(term, marker, seconds) {
  for (let i = 0; i < seconds; i++) {
    await delay(1000);
    if (term.exitStatus) break;
    if (i === 0) log("reading terminal", marker);
    await command("workbench.action.terminal.selectAll");
    await command("workbench.action.terminal.copySelection");
    const text = await v.env.clipboard.readText();
    if (i % 10 === 0 || text.includes(marker))
      log(
        marker,
        i,
        text.length,
        text.slice(-250),
        existsSync(cache) ? readdirSync(cache, { recursive: true }) : [],
      );
    if (text.includes(marker)) return true;
  }
  log("missing", marker, term.exitStatus);
  return false;
}
exports.run = async () => {
  log("test entry");
  try {
    const ext = v.extensions.getExtension("ymknr1582.wasm-linux-containers");
    assert(ext);
    log(
      "versions",
      v.version,
      process.versions.node,
      process.versions.electron,
      ext.extensionPath,
    );
    if (process.env.WLC_MODE === "fresh")
      assert.equal(spawnSync("node", ["--version"]).error?.code, "ENOENT");
    const env = { ELECTRON_RUN_AS_NODE: "1", NODE_OPTIONS: null };
    const probe = spawnSync(
      process.execPath,
      [
        "--input-type=module",
        "-e",
        'import {checkSupport} from "unkernel";console.log(process.versions.node,await checkSupport())',
      ],
      {
        cwd: ext.extensionPath,
        env: { ...process.env, ...env, NODE_OPTIONS: "" },
        encoding: "utf8",
        timeout: 10000,
      },
    );
    log("pipe", probe.status, probe.stdout, probe.stderr);
    assert.equal(probe.status, 0);
    assert.match(probe.stdout, /jspi: true/);
    if (process.env.WLC_COMPARE === "1") {
      const file = join(root, "stdio.cjs");
      writeFileSync(
        file,
        `require("node:fs").writeFileSync(process.env.WLC_RUN+"/stdio.json",JSON.stringify({env:process.env.ELECTRON_RUN_AS_NODE,pid:process.pid,tty:[process.stdin.isTTY,process.stdout.isTTY,process.stderr.isTTY]}));console.log("WLC_STDOUT"); console.error("WLC_STDERR");process.stdin.resume();setTimeout(()=>process.exit(0),20000);`,
      );
      log("starting stdio");
      const test = v.window.createTerminal({
        name: "stdio",
        shellPath: process.execPath,
        shellArgs: [file],
        env,
        isTransient: true,
      });
      test.show();
      log("stdio pid", await Promise.race([test.processId, delay(5000)]));
      await output(test, "WLC_STDERR", 6);
      const report = join(root, "stdio.json");
      log("stdio", existsSync(report) && readFileSync(report, "utf8"));
      test.dispose();
      await delay(1000);
    }
    const mode = process.env.WLC_MODE;
    assert.equal(existsSync(cache), mode.startsWith("upgrade"));
    const { createServer } = require("node:net");
    let attempts = 0;
    const server = createServer((socket) => {
      attempts++;
      socket.destroy();
    });
    await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
    server.unref();
    process.env.UNKERNEL_RELEASE_URL =
      "http://127.0.0.1:" + server.address().port + "/";
    if (mode === "control") {
      await command("wasmLinuxContainers.start");
      const term = v.window.terminals.find((t) =>
        t.name.startsWith("Debian ARM64"),
      );
      assert(term);
      for (let i = 0; i < 120 && !term.exitStatus; i++) await delay(100);
      log("public 007 failed", term.exitStatus, attempts);
      assert.equal(term.exitStatus?.code, 1);
      assert(attempts > 0);
      await command("wasmLinuxContainers.showLog");
      await delay(800);
      server.close();
      log("PASS");
      return;
    }
    assert(ext.packageJSON.browser);
    log("combined", ext.packageJSON.browser);
    for (const phase of ["cold", "warm"]) {
      log(phase, "start");
      await command("wasmLinuxContainers.start");
      const term = v.window.terminals.find((t) =>
        t.name.startsWith("Debian ARM64"),
      );
      assert(term, "Start Linux did not create a terminal");
      if (process.env.WLC_COMPARE === "1")
        log(
          phase,
          "terminal pid",
          await Promise.race([term.processId, delay(5000)]),
        );
      assert(
        await output(term, "Welcome to Debian", 35),
        "Debian banner missing",
      );
      term.sendText(
        "cat /work/input && cat /usr/lib/kw-base; touch /work/no || echo WLC-$(uname -m)",
      );
      assert(await output(term, "WLC-aarch64", 15));
      assert((await v.env.clipboard.readText()).includes("shared-content"));
      term.sendText("sudo poweroff");
      for (let i = 0; i < 120 && !term.exitStatus; i++) await delay(200);
      log("poweroff", term.exitStatus);
      assert.equal(term.exitStatus?.code, 0);
    }
    assert(
      !existsSync(
        join(root, "profile/User/globalStorage", ext.id, "node-runtimes"),
      ),
    );
    log("manifest requests", attempts);
    assert.equal(attempts, 0);
    assert.equal(existsSync(cache), mode.startsWith("upgrade"));
    server.close();
    log("PASS");
  } catch (e) {
    log("FAIL", e.stack);
    throw e;
  }
};
