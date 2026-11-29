import { defineConfig, devices } from "@playwright/test";

/**
 * E2E tests run against a running stack (`make up`, or the CI compose job):
 * web on E2E_BASE_URL, API, Postgres and Mailpit (for verification/invite emails).
 */
export default defineConfig({
  testDir: "./e2e",
  fullyParallel: false,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  workers: 1,
  // Outputs live outside apps/web: the Compose web service bind-mounts that folder, and files
  // written there make the Next dev server recompile and reload the page mid-test.
  outputDir: "../../.e2e/test-results",
  reporter: process.env.CI
    ? [["github"], ["html", { open: "never", outputFolder: "../../.e2e/playwright-report" }]]
    : "list",
  timeout: 90_000,
  // The dev server compiles each page on first visit (several seconds), so allow more than the 5s default.
  expect: { timeout: 20_000 },
  use: {
    baseURL: process.env.E2E_BASE_URL ?? "http://localhost:3000",
    trace: "retain-on-failure",
  },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
});
