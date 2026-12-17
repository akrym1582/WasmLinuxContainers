/* global require, exports */
/* eslint @typescript-eslint/no-require-imports: "off" */
const assert = require("node:assert/strict");
const { log } = require("node:console");
const process = require("node:process");
const { spawnSync } = require("node:child_process");
const { existsSync, readlinkSync, readFileSync } = require("node:fs");
const { setTimeout: delay } = require("node:timers/promises");
const vscode = require("vscode");
const command = vscode.commands.executeCommand;

async function waitFor(term, marker) {
  await vscode.env.clipboard.writeText("");
  let output = "";
  for (let i = 0; i < 60; i++) {
    await delay(700);
    assert.equal(term.exitStatus, undefined);
    await command("workbench.action.terminal.selectAll");
    await command("workbench.action.terminal.copySelection");
    output = await vscode.env.clipboard.readText();
    if (output.includes(marker)) return output;
  }
  throw Error(output.slice(-600));
}

exports.run = async () => {
  const id = "ymknr1582.wasm-linux-containers";
  const storage =
    process.env.WLC_VSCODE_PROFILE +
    "/User/globalStorage/" +
    id +
    "/node-runtimes";
  assert.equal(spawnSync("node", ["--version"]).error?.code, "ENOENT");
  assert(!existsSync(storage));
  assert(!existsSync(process.env.UNKERNEL_CACHE_DIR));
  assert(
    vscode.extensions
      .getExtension(id)
      .extensionPath.startsWith(process.env.WLC_VSCODE_EXTENSIONS + "/"),
  );
  log(
    vscode.version,
    process.execPath,
    process.versions.node,
    process.versions.electron,
  );
  const ext = vscode.extensions.getExtension(id);
  const combined = Boolean(ext.packageJSON.browser);
  for (let i = 0; i < 2; i++) {
    await command("wasmLinuxContainers.start");
    const term = vscode.window.terminals.find((t) =>
      t.name.startsWith("Debian ARM64"),
    );
    assert(term);
    // The pty host may report a forked PID before exec has installed the
    // terminal environment. Both executables can point to the same Code binary.
    await waitFor(term, "Welcome to Debian");
    const pid = await term.processId;
    log("Terminal", pid, readlinkSync("/proc/" + pid + "/exe"));
    assert.equal(readlinkSync("/proc/" + pid + "/exe"), process.execPath);
    if (combined) {
      const args = readFileSync("/proc/" + pid + "/cmdline", "utf8").split(
        "\0",
      );
      assert.equal(
        args[args.indexOf("--distro") + 1],
        ext.extensionPath + "/out/browser-web/debian.erofs",
      );
      assert(!args.includes("--no-net"));
    }
    const env = readFileSync("/proc/" + pid + "/environ", "utf8").split("\0");
    assert(env.includes("ELECTRON_RUN_AS_NODE=1"));
    assert(
      !env.some(
        (x) =>
          x.startsWith("PATH=") &&
          x
            .slice(5)
            .split(":")
            .some((d) => existsSync(d + "/node")),
      ),
    );
    term.sendText(
      "uname -m; cat /work/input; touch /work/no || echo RO-$(uname -m)",
    );
    const out = await waitFor(term, "RO-aarch64");
    assert.match(out, /\naarch64\r?\n/);
    assert(out.includes("shared-content"));
    assert(out.includes("Read-only file system"));
    log(out.slice(-350));
    term.sendText("sudo poweroff");
    for (let j = 0; j < 100 && !term.exitStatus; j++) await delay(200);
    assert.equal(term.exitStatus?.code, 0);
    assert(!existsSync(storage));
    assert.equal(existsSync(process.env.UNKERNEL_CACHE_DIR), !combined);
    log("poweroff OK, no managed Node");
  }
};
