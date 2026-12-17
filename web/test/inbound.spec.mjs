import { expect, test } from "@playwright/test";
import { readFile } from "node:fs/promises";

test("packaged Chromium Debian independently forwards two HTTP services with outbound disabled", async ({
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
  const shell = page.locator("#terminal .xterm-helper-textarea");
  const run = async (cmd) => {
    await page.bringToFront();
    await shell.focus();
    await page.keyboard.insertText(cmd);
    await page.keyboard.press("Enter");
  };
  const server = await readFile(
    new URL("./fixtures/loopback-preview.pl", import.meta.url),
  );
  await run(
    `printf %s '${server.toString("base64")}' | base64 -d > /tmp/wlc-test-preview.pl; printf %s '<h1>First guest service</h1>' > /tmp/wlc-first.html; printf %s 'second guest API' > /tmp/wlc-second.html; perl /tmp/wlc-test-preview.pl 5173 /tmp/wlc-first.html >/tmp/wlc-first.log 2>&1 & perl /tmp/wlc-test-preview.pl 3001 /tmp/wlc-second.html >/tmp/wlc-second.log 2>&1 &`,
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
  const popup = context.waitForEvent("page");
  await link.click();
  const app = await popup;
  await expect(app).toHaveURL(url);
  await expect(app.getByRole("heading")).toHaveText("First guest service");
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
