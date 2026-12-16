import { expect, test } from "@playwright/test";

test.skip(
  process.env.WLC_TEST_DEVCONTAINER !== "1",
  "Requires prepared Docker assets and network relay.",
);

test("a non-bundled Debian checkout runs and remains writable in its ARM64 project container", async ({
  page,
}) => {
  test.setTimeout(420_000);
  page.on("dialog", (dialog) => {
    void dialog.accept();
  });
  const start = () =>
    page.getByRole("button", { name: "Start Debian", exact: true }).click();
  const stop = () =>
    page.getByRole("button", { name: "Stop Debian", exact: true }).click();
  await page.goto("/");
  await page.getByLabel("Enable Dev Containers for this boot").check();
  await start();
  await expect(page.locator("#status")).toHaveText(
    "Debian is running (aarch64).",
    { timeout: 60_000 },
  );
  const terminal = page.locator("#terminal");
  const send = async (cmd) => {
    await terminal.locator(".xterm-helper-textarea").focus();
    await page.keyboard.type(cmd);
    await page.keyboard.press("Enter");
  };
  const setup = page.getByRole("button", {
    name: "Start Project Dev Container",
  });
  const folder = page.getByRole("textbox", {
    name: "Project directory in Debian",
  });
  const config = {
    image:
      "docker.io/library/node:24-bookworm-slim@sha256:115c0283a4266dd3efe6c0cd3841738842d8fd66fb8b4fd2eebbaee2ff7d27b8",
    workspaceFolder: "/workspaces/own-code",
    remoteUser: "node",
    forwardPorts: [3000],
  };
  const write = (file, value) =>
    `printf '%s' '${JSON.stringify(value)}' > ${file}`;
  await send("mkdir -p own-code/.devcontainer && ln -s own-code escape-code");
  await send(
    write("own-code/.devcontainer/devcontainer.json", {
      ...config,
      postCreateCommand: "echo do-not-execute",
    }),
  );
  await folder.fill("escape-code");
  await setup.click();
  await expect(page.getByText(/without symlinks/)).toBeVisible();
  await folder.fill("own-code");
  await setup.click();
  await expect(
    page.getByText(/unsupported property.*postCreateCommand/),
  ).toBeVisible();
  await send(write("own-code/.devcontainer/devcontainer.json", config));
  await send(
    "printf 'seed' > own-code/mine.txt; printf 'CHECKOUT_%s\\n' READY",
  );
  await expect(terminal).toContainText("CHECKOUT_READY");
  await setup.click();
  await expect(page.getByText(/Project Dev Container is running/)).toBeVisible({
    timeout: 240_000,
  });
  await expect(terminal).toContainText("[Dev Container shell]");
  const picker = page.getByLabel("Workspace file");
  await expect(picker.locator('option[value="project:mine.txt"]')).toHaveCount(
    1,
  );
  await picker.selectOption("project:mine.txt");
  const editor = page.getByRole("textbox", { name: "mine.txt source" });
  await expect(editor).toHaveValue("seed");
  await editor.fill("browser edit");
  await page.getByRole("button", { name: "Save file", exact: true }).click();
  await expect(page.locator("#status")).toContainText("Saved project:mine.txt");
  await send(
    '[ "$(id -u)" = 1000 ] && [ "$PWD" = /workspaces/own-code ] && [ "$(cat mine.txt)" = "browser edit" ] && printf "saved" > mine.txt && printf "PROJECT_%s\\n" WRITTEN',
  );
  await expect(terminal).toContainText("PROJECT_WRITTEN");
  await editor.fill("must not overwrite a concurrent edit");
  await page.getByRole("button", { name: "Save file", exact: true }).click();
  await expect(page.locator("#status")).toContainText(
    "Project file changed on disk",
  );
  await page.getByRole("button", { name: /Reload file/ }).click();
  await expect(editor).toHaveValue("saved");
  await stop();
  await expect(page.locator("#status")).toContainText(
    "Saved files stay in this browser.",
  );
  await start();
  await expect(page.locator("#status")).toContainText("Debian is running", {
    timeout: 60_000,
  });
  await send(
    '[ "$(cat own-code/mine.txt)" = saved ] && printf "PROJECT_%s\\n" PERSISTED',
  );
  await expect(terminal).toContainText("PROJECT_PERSISTED");
  await stop();
});
