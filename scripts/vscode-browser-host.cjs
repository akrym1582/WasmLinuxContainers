/* global require, exports, fetch */
/* eslint @typescript-eslint/no-require-imports: "off" */
const assert = require("node:assert/strict");
const { log } = require("node:console");
const process = require("node:process");
const { spawnSync } = require("node:child_process");
const { readdir, readFile } = require("node:fs/promises");
const { isAbsolute, relative, sep } = require("node:path");
const { setTimeout: delay } = require("node:timers/promises");
const vscode = require("vscode");

const id = "ymknr1582.wasm-linux-containers";
const url = "http://127.0.0.1:41724/";

function under(path, dir) {
  const rel = relative(dir, path);
  return (
    !!rel && !isAbsolute(rel) && rel !== ".." && !rel.startsWith(".." + sep)
  );
}

async function readWhenReady(path) {
  for (let attempt = 0; attempt < 160; attempt++) {
    try {
      return await readFile(path, "utf8");
    } catch (error) {
      if (error.code !== "ENOENT") throw error;
    }
    await delay(250);
  }
  throw Error("Chromium never produced a document");
}

exports.run = async () => {
  assert.equal(vscode.env.uiKind, vscode.UIKind.Desktop);
  assert.equal(vscode.env.remoteName, undefined);
  assert.match(process.versions.node, /^\d+\.\d+\.\d+/u);
  assert.match(process.execPath, /[/\\]code$/u);
  const profile = process.env.WLC_VSCODE_PROFILE;
  const extensions = process.env.WLC_VSCODE_EXTENSIONS;
  const opened = process.env.WLC_BROWSER_OPENED;
  const browserDocument = process.env.WLC_BROWSER_DOCUMENT;
  assert.ok(profile && extensions && opened && browserDocument);
  assert.equal(spawnSync("node", ["--version"]).error?.code, "ENOENT");
  const extension = vscode.extensions.getExtension(id);
  assert.ok(extension && under(extension.extensionPath, extensions));
  assert.equal(
    vscode.workspace.getConfiguration("wasmLinuxContainers").get("nodePath"),
    "/no-external-node/in-this-test",
  );

  // A call into the actual desktop VS Code extension host, not direct
  // import of the server in an independent Node.js test runner.
  await vscode.commands.executeCommand(
    "wasmLinuxContainers.openBrowserWorkspace",
  );
  assert.equal((await readWhenReady(opened)).trim(), url);
  const html = await readWhenReady(browserDocument);
  assert.match(html, /id="start"/u);
  assert.match(html, /Start Debian/u);

  const response = await fetch(url + "debian.erofs", {
    headers: { Range: "bytes=0-0" },
  });
  assert.equal(response.status, 206);
  assert.equal((await response.arrayBuffer()).byteLength, 1);
  const storage = profile + "/User/globalStorage/" + id + "/node-runtimes";
  await assert.rejects(readdir(storage), { code: "ENOENT" });
  log("Installed VSIX opened Chromium using VS Code's embedded Node.");
};
