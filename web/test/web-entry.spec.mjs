import { test, expect } from "@playwright/test";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { stripVTControlCharacters } from "node:util";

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

  await page.evaluate((source) => {
    const commands = {};
    window.errors = [];
    window.closedCount = 0;
    const records = new Map();
    window.created = 0;
    const vscode = {
      env: { sessionId: "window-1" },
      StatusBarAlignment: { Left: 1 },
      workspace: {
        isTrusted: true,
        textDocuments: [],
        workspaceFolders: [],
        onDidChangeWorkspaceFolders(fn) {
          window.changeFolders = fn;
        },
        updateWorkspaceFolders(index, count, folder) {
          this.workspaceFolders.splice(index, count, folder);
          return true;
        },
        registerFileSystemProvider(_, fs) {
          window.fs = fs;
        },
      },
      Disposable: class {
        constructor(dispose) {
          this.dispose = dispose;
        }
      },
      FileSystemError: new Proxy({}, { get: () => (s) => Error(s) }),
      commands: {
        async executeCommand() {},
        registerCommand(id, fn) {
          commands[id] = fn;
        },
      },
      // The packaged workspace test server already roots URLs at out/browser-web.
      Uri: {
        parse: () => ({ scheme: "wlc", path: "/" }),
        joinPath: (_root, ...parts) =>
          _root?.scheme === "wlc"
            ? {
                scheme: "wlc",
                path: _root.path.replace(/\/$/, "") + "/" + parts.join("/"),
              }
            : new URL(parts.slice(2).join("/"), location.href),
      },
      EventEmitter: class {
        event = (fn) => (this.listener = fn);
        fire(data) {
          this.listener?.(data);
        }
        dispose() {}
      },
      window: {
        createStatusBarItem: () => (window.bar = { show() {} }),
        createOutputChannel: () => ({ appendLine() {} }),
        showErrorMessage: (message) => window.errors.push(message),
        createTerminal({ pty }) {
          window.created++;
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
      if (id !== "vscode") throw Error("Unexpected import " + id);
      return vscode;
    });
    window.activate = () =>
      api.activate({
        subscriptions: [],
        globalState: {
          get: (key) => records.get(key),
          async update(key, value) {
            if (value === undefined) records.delete(key);
            else records.set(key, value);
          },
        },
      });
    window.activate();
    window.enterDebian = () => commands["wasmLinuxContainers.openInDebian"]();
    window.records = records;
    window.start = commands["wasmLinuxContainers.start"];
    window.stopGuest = commands["wasmLinuxContainers.stop"];
  }, code);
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
  // Fail just the second boot's image probe while Start races a clean Stop.
  // A subsequent Start must recover without a delay or storage reset.
  let failedRange;
  await page.route(
    "**/debian.erofs",
    async (route) => {
      failedRange = route.request().headers().range;
      await route.abort("failed");
    },
    { times: 1 },
  );
  await page.evaluate(() => Promise.all([window.stopGuest(), window.start()]));
  await page.waitForFunction(() => window.closedCount === 5);
  expect(failedRange).toBe("bytes=0-1");
  expect(await page.evaluate(() => window.errors.splice(0))).toEqual([
    expect.stringContaining("Failed to fetch"),
  ]);
  await expect.poll(() => page.workers().length).toBe(0);
  await expect
    .poll(() =>
      page.evaluate(async () =>
        (await navigator.locks.query()).held.some(
          (lock) => lock.name === "wlc-browser-debian-v1",
        ),
      ),
    )
    .toBe(false);
  await page.evaluate(() => window.start());

  await page.waitForFunction(() => window.output.includes("$ "), null, {
    timeout: 60000,
  });
  await page.evaluate(() => window.pty.handleInput("cat marker\r"));
  await page.waitForFunction(() => /\nsaved\r?\n/.test(window.output));
  await page.evaluate(() => window.stopGuest());
  expect(await page.evaluate(() => window.errors)).toEqual([]);
  expect(foreign).toEqual([]);
});

