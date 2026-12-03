import { defineConfig, devices } from "@playwright/test";

/**
 * Run the end-to-end suite against a deployed Ferry (e.g. on Vercel):
 *
 *   FERRY_E2E_URL=https://your-app.vercel.app FERRY_E2E_PASSWORD=… npm run test:e2e:live
 *
 * The password is read from the environment only; the session cookie is stored under test-results/.
 */
const baseURL = process.env.FERRY_E2E_URL;
if (!baseURL) throw new Error("Set FERRY_E2E_URL to the deployment to test.");

export default defineConfig({
  testDir: "tests/e2e",
  timeout: 90_000,
  workers: 2,
  retries: 1,
  reporter: [["list"]],
  globalSetup: "./tests/e2e/live-login.ts",
  use: {
    baseURL,
    storageState: "test-results/.live-auth.json",
    trace: "retain-on-failure",
  },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"], viewport: { width: 1440, height: 900 } } }],
});
