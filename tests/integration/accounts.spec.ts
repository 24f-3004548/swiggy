import { expect, test } from "@playwright/test";
import { cartWith, signIn, skipUnlessConfigured, sql, type Student } from "./helpers";

/**
 * Real accounts against Worker B's APIs on local Supabase, through the UI.
 * Optional: see playwright.integration.config.ts.
 */

test.beforeEach(() => skipUnlessConfigured());

const summary = (s: Student) => s.main.getByRole("region", { name: "Pool summary" });
const share = (s: Student) => s.main.getByRole("complementary", { name: "Your share" });

async function totalOf(s: Student) {
  const text = await share(s).locator("dl > div").filter({ hasText: "Your total" }).innerText();
  return text.match(/₹[\d,.]+/)![0];
}

test("two students pool, check out, pay once and collect with private codes", async ({ browser }) => {
  const A = await signIn(browser, "student.a@quad.test");
  const B = await signIn(browser, "student.b@quad.test");

  await test.step("private carts", async () => {
    await cartWith(A, "midnight-biryani", "Spicy Paneer Rice Bowl");
    await cartWith(B, "midnight-biryani", "Veg Dum Biryani");
  });

  let poolId = "";
  await test.step("A creates a pool; B joins and both see ₹20 each", async () => {
    await A.page.goto("/pools/create?restaurant=midnight-biryani");
    await A.main.getByRole("radio", { name: "5 min", exact: true }).check();
    await A.main.getByRole("button", { name: "Start pool and join" }).click();
    await A.page.waitForURL(/\/pools\/[0-9a-f-]{36}$/);
    poolId = A.page.url().split("/").pop()!;
    await B.page.goto(`/pools/${poolId}`);
    await B.main.getByRole("button", { name: "Join pool" }).click();
    await expect(summary(B)).toContainText("2 joined");
    await expect(summary(A)).toContainText("₹20");
  });

  await test.step("B leaves and A is told why delivery went up; B rejoins", async () => {
    await B.main.getByRole("button", { name: "Leave pool" }).click();
    await expect(summary(A)).toContainText("A student left, so delivery is now ₹40 each.");
    await B.main.getByRole("button", { name: "Join pool" }).click();
    await expect(summary(B)).toContainText("2 joined");
    await expect(A.main).not.toContainText("Veg Dum Biryani");
    await expect(B.main).not.toContainText("Spicy Paneer Rice Bowl");
  });

  sql(`update public.pools set closes_at = now() - interval '1 second' where id = '${poolId}'`);

  await test.step("checkout opens from the room and from Home", async () => {
    await A.page.reload();
    await A.main.getByRole("link", { name: "Review and confirm your share" }).click();
    await B.page.goto("/");
    await B.main.getByRole("link", { name: /Your pool locked/ }).click();
    await expect(B.page).toHaveURL(new RegExp(`/checkout\\?pool=${poolId}`));
    await expect(share(A)).not.toContainText("Veg Dum Biryani");
  });

  await test.step("payment opens after both confirm; a double tap still makes one order", async () => {
    const a = await totalOf(A);
    const b = await totalOf(B);
    await share(A).getByRole("button", { name: `Confirm ${a}` }).click();
    await expect(share(A).getByRole("status")).toContainText("Waiting for 1 more student to confirm");
    await share(B).getByRole("button", { name: `Confirm ${b}` }).click();
    await share(A).getByRole("button", { name: `Pay ${a}` }).dblclick();
    await share(B).getByRole("button", { name: `Pay ${b}` }).click();
    await expect(share(A).getByRole("link", { name: "Track your order" })).toBeVisible();
    expect(sql(`select count(*) from public.orders where pool_id = '${poolId}'`)).toBe("1");
  });

  let codeA = "";
  let codeB = "";
  await test.step("each student sees only their own pickup code", async () => {
    await A.main.getByRole("link", { name: "Track your order" }).click();
    await B.page.goto("/orders");
    await B.main.getByRole("link", { name: /Midnight Biryani/ }).first().click();
    for (const s of [A, B]) await s.main.getByRole("region", { name: "Pick up at" }).getByRole("button", { name: "Show code" }).click();
    codeA = (await A.main.getByRole("region", { name: "Pick up at" }).innerText()).match(/\b\d{4,8}\b/)![0];
    codeB = (await B.main.getByRole("region", { name: "Pick up at" }).innerText()).match(/\b\d{4,8}\b/)![0];
    expect(codeA).not.toBe(codeB);
    await expect(A.main).not.toContainText(codeB);
  });

  await test.step("an accessible alternate hub before dispatch, then collection", async () => {
    const help = A.main.getByRole("region", { name: "Pickup help" });
    await help.getByRole("radio", { name: /^Another hub/ }).check();
    await help.getByLabel("Deliver to").selectOption("hostel-b");
    await help.getByRole("button", { name: "Save pickup option" }).click();
    await expect(A.main.getByRole("region", { name: "Pick up at" })).toContainText("Hostel B Lobby");

    const orderId = A.page.url().split("/").pop()!;
    sql(`update public.orders set created_at = now() - interval '10 minutes', preparing_at = now() - interval '9 minutes',
         dispatch_at = now() - interval '7 minutes', arrive_at = now() - interval '4 minutes' where id = '${orderId}'`);
    for (const [s, code] of [[A, codeA], [B, codeB]] as const) {
      await s.page.reload();
      const handoff = s.main.getByRole("region", { name: /Hub handoff/ });
      await handoff.getByLabel("Pickup code").fill(code);
      await handoff.getByRole("button", { name: "Release bag" }).click();
    }
    await expect(B.main.getByRole("heading", { level: 1, name: "Collected" })).toBeVisible();
  });
});

test("campus dashboard: students are refused observed data, admins see it", async ({ browser }) => {
  const student = await signIn(browser, "student.c@quad.test");
  await student.page.goto("/admin");
  await expect(student.main.getByRole("tab", { name: "Competition demo" })).toHaveAttribute("aria-selected", "true");
  await student.main.getByRole("tab", { name: "Observed" }).click();
  await expect(student.main.getByRole("heading", { name: "Administrators only" })).toBeVisible();

  const admin = await signIn(browser, "admin@quad.test");
  await admin.page.goto("/admin");
  await expect(admin.main.getByRole("tab", { name: "Observed" })).toHaveAttribute("aria-selected", "true");
  await expect(admin.main.getByRole("heading", { name: "Pooling" })).toBeVisible();
  await expect(admin.main).not.toContainText("Synthetic competition data");
  // Aggregate only: no student emails anywhere on the page.
  await expect(admin.main).not.toContainText("@quad.test");
});
