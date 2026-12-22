import { defineConfig } from "@playwright/test";

/**
 * Layout and Web Vitals audit (#17): overflow, small targets, LCP and CLS at
 * eight widths, plus screenshots at 360, 820 and 1440 px into docs/audit/.
 * Run against a production server: `pnpm build && pnpm start --port 3100`, then
 * `pnpm exec playwright test -c playwright.audit.config.ts`.
 */
const port = Number(process.env.PLAYWRIGHT_PORT ?? 3100);

export default defineConfig({
  testDir: "tests/audit",
  workers: 1,
  reporter: "list",
  use: { baseURL: `http://localhost:${port}` },
});
