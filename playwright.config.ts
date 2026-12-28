import { defineConfig, devices } from "@playwright/test";

import { APP_ENV, APP_PORT, APP_URL, INNGEST_PORT } from "./e2e/settings";

export default defineConfig({
  testDir: "e2e",
  testMatch: "*.spec.ts",
  globalSetup: "./e2e/global-setup.ts",
  // One job runner and one database, so tests take turns.
  workers: 1,
  timeout: 60_000,
  expect: { timeout: 15_000 },
  forbidOnly: Boolean(process.env.CI),
  reporter: [["list"]],
  outputDir: "e2e/results",
  use: {
    baseURL: APP_URL,
    timezoneId: "Asia/Kolkata",
    trace: "retain-on-failure",
    ...devices["Desktop Chrome"],
    // Every Windows computer has Edge, so there's no browser to download.
    channel: process.env.CI ? undefined : "msedge",
  },
  webServer: [
    {
      command: `node e2e/start-app.mjs ${APP_PORT}`,
      port: APP_PORT,
      env: APP_ENV,
      timeout: 5 * 60_000,
    },
    {
      command: [
        `npx inngest-cli dev -u ${APP_URL}/api/inngest -p ${INNGEST_PORT}`,
        "--no-discovery --log-level error --connect-gateway-port 8298",
        "--connect-gateway-grpc-port 50152 --connect-executor-grpc-port 50153",
      ].join(" "),
      port: INNGEST_PORT,
      timeout: 60_000,
    },
  ],
});
