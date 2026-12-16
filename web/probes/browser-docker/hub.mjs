import assert from "node:assert/strict";
import {
  mkdtemp,
  mkdir,
  copyFile,
  rm,
  symlink,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { chromium } from "playwright";
import { createServer } from "vite";
import { relayPlugin } from "../../relay/server.mjs";

const probe = dirname(fileURLToPath(import.meta.url));
const web = join(probe, "../..");
const archive = process.argv[2];
const ref =
  "docker.io/library/busybox@sha256:049bef498eca568213ceea298e0548f7c0fdf95aa5fd4e5e69688b8fc4b723a4";
assert.ok(archive, "missing prepared Docker package archive");
assert.match(ref ?? "", /^docker\.io\/library\/busybox@sha256:[a-f0-9]{64}$/u);
const host = "127.0.0.1";
const port = Number(process.env.WLC_HUB_PROBE_PORT ?? "4299");
const origin = `http://${host}:${port}`;
const dir = await mkdtemp(join(tmpdir(), "wlc-hub-browser-"));
let server;
let browser;
try {
  const publicDir = join(dir, "public");
  await mkdir(publicDir);
  for (const asset of ["runtime", "debian.erofs"]) {
    await symlink(join(web, "public", asset), join(publicDir, asset));
  }
  await symlink(archive, join(publicDir, "docker-debian-arm64.tgz"));
  for (const asset of [
    "prepare.sh",
    "daemon.sh",
    "pull-hub.sh",
    "hub-page.mjs",
  ]) {
    await copyFile(join(probe, asset), join(publicDir, asset));
  }
  await writeFile(
    join(dir, "index.html"),
    '<!doctype html><script type="module" src="/hub-page.mjs"></script>',
  );
  server = await createServer({
    configFile: false,
    root: dir,
    publicDir,
    plugins: [
      relayPlugin(undefined, {
        onDenied: (hostname, port) =>
          console.log("Relay denied:", hostname ?? "(non-DNS address)", port),
      }),
    ],
    server: {
      host,
      port,
      strictPort: true,
      hmr: false,
      headers: {
        "Cross-Origin-Opener-Policy": "same-origin",
        "Cross-Origin-Embedder-Policy": "require-corp",
        "X-Content-Type-Options": "nosniff",
      },
    },
  });
  await server.listen();
  const settings = await (await fetch(origin + "/__wlc/egress")).json();
  assert.equal(settings.mode, "restricted");
  assert.ok(settings.entries.includes("auth.docker.io"));
  assert.ok(settings.entries.includes("registry-1.docker.io"));
  console.log("Relay allowlist:", settings.entries.join(", "));
  const executablePath = process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH;
  browser = await chromium.launch(executablePath ? { executablePath } : {});
  const page = await browser.newPage();
  const foreign = [];
  await page.route("**/*", (route) => {
    const href = route.request().url();
    if (href.startsWith(origin + "/")) return route.continue();
    foreign.push(href);
    return route.abort();
  });
  page.on("pageerror", (error) => console.error("Browser:", error.message));
  page.on("console", (message) => console.log(message.text()));
  await page.goto(origin);
  await page.waitForFunction(() => !!window.vm, {}, { timeout: 90000 });
  const result = await page.evaluate(async (reference) => {
    const fs = new window.sdk.MemoryFs();
    for (const name of [
      "docker-debian-arm64.tgz",
      "prepare.sh",
      "daemon.sh",
      "pull-hub.sh",
    ]) {
      const response = await fetch("/" + name, {
        signal: AbortSignal.timeout(120000),
      });
      if (!response.ok) throw Error(name + ": HTTP " + response.status);
      fs.writeFile("/" + name, new Uint8Array(await response.arrayBuffer()));
    }
    await window.vm.mount("/wlc-assets", fs, { readOnly: true });
    const run = async (script, args = []) => {
      const process = await window.vm.spawn(
        "sh",
        ["/wlc-assets/" + script, ...args],
        { user: "root" },
      );
      const decoder = new TextDecoder();
      let output = "";
      const drained = process.output.pipeTo(
        new WritableStream({
          write: (chunk) => {
            const text = decoder.decode(chunk, { stream: true });
            output = (output + text).slice(-16000);
            console.log(text);
          },
        }),
      );
      const ended = await process.ended;
      await drained;
      if (ended.code !== 0)
        throw Error(script + ": " + JSON.stringify(ended) + "\n" + output);
      return output;
    };
    await run("prepare.sh");
    const daemon = await window.vm.spawn("sh", ["/wlc-assets/daemon.sh"], {
      user: "root",
    });
    const daemonText = new TextDecoder();
    void daemon.output
      .pipeTo(
        new WritableStream({
          write: (chunk) =>
            console.log(daemonText.decode(chunk, { stream: true })),
        }),
      )
      .catch(() => {});
    const result = await run("pull-hub.sh", [reference]);
    const denied = await window.vm.exec(
      "curl",
      ["--max-time", "10", "-fsS", "https://example.org/"],
      { signal: AbortSignal.timeout(15000) },
    );
    if (denied.exitCode === 0)
      throw Error(
        "Out-of-allowlist example.org unexpectedly returned a response",
      );
    await window.vm.exec(
      "sh",
      ["-c", 'kill -TERM "$(cat /run/wlc-docker.pid)" && sync'],
      { user: "root" },
    );
    window.vm.write("sudo poweroff\n");
    return result;
  }, ref);
  assert.match(result, /DOCKER_HUB_ARM64_PULL_RUN_OK aarch64/);
  assert.deepEqual(foreign, []);
} finally {
  await browser?.close();
  await server?.close();
  await rm(dir, { recursive: true, force: true });
}
