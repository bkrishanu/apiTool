import { defineConfig, devices } from "@playwright/test";

const PORT = Number(process.env.E2E_PORT ?? 3211);

export default defineConfig({
  testDir: "tests/e2e",
  timeout: 60_000,
  fullyParallel: false,
  retries: process.env.CI ? 1 : 0,
  reporter: [["list"]],
  use: {
    baseURL: `http://localhost:${PORT}`,
    trace: "retain-on-failure",
  },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"], viewport: { width: 1440, height: 900 } } }],
  webServer: {
    command: `npx next dev -p ${PORT}`,
    url: `http://localhost:${PORT}`,
    reuseExistingServer: !process.env.CI,
    timeout: 120_000,
    // personal-accounts mode with a local file store; each test signs up its own user
    env: {
      FERRY_LOCAL_DB: "file",
      FERRY_DATA_DIR: ".ferry-data/e2e",
      FERRY_SIGNUP_RATE_LIMIT: "1000",
      FERRY_LOGIN_RATE_LIMIT: "1000",
      FERRY_INVITE_CODE: "e2e-invite",
      FERRY_ENCRYPTION_KEY: "e2e-test-key",
    },
  },
});