test("a late folder event cannot retry a failed Explorer boot", async ({
  page,
}) => {
  await host(page);
  await page.route("**/vscode-worker.mjs", (route) =>
    route.fulfill({
      contentType: "text/javascript",
      body: 'postMessage({error:"Boot failed",closed:true})',
    }),
  );
  await page.evaluate(async () => {
    await window.enterDebian();
    await window.fs.stat({ scheme: "wlc", path: "/" }).catch(() => {});
    await window.changeFolders();
  });
  expect(
    await page.evaluate(() => [
      window.created,
      window.records.size,
      window.errors.length,
    ]),
  ).toEqual([1, 0, 1]);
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
  await page.evaluate(async () => {
    await window.enterDebian();
    await window.changeFolders();
    await window.changeFolders();
    if (
      window.created !== 1 ||
      window.records.size ||
      !window.bar.text.endsWith("Starting")
    )
      throw Error("Same-host handoff failed");
  });
  await page.clock.fastForward(151000);
  expect(await page.evaluate(() => window.bar.text)).toContain("Failed");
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
  await page.evaluate(async () => {
    await Promise.all([window.enterDebian(), window.enterDebian()]);
    if (window.records.size !== 1 || window.created)
      throw Error("Expected a single handoff");
    window.activate();
    await window.enterDebian();
    await window.enterDebian();
    if (window.records.size || window.created !== 1)
      throw Error("Duplicate start");
  });
  await page.waitForFunction(
    () => window.bar.text.endsWith("Connected"),
    null,
    { timeout: 90000 },
  );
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
  await page.evaluate(async () => {
    await window.fs.writeFile(
      { scheme: "wlc", path: "/Unchanged.csproj" },
      new TextEncoder().encode("<Project />"),
      { create: true, overwrite: false },
    );
    await window.fs.readDirectory({ scheme: "wlc", path: "/" });
    window.changes = [];
    window.fs.onDidChangeFile((events) =>
      window.changes.push(...events.map((e) => [e.uri.path, e.type])),
    );
    window.watch = window.fs.watch({ scheme: "wlc", path: "/" });
    window.pty.handleInput("touch from-terminal\r");
  });
  await page.waitForFunction(
    () =>
      window.changes.some(
        ([path, type]) => path === "/from-terminal" && type === 2,
      ),
    null,
    { timeout: 30000 },
  );
  await page.evaluate(() =>
    window.pty.handleInput("mv from-terminal renamed\r"),
  );
  await page.waitForFunction(
    () =>
      window.changes.some(([path, type]) => path === "/renamed" && type === 2),
    null,
    { timeout: 30000 },
  );
  await page.evaluate(() => window.pty.handleInput("rm renamed\r"));
  await page.waitForFunction(
    () =>
      window.changes.some(([path, type]) => path === "/renamed" && type === 3),
    null,
    { timeout: 30000 },
  );
  expect(
    await page.evaluate(() =>
      window.changes.filter(([path]) => path === "/Unchanged.csproj"),
    ),
  ).toEqual([]);
  const mode = await page.evaluate(async () => {
    window.watch.dispose();
    const folder = "snapshot",
      root = { scheme: "wlc", path: "/" + folder },
      file = { scheme: "wlc", path: "/snapshot/run" };
    await window.fs.createDirectory(root);
    await window.fs.writeFile(file, new Uint8Array(), {
      create: true,
      overwrite: false,
      executable: true,
    });
    await window.fs.writeFile(file, new TextEncoder().encode("echo test"), {
      create: false,
      overwrite: true,
    });
    await window.pty.request({ op: "initGit", folder, base: "a".repeat(40) });
    const { entries } = await window.pty.request({ op: "gitTree", folder });
    await window.fs.rename(
      file,
      { scheme: "wlc", path: "/snapshot/Run" },
      { overwrite: false },
    );
    await window.fs.delete(root, { recursive: true });
    return entries[0].mode;
  });
  expect(mode).toBe("100755");
  await page.evaluate(() => window.stopGuest());
  await page.evaluate(() => window.start());
  expect(
    await page.evaluate(async () =>
      new TextDecoder().decode(await window.fs.readFile(window.file)),
    ),
  ).toBe("changed\n");
  await page.evaluate(() => window.stopGuest());
});

