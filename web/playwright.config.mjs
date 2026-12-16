import { defineConfig } from "@playwright/test";

const executablePath = process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH;
const origin = "http://127.0.0.1:4173";

export default defineConfig({
  testDir: "./test",
  timeout: 120_000,
  expect: { timeout: 15_000 },
  workers: 1,
  use: {
    baseURL: origin,
    browserName: "chromium",
    launchOptions: executablePath ? { executablePath } : {},
  },
  webServer: {
    command: process.env.WLC_TEST_PACKAGED_EXTENSION
      ? "node scripts/serve-packaged-test.mjs"
      : "npm run preview -- --port 4173",
    url: origin,
    timeout: 30_000,
    reuseExistingServer: false,
  },
});
