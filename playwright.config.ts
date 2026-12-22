import { defineConfig, devices } from "@playwright/test";

const port = Number(process.env.PLAYWRIGHT_PORT ?? 3100);
// localhost, not 127.0.0.1: the dev server refuses chunks to 127.0.0.1, so specs can also run against `next dev`.
const baseURL = `http://localhost:${port}`;

export default defineConfig({
  testDir: "tests/e2e",
  fullyParallel: true,
  // Local machines also run Supabase and dev servers; keep the suite stable under load.
  workers: process.env.CI ? undefined : 3,
  expect: { timeout: 10_000 },
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 2 : 0,
  reporter: process.env.CI ? "github" : "list",
  use: {
    baseURL,
    trace: "retain-on-failure",
  },
  projects: [
    { name: "desktop", use: { ...devices["Desktop Chrome"], viewport: { width: 1280, height: 800 } } },
    { name: "mobile", use: { ...devices["Pixel 7"] } },
  ],
  // Tests run against a production build so hydration and routing match a deploy.
  webServer: {
    command: `pnpm build && pnpm start --port ${port}`,
    url: baseURL,
    reuseExistingServer: !process.env.CI,
    timeout: 180_000,
    // Desktop and mobile projects share one client address; lift the per-minute
    // Food Guide limit on this test server only. Production keeps the default.
    env: {
      FOOD_GUIDE_RATE_LIMIT_PER_MINUTE: "1000",
      FOOD_GUIDE_FORCE_PROVIDER_FAILURE: process.env.FOOD_GUIDE_FORCE_PROVIDER_FAILURE ?? "1",
      NEXT_PUBLIC_SUPABASE_URL: " ",
      NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: " ",
    },
  },
});