// Opt-in. Use only a reviewed local fixture lock. Project lifecycle scripts
// run inside a fresh, offline Debian disk in this disposable browser context.
test("guest npm offline and stateful Vite updates", async ({ page }) => {
  const lock = process.env.WLC_TEST_REACT_LOCK;
  test.skip(!lock, "Requires the reviewed verification fixture lockfile");
  test.setTimeout(900000);
  const files = { "package-lock.json": await readFile(lock, "utf8") };
  for (const file of [
    "App.jsx",
    "main.jsx",
    "vite.config.mjs",
    "package.json",
    "index.html",
  ])
    files[file] = await readFile(
      new URL("./fixtures/development/" + file, import.meta.url),
      "utf8",
    );
  await host(page);
  await page.evaluate(async (files) => {
    await window.start();
    await window.fs.createDirectory({ scheme: "wlc", path: "/react" });
    for (const [name, source] of Object.entries(files))
      await window.fs.writeFile(
        { scheme: "wlc", path: "/react/" + name },
        new TextEncoder().encode(source),
        { create: true, overwrite: false },
      );
    await window.pty.request({ op: "restore", folder: "react" });
    await window.pty.request({ op: "dev", folder: "react", port: 5179 });
  }, files);
  // npm echoes --port before the server listens. Vite highlights the port
  // inside the URL with ANSI codes on a real PTY.
  await expect
    .poll(
      async () =>
        stripVTControlCharacters(await page.evaluate(() => window.output)),
      { timeout: 100000 },
    )
    .toContain("http://127.0.0.1:5179/");
  await page.evaluate(async () => {
    const frame = document.createElement("iframe");
    frame.sandbox = "allow-scripts";
    document.body.replaceChildren(frame);
    const preview = crypto.randomUUID(),
      port = 5179;
    window.pty.previewEvents.event((data) =>
      frame.contentWindow.postMessage(data, "*"),
    );
    window.addEventListener("message", async (event) => {
      if (event.source !== frame.contentWindow) return;
      const { kind, id, path, method, mime, bytes, text } = event.data;
      if (!["open", "close", "http", "send"].includes(kind)) return;
      const response = await window.pty.request(
        { op: kind, preview, socket: id, path, method, mime, port, text },
        bytes,
      );
      if (kind === "http")
        frame.contentWindow.postMessage({ ...response, id }, "*");
    });
    const script = await (await fetch("/preview-client.mjs")).text();
    frame.srcdoc =
      '<body><script type="module">window.guestPort=5179;' +
      script +
      "</script>";
  });
  const child = page.frameLocator("iframe");
  await child.getByText("Test 0").click({ timeout: 120000 });
  await expect(child.getByText("Test 1")).toBeVisible();
  await page.evaluate(
    (source) =>
      window.fs.writeFile(
        { scheme: "wlc", path: "/react/App.jsx" },
        new TextEncoder().encode(source.replace("Test", "Updated")),
        { create: false, overwrite: true },
      ),
    files["App.jsx"],
  );
  await expect(child.getByText("Updated 1")).toBeVisible({ timeout: 45000 });
  await page.evaluate(() => window.stopGuest());
});

// Supply the verified, unmodified plugin and docker save archive out of tree.
test("isolated Compose DNS, SQL and explicit backup across guest shutdown", async ({
  page,
}) => {
  const plugin = process.env.WLC_TEST_COMPOSE_ARM64,
    image = process.env.WLC_TEST_POSTGRES_TAR,
    expected = process.env.WLC_TEST_POSTGRES_SHA256;
  test.skip(
    !plugin || !image || !expected,
    "Requires reviewed ARM64 artifacts",
  );
  test.setTimeout(1800000);
  const config = await readFile(
    new URL("./fixtures/development/compose.yaml", import.meta.url),
    "utf8",
  );
  await host(page);
  for (const restart of [false, true]) {
    await page.evaluate(
      async ({ restart, config }) => {
        await window.start();
        const folder = "lab",
          file = "compose.yaml",
          backup = "dump.sql";
        if (!restart) {
          await window.fs.createDirectory({
            scheme: "wlc",
            path: "/" + folder,
          });
          await window.fs.writeFile(
            { scheme: "wlc", path: "/" + folder + "/" + file },
            new TextEncoder().encode(config),
            { create: true, overwrite: false },
          );
        }
        window.compose = async (action, service = "postgres", args = []) =>
          (
            await window.pty.request({
              op: "compose",
              action,
              service,
              args,
              backup,
              folder,
              file,
            })
          ).content;
      },
      { restart, config },
    );
    for (const [kindOfFile, path] of [
      ["plugin", plugin],
      ["image", image],
    ]) {
      const asset = await readFile(path);
      expect(asset.length).toBeLessThanOrEqual(268435456);
      for (let offset = 0; offset < asset.length; offset += 1048576) {
        const part = asset.subarray(offset, offset + 1048576);
        await page.evaluate(
          ({ request, content }) =>
            window.pty.request(request, Uint8Array.fromBase64(content)),
          {
            request: {
              op: "compose",
              action: "load",
              upload: kindOfFile,
              kindOfFile,
              expected,
              offset,
              last: offset + part.length === asset.length,
            },
            content: part.toString("base64"),
          },
        );
      }
    }
    await page.evaluate(() => window.compose("up"));
    await expect
      .poll(() => page.evaluate(() => window.compose("ps")), {
        timeout: 240000,
        intervals: [4000],
      })
      .toContain("(healthy)");
    const query = (sql) =>
      page.evaluate(
        (sql) =>
          window.compose("exec", "api", [
            "psql",
            "-h",
            "postgres",
            "-U",
            "postgres",
            "-Atc",
            sql,
          ]),
        sql,
      );
    expect((await query("SELECT 1")).trim()).toBe("1");
    if (restart) {
      await page.evaluate(() => window.compose("restore"));
      expect((await query("SELECT value FROM checks")).trim()).toBe("42");
    } else {
      await query("CREATE TABLE checks AS SELECT 42 AS value");
      await page.evaluate(() => window.compose("backup"));
    }
    await page.evaluate(() => window.compose("down"));
    await page.evaluate(() => window.stopGuest());
    expect(await page.evaluate(() => window.errors)).toEqual([]);
  }
});
