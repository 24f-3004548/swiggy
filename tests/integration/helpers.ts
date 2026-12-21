import { execFileSync } from "node:child_process";
import { expect, test, type Browser, type Page } from "@playwright/test";

export const configured = Boolean(process.env.QUAD_IT_SUPABASE_URL && process.env.QUAD_IT_SUPABASE_PUBLISHABLE_KEY);
const DB_URL = process.env.QUAD_IT_DB_URL ?? "postgresql://postgres:postgres@127.0.0.1:54322/postgres";
export const PASSWORD = process.env.QUAD_IT_PASSWORD ?? "quad-local-test";

export function skipUnlessConfigured() {
  test.skip(!configured, "Set QUAD_IT_SUPABASE_URL and QUAD_IT_SUPABASE_PUBLISHABLE_KEY to run against local Supabase.");
}

/** Local database only: used to simulate time passing, never to create app data. */
export function sql(statement: string) {
  if (!/127\.0\.0\.1|localhost/.test(DB_URL)) throw new Error("Integration SQL only runs against a local database.");
  return execFileSync("psql", [DB_URL, "-qAtc", statement]).toString().trim();
}

export type Student = { page: Page; main: ReturnType<Page["getByRole"]> };

export async function signIn(browser: Browser, email: string): Promise<Student> {
  const context = await browser.newContext();
  const page = await context.newPage();
  await page.goto("/login?next=/");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(PASSWORD);
  await page.getByRole("button", { name: "Sign in" }).click();
  await page.waitForURL(/\/$/);
  const main = page.getByRole("main");
  if (await main.getByRole("link", { name: "Set up campus" }).isVisible().catch(() => false)) {
    await page.goto("/onboarding");
    await page.getByRole("radio", { name: /^Gate 2/ }).check();
    await page.getByRole("button", { name: /Save/ }).click();
    await page.waitForURL(/\/$/);
  }
  return { page, main };
}

/** Empties this restaurant's lines from the student's server cart, then adds one dish. */
export async function cartWith(s: Student, restaurantId: string, itemName: string) {
  await s.page.goto(`/restaurant/${restaurantId}`);
  for (;;) {
    const remove = s.main.getByRole("button", { name: /^(Remove|Decrease) / }).first();
    if (!(await remove.isVisible().catch(() => false))) break;
    await remove.click();
    await s.page.waitForTimeout(400);
  }
  await s.main.getByRole("button", { name: `Add ${itemName}` }).click();
  const dialog = s.page.getByRole("dialog", { name: "Start a new cart?" });
  if (await dialog.isVisible().catch(() => false)) await dialog.getByRole("button", { name: "Start new cart" }).click();
  await expect(s.main.getByRole("group", { name: `${itemName} quantity` })).toContainText("1");
}
