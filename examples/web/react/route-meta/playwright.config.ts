import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: "./e2e",
  retries: 1,
  webServer: {
    command: "pnpm preview --port 4293",
    port: 4293,
    reuseExistingServer: !process.env.CI,
  },
  use: {
    baseURL: "http://localhost:4293",
  },
});
