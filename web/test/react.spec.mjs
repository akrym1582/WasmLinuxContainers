import { expect, test } from "@playwright/test";

test("Debian React starter: install, run, edit, rebuild and reopen", async ({
  context,
  page,
  baseURL,
}) => {
  test.setTimeout(290_000);
  const foreign = [];
  let starterDownloads = 0;
  await context.route("**/*", (route) => {
    const url = new URL(route.request().url());
    if (url.origin === baseURL) {
      if (url.pathname === "/react-starter.tgz") starterDownloads++;
      return route.continue();
    }
    foreign.push(url.href);
    return route.abort();
  });
  const start = () =>
    page.getByRole("button", { name: "Start Debian", exact: true }).click();
  const stop = () =>
    page.getByRole("button", { name: "Stop Debian", exact: true }).click();
  const app = page
    .frameLocator("#preview")
    .frameLocator('iframe[title="React app"]');
  const status = page.locator("#status");
  const previewStatus = page.locator("#preview-status");
  const file = page.getByRole("textbox", { name: "react/src/App.jsx source" });
  const picker = page.getByLabel("Workspace file");
  const save = () => page.getByRole("button", { name: "Save file" }).click();
  const build = () =>
    page.getByRole("button", { name: "Build React preview" }).click();

  await page.goto("/");
  await start();
  await expect(status).toContainText("running (aarch64)", { timeout: 45_000 });
  const initial = Date.now();
  await page.getByRole("button", { name: "Set up React/Vite" }).click();
  await expect(previewStatus).toHaveText(
    /^(?:React build loaded|React setup\/build failed)/,
    { timeout: 120_000 },
  );
  await expect(previewStatus).toContainText("React build loaded");
  await expect(app.getByRole("heading")).toHaveText(
    "React runs inside browser Debian",
  );
  console.log(`React setup and first render: ${Date.now() - initial} ms`);
  await app.getByRole("button", { name: "Count: 0" }).click();
  await expect(app.getByRole("button")).toHaveText("Count: 1");
  await expect(app.locator("body")).toHaveCSS(
    "background-color",
    "rgb(247, 245, 255)",
  );
  expect(
    await app.locator("body").evaluate(() => {
      try {
        void parent.document;
        return false;
      } catch {
        return true;
      }
    }),
  ).toBe(true);

  await picker.selectOption("react/src/style.css");
  await expect(
    page.getByRole("textbox", { name: "react/src/style.css source" }),
  ).toHaveValue(/#f7f5ff/);
  await picker.selectOption("react/src/App.jsx");
  const modified = (await file.inputValue())
    .replace("React runs inside browser Debian", "Edited React component")
    .replace(
      "<main>",
      '<main><img src="https://example.invalid/blocked-image" alt="" />',
    );
  await file.fill(modified);
  await expect(
    page.getByRole("button", { name: "Build React preview" }),
  ).toBeDisabled();
  await save();
  await expect(status).toContainText("Saved react/src/App.jsx");
  const rebuild = Date.now();
  await build();
  await expect(app.getByRole("heading")).toHaveText("Edited React component", {
    timeout: 55_000,
  });
  console.log(`React rebuild and render: ${Date.now() - rebuild} ms`);

  // A broken edit reports the real Vite error instead of presenting a stale build as success.
  await file.fill("import <invalid;");
  await save();
  await build();
  await expect(previewStatus).toContainText("React build failed:", {
    timeout: 55_000,
  });
  await expect(app.getByRole("heading")).toHaveText("Edited React component");
  await file.fill(modified);
  await save();
  await expect(status).toContainText("Saved react/src/App.jsx");

  await stop();
  await expect(status).toContainText("Saved files stay in this browser.", {
    timeout: 20_000,
  });
  await page.reload();
  await start();
  await expect(status).toContainText("running (aarch64)", { timeout: 45_000 });
  await picker.selectOption("react/src/App.jsx");
  await expect(file).toHaveValue(modified);
  await stop();
  await expect(status).toContainText("Saved files stay in this browser.", {
    timeout: 20_000,
  });
  expect(starterDownloads).toBe(1);
  expect(foreign).toEqual([]);
});
