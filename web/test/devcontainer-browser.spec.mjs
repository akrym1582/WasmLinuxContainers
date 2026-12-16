import { expect, test } from "@playwright/test";

test.skip(
  process.env.WLC_TEST_DEVCONTAINER !== "1",
  "Requires prepared Docker assets and the local relay.",
);

test("real ARM64 Dev Container builds the saved React source", async ({
  page,
  context,
  baseURL,
}) => {
  test.setTimeout(420_000);
  const external = [];
  await context.route("**/*", (route) => {
    const url = route.request().url();
    if (url.startsWith(baseURL + "/") || url.startsWith("data:"))
      return route.continue();
    external.push(url);
    return route.abort();
  });
  await page.goto("/");
  await expect(
    page.getByLabel("Enable outbound relay for this boot"),
  ).toBeChecked();
  if (process.env.WLC_TEST_PACKAGED_EXTENSION) {
    await page
      .getByRole("button", {
        name: "Start Debian + React Dev Container",
        exact: true,
      })
      .click();
  } else {
    await page
      .getByLabel("Enable the experimental React Dev Container for this boot")
      .check();
    await page
      .getByRole("button", { name: "Start Debian", exact: true })
      .click();
    await expect(page.locator("#status")).toHaveText(
      "Debian is running (aarch64).",
      { timeout: 60_000 },
    );
    const startContainer = page.getByRole("button", {
      name: "Start React Dev Container",
      exact: true,
    });
    const terminal = page.locator("#terminal");
    async function typeCommand(command) {
      await page.locator("#terminal .xterm-helper-textarea").focus();
      await page.keyboard.type(command);
      await page.keyboard.press("Enter");
    }
    const lab = "/tmp/wlc-browser-devcontainer";
    await typeCommand(
      `sudo mkdir -p ${lab} && sudo mount -t tmpfs -o size=1m wlc-test-existing ${lab} && printf "EXISTING_%s_READY\\n" MOUNT`,
    );
    await expect(terminal).toContainText("EXISTING_MOUNT_READY");
    await startContainer.click();
    await expect(page.locator("#preview-status")).toContainText(
      "Docker workspace already mounted",
      { timeout: 90_000 },
    );
    await typeCommand(
      `sudo umount ${lab} && printf "EXISTING_%s_PRESERVED\\n" MOUNT`,
    );
    await expect(terminal).toContainText("EXISTING_MOUNT_PRESERVED");
    await startContainer.click();
  }
  await expect
    .poll(
      async () => {
        const status = await page.locator("#preview-status").textContent();
        if (/failed|cancelled/iu.test(status)) throw new Error(status);
        return status;
      },
      { timeout: 250_000, intervals: [300, 1_000, 3_000] },
    )
    .toContain("Container build loaded.");
  await expect(page.locator("#status")).toContainText(
    "Linux ARM64, guest port 5173",
  );
  const source = page.getByRole("textbox", {
    name: "devcontainer/src/App.jsx source",
  });
  await source.fill(
    'import React from "react";\nexport default function App() { return <h1>Saved in the ARM64 Dev Container</h1>; }\n',
  );
  await page.getByRole("button", { name: "Save file", exact: true }).click();
  await expect(page.locator("#status")).toContainText(
    "Saved devcontainer/src/App.jsx",
  );
  await page
    .getByRole("button", { name: "Build container preview", exact: true })
    .click();
  const inner = page
    .frameLocator("#preview")
    .frameLocator('iframe[title="React app"]');
  await expect(
    inner.getByRole("heading", { name: "Saved in the ARM64 Dev Container" }),
  ).toBeVisible({ timeout: 100_000 });
  await page.getByRole("button", { name: "Stop Debian", exact: true }).click();
  await expect(page.locator("#status")).toContainText(
    "Saved files stay in this browser.",
    { timeout: 30_000 },
  );
  await page.reload();
  await page.getByRole("button", { name: "Start Debian", exact: true }).click();
  await expect(page.locator("#status")).toHaveText(
    "Debian is running (aarch64).",
    { timeout: 60_000 },
  );
  await page
    .getByLabel("Workspace file")
    .selectOption("devcontainer/src/App.jsx");
  await expect(source).toHaveValue(/Saved in the ARM64 Dev Container/u);
  await page.getByRole("button", { name: "Stop Debian", exact: true }).click();
  await expect(page.locator("#status")).toContainText(
    "Saved files stay in this browser.",
    { timeout: 20_000 },
  );
  expect(external).toEqual([]);
});
