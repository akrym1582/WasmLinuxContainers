import { test, expect } from "@playwright/test";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";

const root = process.env.WLC_TEST_PACKAGED_EXTENSION;
test.skip(!root, "Requires the extracted combined VSIX");

// Model only the VS Code API boundary. Use the packaged browser entry,
// native Worker, SDK, Debian image, locks and OPFS in a real Chromium tab.
async function host(page) {
  const manifest = JSON.parse(
    await readFile(resolve(root, "package.json"), "utf8"),
  );
  const code = await readFile(resolve(root, manifest.browser), "utf8");
  await page.goto("/linux.mjs");
  const github = await readFile(resolve(root, "out/github.js"), "utf8");
  await page.evaluate(
    ([source, github]) => {
      const commands = {};
      window.errors = [];
      window.closedCount = 0;
      const vscode = {
        workspace: {
          isTrusted: true,
          textDocuments: [],
          registerFileSystemProvider(_, fs) {
            window.fs = fs;
          },
        },
        FileSystemError: new Proxy({}, { get: () => (s) => Error(s) }),
        commands: {
          registerCommand(id, fn) {
            commands[id] = fn;
          },
        },
        // The packaged workspace test server already roots URLs at out/browser-web.
        Uri: {
          joinPath: (_root, ...parts) =>
            new URL(parts.slice(2).join("/"), location.href),
        },
        EventEmitter: class {
          event = (fn) => (this.listener = fn);
          fire(data) {
            this.listener?.(data);
          }
          dispose() {}
        },
        window: {
          createOutputChannel: () => ({ appendLine() {} }),
          showErrorMessage: (message) => window.errors.push(message),
          createTerminal({ pty }) {
            window.output = "";
            window.pty = pty;
            pty.onDidWrite((s) => (window.output += s));
            pty.onDidClose(() => window.closedCount++);
            let opened = false;
            return {
              show() {
                if (!opened) pty.open();
                opened = true;
              },
            };
          },
        },
      };
      const api = {};
      new Function("exports", "require", source)(api, (id) => {
        if (id === "./github.js") {
          const mod = {};
          new Function("exports", github)(mod);
          return mod;
        }
        if (id !== "vscode") throw Error("Unexpected import " + id);
        return vscode;
      });
      api.activate({ subscriptions: [] });
      window.start = commands["wasmLinuxContainers.start"];
      window.stopGuest = commands["wasmLinuxContainers.stop"];
    },
    [code, github],
  );
}

test("web entry cancels startup, enforces the OPFS lock and restarts", async ({
  page,
  context,
  baseURL,
}) => {
  test.setTimeout(180000);
  const foreign = [];
  await context.route("**/*", (route) => {
    if (new URL(route.request().url()).origin === baseURL)
      return route.continue();
    foreign.push(route.request().url());
    return route.abort();
  });
  const other = await context.newPage();
  await host(page);
  await host(other);

  // Stall module loading, the locked range probe and Git setup after OPFS boot.
  for (const path of [
    "vscode-worker.mjs",
    "debian.erofs",
    "git-runtime/runtime.json",
  ]) {
    const pause = Promise.withResolvers();
    const reached = Promise.withResolvers();
    await page.route(
      "**/" + path,
      async (route) => {
        reached.resolve();
        await pause.promise;
        await route.abort();
      },
      { times: 1 },
    );
    await page.evaluate(() => window.start());
    await reached.promise;
    try {
      await page.evaluate(() => window.stopGuest());
    } finally {
      pause.resolve();
    }
  }
  expect(await page.evaluate(() => window.closedCount)).toBe(3);
  await page.evaluate(() => window.start());
  await page.waitForFunction(() => window.output.includes("$ "), null, {
    timeout: 75000,
  });
  await other.evaluate(() => window.start());
  await other.waitForFunction(() => window.closedCount === 1);
  expect(await other.evaluate(() => window.errors)).toEqual([
    expect.stringContaining("already open in another tab"),
  ]);
  await page.evaluate(() =>
    window.pty.handleInput("echo saved > marker; uname -m\r"),
  );
  await page.waitForFunction(() => /\naarch64\r?\n/.test(window.output));
  await page.evaluate(() => Promise.all([window.stopGuest(), window.start()]));
  await page.waitForFunction(() => window.output.includes("$ "), null, {
    timeout: 60000,
  });
  await page.evaluate(() => window.pty.handleInput("cat marker\r"));
  await page.waitForFunction(() => /\nsaved\r?\n/.test(window.output));
  await page.evaluate(() => window.stopGuest());
  expect(await page.evaluate(() => window.errors)).toEqual([]);
  expect(foreign).toEqual([]);
});

test("a silent worker cannot strand startup or Stop", async ({ page }) => {
  await host(page);
  await page.clock.install();
  // Simulate an import which never settles and a worker that never acknowledges Stop.
  await page.route(
    "**/vscode-worker.mjs",
    (route) =>
      route.fulfill({
        contentType: "text/javascript",
        body: "",
        status: 200,
      }),
    { times: 1 },
  );
  await page.evaluate(() => window.start());
  await page.clock.fastForward(151000);
  await page.route("**/vscode-worker.mjs", (route) =>
    route.fulfill({
      contentType: "text/javascript",
      body: "onmessage = () => postMessage({ stage: 'waiting', output: 'waiting' }); postMessage({ ready: true });",
    }),
  );
  await page.evaluate(() => window.start());
  await page.waitForFunction(() => window.output.includes("waiting"));
  await page.evaluate(() => {
    window.stopped = window.stopGuest();
  });
  await page.clock.fastForward(21000);
  await page.evaluate(() => window.stopped);
  expect(await page.evaluate(() => window.closedCount)).toBe(2);
  expect(await page.evaluate(() => window.errors)).toEqual([
    expect.stringContaining("startup timed out"),
    expect.stringContaining("Shutdown timed out"),
  ]);
});

