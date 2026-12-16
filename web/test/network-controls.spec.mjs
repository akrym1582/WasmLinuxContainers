import { expect, test } from "@playwright/test";

async function fixtures(page, mode) {
  await page.route("**/__wlc/egress", (route) =>
    mode
      ? route.fulfill({
          json: {
            mode,
            entries: mode === "public" ? ["*"] : ["registry.npmjs.org"],
            lan: true,
            path: "/__wlc/wisp/" + "0".repeat(48) + "/",
          },
        })
      : route.fulfill({ status: 404 }),
  );
  await page.route("**/devcontainer/runtime.json", (route) =>
    route.fulfill({ contentType: "application/json", body: "{}" }),
  );
  await page.goto("/");
}

const relay = (page) =>
  page.getByRole("checkbox", { name: /enable outbound relay/i });
const quickStart = (page) =>
  page.getByRole("button", { name: "Start Debian + React Dev Container" });

test("restricted local relay defaults on and can be disabled", async ({
  page,
}) => {
  await fixtures(page, "restricted");
  await expect(relay(page)).toBeChecked();
  await expect(quickStart(page)).toBeEnabled();
  await relay(page).uncheck();
  await expect(quickStart(page)).toBeDisabled();
  await expect(
    page.getByRole("button", { name: "Start Debian", exact: true }),
  ).toBeEnabled();
});

test("public wildcard does not opt a guest in automatically", async ({
  page,
}) => {
  await fixtures(page, "public");
  await expect(relay(page)).toBeVisible();
  await expect(relay(page)).not.toBeChecked();
  await expect(quickStart(page)).toBeDisabled();
});

test("without relay metadata plain Debian remains available and Docker is hidden", async ({
  page,
}) => {
  await fixtures(page, null);
  await expect(
    page.getByRole("button", { name: "Start Debian", exact: true }),
  ).toBeEnabled();
  await expect(relay(page)).toBeHidden();
  await expect(quickStart(page)).toBeHidden();
});
