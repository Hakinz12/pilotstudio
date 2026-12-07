import { defineConfig, devices } from "@playwright/test";

/** End-to-end tests run the real app in a browser. The blockchain node, the AI service and the wallet are replaced with fakes. */
export default defineConfig({
  testDir: "e2e",
  timeout: 30_000,
  fullyParallel: true,
  reporter: [["list"]],
  use: { baseURL: "http://localhost:5199", trace: "retain-on-failure" },
  webServer: { command: "pnpm exec vite --port 5199 --strictPort", url: "http://localhost:5199", reuseExistingServer: true, timeout: 60_000 },
  projects: [{ name: "desktop", use: { ...devices["Desktop Chrome"], viewport: { width: 1440, height: 860 } } }],
});
