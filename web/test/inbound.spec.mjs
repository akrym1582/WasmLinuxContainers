import { expect, test } from "@playwright/test";

test("packaged Chromium Debian independently forwards Vite and an API with outbound disabled", async ({
  page,
  context,
  request,
}) => {
  test.skip(
    !process.env.WLC_TEST_PACKAGED_EXTENSION,
    "Needs the packaged loopback launcher.",
  );
  test.setTimeout(270_000);
  await page.goto("/");
  await page.getByRole("button", { name: "Start Debian", exact: true }).click();
  await expect(page.locator("#status")).toContainText("Debian is running", {
    timeout: 45_000,
  });
  await expect(page.locator("#network-pill")).toHaveText("Guest network off");
  await page.getByRole("button", { name: "Set up React/Vite" }).click();
  await expect(
    page.getByRole("button", { name: "Build React preview" }),
  ).toBeEnabled({ timeout: 120_000 });
  const shell = page.locator("#terminal .xterm-helper-textarea");
  const run = async (cmd) => {
    await page.bringToFront();
    await shell.focus();
    await page.keyboard.type(cmd);
    await page.keyboard.press("Enter");
  };
  await run(
    'cd react && PATH="$PWD/.node/bin:$PATH" CHOKIDAR_USEPOLLING=true CHOKIDAR_INTERVAL=300 npm run dev -- --host 127.0.0.1 > /tmp/wlc-hmr.log 2>&1 &',
  );
  await run(
    `~/workspace/react/.node/bin/node -e 'require("node:http").createServer((_req,res)=>res.end("second guest API")).listen(3001,"127.0.0.1")' > /tmp/wlc-api.log 2>&1 &`,
  );
  const portInput = page.getByRole("spinbutton", {
    name: "Guest port",
    exact: true,
  });
  const forward = async (port) => {
    await portInput.fill(String(port));
    await page
      .getByRole("button", { name: "Forward guest port", exact: true })
      .click();
    const item = page.locator(`[data-guest-port="${port}"]`).getByRole("link");
    await expect(item).toBeVisible();
    return item;
  };
  const link = await forward(5173);
  const api = await forward(3001);
  const apiUrl = await api.getAttribute("href");
  await expect
    .poll(async () => (await request.get(apiUrl)).text())
    .toBe("second guest API");
  await forward(3333);
  await forward(3334);
  await portInput.fill("3335");
  await page
    .getByRole("button", { name: "Forward guest port", exact: true })
    .click();
  await expect(
    page.getByText("Stop a forward before opening a fifth."),
  ).toBeVisible();
  await page
    .getByRole("button", {
      name: "Stop forwarding guest port 3333",
      exact: true,
    })
    .click();
  await page
    .getByRole("button", {
      name: "Stop forwarding guest port 3334",
      exact: true,
    })
    .click();
  const url = await link.getAttribute("href");
  expect(new URL(url).origin).not.toBe(new URL(page.url()).origin);
  expect(new URL(url).origin).not.toBe(new URL(apiUrl).origin);
  await expect
    .poll(async () => (await request.get(url)).status(), { timeout: 30_000 })
    .toBe(200);
  const forwardedHost = new URL(url).host;
  const hmrFrames = [];
  context.on("page", (target) => {
    target.on("websocket", (socket) => {
      if (new URL(socket.url()).host !== forwardedHost) return;
      socket.on("framereceived", ({ payload }) => {
        try {
          hmrFrames.push(JSON.parse(payload.toString()));
        } catch {
          // Ignore non-JSON frames; only Vite's typed packets count.
        }
      });
    });
  });
  const popup = context.waitForEvent("page");
  await link.click();
  const app = await popup;
  await expect(app).toHaveURL(url);
  await expect(app.getByRole("heading")).toHaveText(
    "React runs inside browser Debian",
  );
  // HTTP and first paint can finish before Vite's asynchronous WebSocket
  // handshake. An edit before "connected" may not reach that browser.
  await expect
    .poll(() => hmrFrames.some((frame) => frame?.type === "connected"), {
      timeout: 30_000,
      message: "the forwarded app receives Vite's WebSocket handshake",
    })
    .toBe(true);
  await app.evaluate(() => {
    window.wlcHmrSentinel = "same document";
  });
  await run(
    "printf '\\nbody { background: rgb(2, 97, 43) !important; }\\n' >> ~/workspace/react/src/style.css && printf 'WLC_%s\\n' CSS_WRITTEN",
  );
  await expect(page.locator("#terminal")).toContainText("WLC_CSS_WRITTEN");
  await expect
    .poll(
      () =>
        hmrFrames.some(
          (frame) =>
            frame?.type === "update" &&
            frame.updates?.some(
              ({ path, acceptedPath }) =>
                path === "/src/style.css" || acceptedPath === "/src/style.css",
            ),
        ),
      { timeout: 30_000, message: "Vite broadcasts the updated CSS module" },
    )
    .toBe(true);
  await expect
    .poll(
      () =>
        app
          .locator("body")
          .evaluate((el) => getComputedStyle(el).backgroundColor),
      { timeout: 30_000 },
    )
    .toBe("rgb(2, 97, 43)");
  expect(await app.evaluate(() => window.wlcHmrSentinel)).toBe("same document");
  expect(
    (
      await request.get(url, { headers: { Origin: "http://example.org" } })
    ).status(),
  ).toBe(403);
  await page
    .getByRole("button", {
      name: "Stop forwarding guest port 5173",
      exact: true,
    })
    .click();
  await expect(link).toBeHidden();
  await expect
    .poll(async () => {
      try {
        await request.get(url, { timeout: 1000 });
        return false;
      } catch {
        return true;
      }
    })
    .toBe(true);
  expect(await (await request.get(apiUrl)).text()).toBe("second guest API");
  const reopenedUrl = await (await forward(5173)).getAttribute("href");
  expect(reopenedUrl).not.toBe(url);
  expect((await request.get(reopenedUrl)).status()).toBe(200);
  await page.reload();
  await expect
    .poll(async () => {
      try {
        await request.get(apiUrl, { timeout: 1000 });
        return false;
      } catch {
        return true;
      }
    })
    .toBe(true);
  await expect
    .poll(async () => {
      try {
        await request.get(reopenedUrl, { timeout: 1000 });
        return false;
      } catch {
        return true;
      }
    })
    .toBe(true);
});
