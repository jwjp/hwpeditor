import { defineConfig, devices } from "@playwright/test";

const port = Number(process.env.HANPEN_TEST_PORT ?? 4378);
export default defineConfig({
  testDir: "e2e",
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  workers: process.env.CI ? 2 : 4,
  timeout: 60_000,
  use: { baseURL: `http://localhost:${port}/hwpeditor/`, locale: "ko-KR", viewport: { width: 1440, height: 900 }, trace: "retain-on-failure" },
  projects: [
    { name: "chromium", use: { ...devices["Desktop Chrome"], viewport: { width: 1440, height: 900 } } },
    { name: "firefox", use: { ...devices["Desktop Firefox"], viewport: { width: 1440, height: 900 } } },
    { name: "webkit", use: { ...devices["Desktop Safari"], viewport: { width: 1440, height: 900 } } },
  ],
  // Tests what is deployed: run `npm run build` first.
  webServer: { command: `npx vite preview --port ${port} --strictPort`, url: `http://localhost:${port}/hwpeditor/`, reuseExistingServer: !process.env.CI },
});
