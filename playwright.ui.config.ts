import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: "./e2e/ui/cases",
  outputDir: "./e2e/ui/artifacts/test-results",
  reporter: [
    ["list"],
    ["html", { open: "never", outputFolder: "e2e/ui/artifacts/html-report" }],
  ],
  timeout: 240_000,
  expect: {
    timeout: 15_000,
  },
  workers: 1,
  use: {
    baseURL: "http://127.0.0.1:3100",
    headless: true,
    screenshot: "only-on-failure",
    trace: "retain-on-failure",
  },
  webServer: {
    command: "npm run ui:audit:serve",
    url: "http://127.0.0.1:3100/start",
    reuseExistingServer: !process.env.CI,
    timeout: 120_000,
  },
});
