import { defineConfig, devices } from "@playwright/test";

/**
 * Optional integration suite against real accounts on LOCAL Supabase. Not part
 * of `pnpm test:e2e`. Provide the local settings as environment variables:
 *
 *   QUAD_IT_SUPABASE_URL=http://127.0.0.1:54321 \
 *   QUAD_IT_SUPABASE_PUBLISHABLE_KEY=<publishable key from `supabase status`> \
 *   pnpm exec playwright test -c playwright.integration.config.ts
 *
 * Without them every test is skipped. Tests use psql (QUAD_IT_DB_URL, default
 * local) only to move pool and order times forward.
 */
const port = Number(process.env.QUAD_IT_PORT ?? 3400);
// localhost, not 127.0.0.1: the Next dev server only serves its dev assets to localhost by default.
const baseURL = `http://localhost:${port}`;
const url = process.env.QUAD_IT_SUPABASE_URL;
const key = process.env.QUAD_IT_SUPABASE_PUBLISHABLE_KEY;

export default defineConfig({
  testDir: "tests/integration",
  // Shared local accounts: run serially so tests don't race each other.
  fullyParallel: false,
  workers: 1,
  reporter: "list",
  timeout: 120_000,
  expect: { timeout: 15_000 },
  use: { baseURL, trace: "retain-on-failure", ...devices["Desktop Chrome"], viewport: { width: 1280, height: 900 } },
  webServer:
    url && key
      ? {
          // Dev server so the public settings apply without rebuilding the e2e build.
          command: `pnpm exec next dev --port ${port}`,
          url: `${baseURL}/api/session`,
          reuseExistingServer: false,
          timeout: 180_000,
          env: { NEXT_PUBLIC_SUPABASE_URL: url, NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: key },
        }
      : undefined,
});
