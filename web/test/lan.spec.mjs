import { createServer } from "node:http";
import { expect, test } from "@playwright/test";

const address = "192.168.253.19"; // Synthetic loopback alias added only in CI.
const marker = "WLC_TEST_SYNTHETIC_LAN_ENDPOINT";

test("Chromium Debian reaches a host LAN listener only with the relay enabled", async ({
  page,
  request,
}) => {
  const mode = process.env.WLC_TEST_LAN;
  test.skip(
    !["default", "disabled"].includes(mode),
    "Requires dedicated synthetic LAN address.",
  );
  test.setTimeout(120_000);

  const allowLan = mode === "default";
  expect((await (await request.get("/__wlc/egress")).json()).lan).toBe(
    allowLan,
  );
  const fixture = createServer((_request, response) => {
    response.writeHead(200, { "Content-Type": "text/plain" });
    response.end(marker + "\n");
  });
  await new Promise((resolve, reject) => {
    fixture.once("error", reject);
    fixture.listen(0, address, resolve);
  });
  try {
    const endpoint = `http://${address}:${fixture.address().port}/`;
    await page.goto("/");
    const checkbox = page.getByRole("checkbox", {
      name: /enable outbound relay/i,
    });
    await expect(checkbox).toBeChecked();
    await expect(page.locator("#network-scope")).toContainText(
      allowLan ? "private LAN IPv4" : "Private LAN access is off",
    );
    const start = async () => {
      await page
        .getByRole("button", { name: "Start Debian", exact: true })
        .click();
      await expect(page.locator("#status")).toHaveText(
        "Debian is running (aarch64).",
        { timeout: 45_000 },
      );
    };
    const stop = async () => {
      await page
        .getByRole("button", { name: "Stop Debian", exact: true })
        .click();
      await expect(page.locator("#status")).toContainText("Debian stopped.", {
        timeout: 20_000,
      });
    };
    const tryLan = async (phase) => {
      await page.locator("#terminal .xterm-helper-textarea").focus();
      await page.keyboard.type(
        `timeout 6 curl -fsS --max-time 5 '${endpoint}'; printf "WLC_%s_%s\\n" ${phase} "$?"`,
      );
      await page.keyboard.press("Enter");
    };
    const terminal = page.locator("#terminal");

    if (allowLan) {
      await checkbox.uncheck();
      await start();
      await expect(page.locator("#network-pill")).toHaveText(
        "Guest network off",
      );
      await tryLan("OFFLINE");
      await expect(terminal).toContainText(/WLC_OFFLINE_[1-9]/, {
        timeout: 12_000,
      });
      await expect(terminal).not.toContainText(marker);
      await stop();
      await expect(checkbox).not.toBeChecked();
      await page.reload();
      await expect(checkbox).toBeChecked();
    }

    await expect(checkbox).toBeChecked();
    await start();
    await expect(page.locator("#network-pill")).toHaveText(
      allowLan ? "Relay: allowlist + LAN" : "Relay: allowlist",
    );
    await tryLan("RELAY");
    if (allowLan) {
      await expect(terminal).toContainText(marker, { timeout: 12_000 });
      await expect(terminal).toContainText("WLC_RELAY_0");
    } else {
      await expect(terminal).toContainText(/WLC_RELAY_[1-9]/, {
        timeout: 12_000,
      });
      await expect(terminal).not.toContainText(marker);
    }
    await stop();
  } finally {
    fixture.closeAllConnections();
    await new Promise((resolve) => fixture.close(resolve));
  }
});
