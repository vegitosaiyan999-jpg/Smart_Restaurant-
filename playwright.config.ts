import { defineConfig, devices } from "@playwright/test";
import { E2E_BASE_URL, E2E_PORT, e2eDatabaseUrl } from "./playwright/test-db";

/**
 * Smart Restaurant OS — Playwright E2E configuration.
 *
 * Browser tests run against the ISOLATED `smart_restaurant_test` database (never
 * the main database). The web server and the Socket.IO realtime server are both
 * started by `npm run e2e:server` with the test database injected via `env`.
 */
export default defineConfig({
  testDir: "./tests",
  outputDir: "./test-results",
  timeout: 45_000,
  expect: { timeout: 10_000 },
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 2 : 1,
  workers: process.env.CI ? 2 : 2,
  fullyParallel: false,
  reporter: [
    ["list"],
    ["html", { outputFolder: "playwright-report", open: "never" }],
  ],
  use: {
    baseURL: E2E_BASE_URL,
    screenshot: "only-on-failure",
    trace: "retain-on-failure",
    video: "retain-on-failure",
    actionTimeout: 15_000,
    navigationTimeout: 30_000,
  },
  projects: [
    {
      name: "desktop",
      use: {
        ...devices["Desktop Chrome"],
        viewport: { width: 1440, height: 900 },
      },
    },
    {
      name: "mobile",
      use: { ...devices["Mobile Chrome"] },
    },
  ],
  webServer: {
    command: "npm run e2e:server",
    url: E2E_BASE_URL,
    reuseExistingServer: !process.env.CI,
    timeout: 180_000,
    env: {
      DATABASE_URL: e2eDatabaseUrl(),
      REALTIME_PORT: "3001",
      REALTIME_INTERNAL_URL: "http://127.0.0.1:3001",
      SOCKET_CORS_ORIGIN: `${E2E_BASE_URL},http://localhost:${E2E_PORT},http://localhost:3000,http://127.0.0.1:3000`,
      NEXT_PUBLIC_APP_URL: E2E_BASE_URL,
    },
  },
  globalSetup: "./playwright/global-setup.ts",
});