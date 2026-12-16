/* global require, exports, fetch, WebSocket, AbortSignal, URL, setTimeout, clearTimeout */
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
  throw Error("Timed out waiting for " + path);
}

function cdp(uri, method, params) {
  const link = new URL(uri);
  assert.equal(link.protocol, "ws:");
  assert.equal(link.hostname, "127.0.0.1");
  return new Promise((resolve, reject) => {
    const socket = new WebSocket(link);
    const deadline = setTimeout(() => {
      socket.close();
      reject(Error("Chromium DevTools timed out: " + method));
    }, 4000);
    socket.onopen = () =>
      socket.send(JSON.stringify({ id: 1, method, params }));
    socket.onmessage = ({ data }) => {
      const reply = JSON.parse(data);
      if (reply.id !== 1) return;
      clearTimeout(deadline);
      socket.close();
      if (reply.error) reject(Error(reply.error.message));
      else resolve(reply.result);
    };
    socket.onerror = () => {
      clearTimeout(deadline);
      socket.close();
      reject(Error("Could not connect to headless Chromium DevTools"));
    };
    socket.onclose = () => {
      clearTimeout(deadline);
      if (method === "Browser.close") resolve();
      else reject(Error("Chromium DevTools closed"));
    };
  });
}

async function verifyBrowser(profile) {
  const [port, browserSocket] = (
    await readWhenReady(profile + "/DevToolsActivePort")
  )
    .trim()
    .split(/\r?\n/u);
  assert.match(port, /^[0-9]+$/u);
  assert.match(browserSocket, /^\/devtools\/browser\/[a-f0-9-]+$/u);
  const debug = "127.0.0.1:" + port;
  try {
    for (let attempt = 0; attempt < 50; attempt++) {
      const response = await fetch("http://" + debug + "/json/list", {
        signal: AbortSignal.timeout(4000),
      });
      assert.ok(response.ok);
      const targets = await response.json();
      const page = targets.find(
        (target) => target.type === "page" && target.url === url,
      );
      if (page) {
        try {
          const result = await cdp(
            page.webSocketDebuggerUrl,
            "Runtime.evaluate",
            {
              expression:
                'document.readyState !== "loading" && document.querySelector("#start:not([disabled])")?.textContent?.trim()',
              returnByValue: true,
            },
          );
          if (result.result?.value === "Start Debian") return;
        } catch (error) {
          // Chromium lists the navigation target before its default JavaScript
          // context exists. Retry this startup transition, not CDP failures.
          if (
            !/^(Cannot find default execution context|Execution context was destroyed[.]?|Cannot find context with specified id)$/u.test(
              error.message,
            )
          )
            throw error;
        }
      }
      await delay(250);
    }
    throw Error("Chromium did not display the browser workspace");
  } finally {
    await cdp("ws://" + debug + browserSocket, "Browser.close").catch(() => {});
  }
}

exports.run = async () => {
  assert.equal(vscode.env.uiKind, vscode.UIKind.Desktop);
  assert.equal(vscode.env.remoteName, undefined);
  assert.match(process.versions.node, /^\d+\.\d+\.\d+/u);
  assert.match(process.execPath, /[/\\]code$/u);
  const profile = process.env.WLC_VSCODE_PROFILE;
  const extensions = process.env.WLC_VSCODE_EXTENSIONS;
  const opened = process.env.WLC_BROWSER_OPENED;
  const browserProfile = process.env.WLC_CHROMIUM_PROFILE;
  assert.ok(profile && extensions && opened && browserProfile);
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
  await verifyBrowser(browserProfile);

  const response = await fetch(url + "debian.erofs", {
    headers: { Range: "bytes=0-0" },
  });
  assert.equal(response.status, 206);
  assert.equal((await response.arrayBuffer()).byteLength, 1);
  const storage = profile + "/User/globalStorage/" + id + "/node-runtimes";
  await assert.rejects(readdir(storage), { code: "ENOENT" });
  log("Installed VSIX opened Chromium using VS Code's embedded Node.");
};
