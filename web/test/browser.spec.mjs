import { expect, test } from "@playwright/test";
import { readFile } from "node:fs/promises";

test("real Debian: editor, PTY, passive preview, lock and restart", async ({
  context,
  page,
  baseURL,
}) => {
  const foreign = [];
  await context.route("**/*", (route) => {
    if (new URL(route.request().url()).origin === baseURL)
      return route.continue();
    foreign.push(route.request().url());
    return route.abort();
  });

  const mainStatus = (p) => p.locator("#status");
  const file = page.getByRole("textbox", { name: "index.html source" });
  const frame = page.frameLocator("#preview");
  await page.goto("/");
  await page.getByRole("button", { name: "Start Debian", exact: true }).click();
  await expect(mainStatus(page)).toHaveText("Debian is running (aarch64).", {
    timeout: 45_000,
  });
  await expect(file).toHaveValue("");
  for (const button of [
    "Start sample server",
    "Set up React/Vite",
    "Start React Dev Container",
  ]) {
    await expect(
      page.getByRole("button", { name: button, exact: true }),
    ).toHaveCount(0);
  }

  const other = await context.newPage();
  try {
    await other.goto("/");
    await other
      .getByRole("button", { name: "Start Debian", exact: true })
      .click();
    await expect(mainStatus(other)).toContainText(
      "already open in another tab",
    );
  } finally {
    await other.close();
  }
  await page.bringToFront();

  // The HTTP test fixture is provided by Playwright, never by the product.
  const pty = page.locator("#terminal .xterm-helper-textarea");
  const server = await readFile(
    new URL("./fixtures/loopback-preview.pl", import.meta.url),
  );
  await pty.focus();
  await page.keyboard.insertText(
    `printf %s '${server.toString("base64")}' | base64 -d > /tmp/wlc-test-preview.pl; perl /tmp/wlc-test-preview.pl >/tmp/wlc-test-preview.log 2>&1 &`,
  );
  await page.keyboard.press("Enter");

  const edited = `<!doctype html><meta http-equiv="refresh" content="0;url=https://example.invalid/escape">
<h1>Saved from the editor</h1><img src="https://example.invalid/image">
<a href="https://example.invalid/link">Not a link</a><script>alert("must not run")</script>`;
  await file.fill(edited);
  await page.getByRole("button", { name: "Save file" }).click();
  await expect(mainStatus(page)).toContainText("Saved index.html");
  await expect
    .poll(async () => {
      await page.getByRole("button", { name: "Refresh preview" }).click();
      await expect(
        page.getByRole("button", { name: "Refresh preview" }),
      ).toBeEnabled();
      return frame.getByRole("heading", { level: 1 }).count();
    })
    .toBe(1);
  await expect(frame.getByRole("heading", { level: 1 })).toHaveText(
    "Saved from the editor",
  );
  await expect(
    frame.locator("script, img, a, meta[http-equiv=refresh]"),
  ).toHaveCount(0);

  // The xterm widget provides actual PTY input, not a secondary test-only API.
  await pty.focus();
  await page.keyboard.type(
    "printf '%s\\n' '<h1>Written in the shell</h1>' > index.html",
  );
  await page.keyboard.press("Enter");
  await expect
    .poll(async () => {
      await page.getByRole("button", { name: "Reload file" }).click();
      await expect(mainStatus(page)).toContainText("Reloaded index.html");
      return file.inputValue();
    })
    .toContain("Written in the shell");

  await page.getByRole("button", { name: "Stop Debian", exact: true }).click();
  await expect(mainStatus(page)).toContainText(
    "Debian stopped. Saved files stay in this browser.",
    { timeout: 20_000 },
  );

  await page.reload();
  await page.getByRole("button", { name: "Start Debian", exact: true }).click();
  await expect(mainStatus(page)).toHaveText("Debian is running (aarch64).", {
    timeout: 45_000,
  });
  await expect(file).toHaveValue("<h1>Written in the shell</h1>\n");
  await page.getByRole("button", { name: "Stop Debian", exact: true }).click();
  await expect(mainStatus(page)).toContainText(
    "Debian stopped. Saved files stay in this browser.",
    { timeout: 20_000 },
  );
  expect(foreign).toEqual([]);
});
