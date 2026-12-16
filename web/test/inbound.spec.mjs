import { expect, test } from "@playwright/test";

test("packaged Chromium Debian forwards HTTP and Vite HMR on an isolated origin", async ({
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
  await page.getByRole("button", { name: "Set up React/Vite" }).click();
  await expect(
    page.getByRole("button", { name: "Build React preview" }),
  ).toBeEnabled({ timeout: 120_000 });
  const shell = page.locator("#terminal .xterm-helper-textarea");
  const run = async (cmd) => {
    await shell.focus();
    await page.keyboard.type(cmd);
    await page.keyboard.press("Enter");
  };
  await run(
    'cd react && PATH="$PWD/.node/bin:$PATH" CHOKIDAR_USEPOLLING=true CHOKIDAR_INTERVAL=300 npm run dev -- --host 127.0.0.1 > /tmp/wlc-hmr.log 2>&1 &',
  );
  await page.getByRole("button", { name: "Forward guest port" }).click();
  const link = page.getByRole("link", { name: "Open forwarded app" });
  await expect(link).toBeVisible();
  const url = await link.getAttribute("href");
  expect(new URL(url).origin).not.toBe(new URL(page.url()).origin);
  await expect
    .poll(async () => (await request.get(url)).status(), { timeout: 30_000 })
    .toBe(200);
  const popup = context.waitForEvent("page");
  await link.click();
  const app = await popup;
  await expect(app).toHaveURL(url);
  await expect(app.getByRole("heading")).toHaveText(
    "React runs inside browser Debian",
  );
  await app.evaluate(() => {
    window.wlcHmrSentinel = "same document";
  });
  await run(
    "printf '\\nbody { background: rgb(2, 97, 43) !important; }\\n' >> ~/workspace/react/src/style.css",
  );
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
  await page.getByRole("button", { name: "Stop forwarding" }).click();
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
  await page.getByRole("button", { name: "Stop Debian", exact: true }).click();
});