test("hidden range headers use one pinned download per boot and retain OPFS", async ({
  page,
}) => {
  test.setTimeout(180000);
  await host(page);
  const requests = [];
  await page.route("**/debian.erofs*", async (route) => {
    const range = route.request().headers().range;
    requests.push(range);
    if (!range) return route.continue();
    const response = await route.fetch();
    const headers = response.headers();
    delete headers["content-range"];
    await route.fulfill({ status: 206, headers, body: await response.body() });
  });
  for (const command of ["echo pinned > marker; cat marker", "cat marker"]) {
    await page.evaluate(() => window.start());
    await page.waitForFunction(
      () => window.output.includes("$ ") || window.errors.length,
      null,
      { timeout: 75000 },
    );
    expect(await page.evaluate(() => window.errors)).toEqual([]);
    await page.evaluate(
      (command) => window.pty.handleInput(command + "\r"),
      command,
    );
    await page.waitForFunction(() => /\npinned\r?\n/.test(window.output));
    await page.evaluate(() => window.stopGuest());
  }
  expect(requests).toEqual(["bytes=0-1", undefined, "bytes=0-1", undefined]);
  expect(await page.evaluate(() => window.errors)).toEqual([]);
});

test("the web image fallback rejects a bad range, truncation, overflow and corruption", async ({
  page,
}) => {
  await host(page);
  // Keep invalid test inputs inside the browser. None should reach createKernel.
  const result = await page.evaluate(async () => {
    const { verifiedImage } = await import("/vscode-image.mjs");
    const { bootLinux } = await import("/linux.mjs");
    const size = 77_791_232;
    const errors = [];
    const signal = new AbortController().signal;
    const original = window.fetch;
    try {
      window.fetch = async () =>
        new Response("xx", {
          status: 206,
          headers: { "Content-Range": "bytes 0-1/42" },
        });
      try {
        await bootLinux(
          () => {},
          signal,
          undefined,
          undefined,
          () => {
            throw Error("unexpected fallback");
          },
        );
      } catch (e) {
        errors.push(e.message);
      }
      for (const length of [2, size + 1, size]) {
        window.fetch = async (url, opts) => {
          if (
            url.href !== location.origin + "/debian.erofs" ||
            opts.redirect !== "error" ||
            opts.credentials !== "omit"
          )
            throw Error("unsafe fetch");
          // Model a decoded response with a smaller wire Content-Length.
          // It still must reach the decoded length and checksum checks.
          return new Response(new Uint8Array(length), {
            headers: { "Content-Length": "1" },
          });
        };
        try {
          await verifiedImage(signal);
        } catch (e) {
          errors.push(e.message);
        }
      }
    } finally {
      window.fetch = original;
    }
    return errors;
  });
  expect(result).toEqual([
    expect.stringContaining("range requests are disabled"),
    expect.stringContaining("Incomplete"),
    expect.stringContaining("exceeds"),
    expect.stringContaining("SHA-256"),
  ]);
});

test("Explorer shares binary files and refuses stale writes", async ({
  page,
}) => {
  test.setTimeout(180000);
  await host(page);
  await page.evaluate(() => window.start());
  await page.waitForFunction(() => window.output.includes("$ "), null, {
    timeout: 90000,
  });
  const bytes = await page.evaluate(async () => {
    const file = (window.file = { scheme: "wlc", path: "/日本 語" });
    const bytes = new Uint8Array(70000);
    bytes[69999] = 255;
    await window.fs.writeFile(file, bytes, { create: true, overwrite: false });
    const data = await window.fs.readFile(file);
    return [
      data.length,
      data.at(-1),
      (await window.fs.readDirectory({ scheme: "wlc", path: "/" })).some(
        ([name]) => name === "日本 語",
      ),
    ];
  });
  expect(bytes).toEqual([70000, 255, true]);
  await page.evaluate(() =>
    window.pty.handleInput(
      "wc -c < '日本 語'; echo changed > '日本 語'; ln -s /tmp escape; echo done\r",
    ),
  );
  await page.waitForFunction(() => /\n70000\r?\ndone/.test(window.output));
  await expect(
    page.evaluate(() =>
      window.fs.writeFile(window.file, new Uint8Array(), {
        create: true,
        overwrite: true,
      }),
    ),
  ).rejects.toThrow("Changed in Debian");
  await expect(
    page.evaluate(() =>
      window.fs.stat({ scheme: "wlc", path: "/escape/test" }),
    ),
  ).rejects.toThrow();
  await page.evaluate(() => window.stopGuest());
  await page.evaluate(() => window.start());
  expect(
    await page.evaluate(async () =>
      new TextDecoder().decode(await window.fs.readFile(window.file)),
    ),
  ).toBe("changed\n");
  await page.evaluate(() => window.stopGuest());
});
