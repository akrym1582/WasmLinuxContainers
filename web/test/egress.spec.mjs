import { expect, test } from "@playwright/test";
import { WebSocket } from "ws";

test("Chromium Debian: default egress allows npm and Git service hosts, blocks others", async ({
  page,
  request,
}) => {
  test.skip(
    !process.env.WLC_TEST_EGRESS,
    "Optional integration needs access to npm, GitHub, and Azure Repos.",
  );
  test.setTimeout(150_000);
  const config = await (await request.get("/__wlc/egress")).json();
  expect(config.entries).toEqual([
    "registry.npmjs.org",
    "registry-1.docker.io",
    "auth.docker.io",
    "production.cloudfront.docker.com",
    "docker-images-prod.s3.dualstack.us-east-1.amazonaws.com",
    "docker-images-prod.6aa30f8b08e16409b46e0173d6de2f56.r2.cloudflarestorage.com",
    "github.com",
    "dev.azure.com",
  ]);
  // The browser's origin must match the local relay. No public/open proxy.
  const rejected = await new Promise((resolve, reject) => {
    const socket = new WebSocket("ws://127.0.0.1:4173" + config.path, {
      origin: "http://example.invalid",
      handshakeTimeout: 3_000,
    });
    socket.once("unexpected-response", (_req, res) => {
      res.resume();
      resolve(res.statusCode === 403);
    });
    socket.once("open", () => {
      socket.close();
      resolve(false);
    });
    socket.once("error", reject);
  });
  expect(rejected).toBe(true);

  await page.goto("/");
  const checkbox = page.getByRole("checkbox", {
    name: /enable outbound relay/i,
  });
  await expect(checkbox).toBeChecked();
  await page.getByRole("button", { name: "Start Debian", exact: true }).click();
  await expect(page.locator("#status")).toHaveText(
    "Debian is running (aarch64).",
    { timeout: 45_000 },
  );
  await expect(page.locator("#network-pill")).toHaveText(
    "Relay: allowlist + LAN",
  );

  const pty = page.locator("#terminal .xterm-helper-textarea");
  const terminal = page.locator("#terminal");
  const command = async (text) => {
    await pty.focus();
    await page.keyboard.type(text);
    await page.keyboard.press("Enter");
  };
  await command(
    'timeout 15 curl -fsS https://registry.npmjs.org/-/ping >/dev/null && printf "WLC_%s_OK\\n" ALLOW || printf "WLC_%s_FAIL\\n" ALLOW',
  );
  await expect(terminal).toContainText("WLC_ALLOW_OK", { timeout: 25_000 });
  // Smart Git discovery endpoints confirm HTTPS from the Debian guest, not
  // browser navigation, a login-page redirect, or an authenticated Git push.
  for (const [provider, url] of [
    [
      "GITHUB",
      "https://github.com/octocat/Hello-World.git/info/refs?service=git-upload-pack",
    ],
    [
      "AZURE",
      "https://dev.azure.com/samueltorresfv/_git/covid19_data_driven_transmission_model/info/refs?service=git-upload-pack",
    ],
  ]) {
    await command(
      `timeout 20 curl -fsS '${url}' | grep -aq 'service=git-upload-pack' && printf "WLC_%s_OK\\n" ${provider} || printf "WLC_%s_FAIL\\n" ${provider}`,
    );
    await expect(terminal).toContainText(`WLC_${provider}_OK`, {
      timeout: 25_000,
    });
  }
  await command(
    'timeout 10 curl -fsS https://example.org/ >/dev/null; printf "WLC_%s_%s\\n" DENY "$?"',
  );
  await expect(terminal).toContainText(/WLC_DENY_[1-9]/, { timeout: 20_000 });
  await page.getByRole("button", { name: "Stop Debian", exact: true }).click();
  await expect(page.locator("#network-pill")).toHaveText("Guest network off", {
    timeout: 20_000,
  });
  await expect(checkbox).toBeChecked();
});
