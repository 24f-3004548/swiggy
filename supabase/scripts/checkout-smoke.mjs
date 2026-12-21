#!/usr/bin/env node
// Round 4 end-to-end checkout, payment, order and pickup checks against a
// running app backed by LOCAL Supabase. Uses psql (DB_URL) only to simulate
// time passing and an item selling out.
// Usage: node supabase/scripts/checkout-smoke.mjs [baseUrl]
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";

const BASE = process.argv[2] ?? "http://localhost:3000";
const DB_URL = process.env.DB_URL ?? "postgresql://postgres:postgres@127.0.0.1:54322/postgres";
const HUB = "gate-2";
let failures = 0;

const sql = (statement) => execFileSync("psql", [DB_URL, "-qAtc", statement]).toString().trim();

function client() {
  const jar = new Map();
  return async (path, { method = "GET", body } = {}) => {
    const headers = { origin: BASE };
    if (body !== undefined) headers["content-type"] = "application/json";
    if (jar.size) headers.cookie = [...jar].map(([k, v]) => `${k}=${v}`).join("; ");
    const res = await fetch(`${BASE}${path}`, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
      redirect: "manual",
    });
    for (const cookie of res.headers.getSetCookie()) {
      const [pair, ...attrs] = cookie.split(";");
      const index = pair.indexOf("=");
      const name = pair.slice(0, index).trim();
      const value = pair.slice(index + 1).trim();
      if (attrs.some((a) => /max-age=0\b/i.test(a.trim())) || value === "") jar.delete(name);
      else jar.set(name, value);
    }
    return { status: res.status, body: await res.json().catch(() => null) };
  };
}

function check(label, condition, detail) {
  if (condition) console.log(`ok   ${label}`);
  else {
    failures += 1;
    console.log(`FAIL ${label}`, detail === undefined ? "" : JSON.stringify(detail).slice(0, 600));
  }
}

async function signIn(email) {
  const c = client();
  const r = await c("/api/session", { method: "POST", body: { email, password: "quad-local-test" } });
  if (r.status !== 200) throw new Error(`sign-in failed for ${email}`);
  return c;
}

async function reset(c) {
  const list = await c(`/api/pools?hubId=${HUB}`);
  for (const pool of list.body.pools) {
    if (pool.joined && pool.status === "OPEN") {
      await c(`/api/pools/${pool.id}/leave`, { method: "POST", body: { version: pool.version, requestId: randomUUID() } });
    }
  }
  await setCart(c, []);
}

async function setCart(c, lines) {
  const cart = await c(`/api/cart?hubId=${HUB}`);
  return c("/api/cart", { method: "PUT", body: { hubId: HUB, version: cart.body.version, lines } });
}

async function lockedPool(creator, joiners, restaurantId) {
  const created = await creator("/api/pools", {
    method: "POST",
    body: { restaurantId, hubId: HUB, capacity: 3, durationMinutes: 10, requestId: randomUUID() },
  });
  let version = created.body.pool.version;
  for (const joiner of joiners) {
    const joined = await joiner(`/api/pools/${created.body.pool.id}/join`, {
      method: "POST",
      body: { version, requestId: randomUUID() },
    });
    version = joined.body.pool.version;
  }
  sql(`update public.pools set closes_at = now() - interval '1 second' where id = '${created.body.pool.id}'`);
  return created.body.pool.id;
}

const a = await signIn("student.a@quad.test");
const b = await signIn("student.b@quad.test");
const c = await signIn("student.c@quad.test");
for (const s of [a, b, c]) await reset(s);

// ------------------------------------------------------------------ lock opens checkout
await setCart(a, [{ itemId: "spicy-paneer-rice-bowl", quantity: 2 }]);
await setCart(b, [
  { itemId: "veg-dum-biryani", quantity: 1 },
  { itemId: "chicken-dum-biryani", quantity: 1 },
]);
const poolId = await lockedPool(a, [b], "midnight-biryani");
let r = await a(`/api/pools/${poolId}`);
check("locked pool reports its checkout", r.body?.pool?.status === "LOCKED" && r.body.pool.checkoutStatus === "AWAITING_CONFIRMATION", r.body);

const path = `/api/pools/${poolId}/checkout`;
r = await a(path);
check("A's itemized share is ₹278.36", r.body?.checkout?.myShare?.totalPaise === 27836, r.body);
check("order total and offer are shown", r.body?.checkout?.orderTotalPaise === 63400 && r.body.checkout.discount?.orderDiscountPaise === 5000, r.body?.checkout);
check("A's checkout never mentions B's items", !JSON.stringify(r.body).includes("veg-dum-biryani"));
r = await b(path);
check("B's itemized share is ₹355.64", r.body?.checkout?.myShare?.totalPaise === 35564, r.body?.checkout?.myShare);
r = await c(path);
check("a non-participant gets 404 unknown_checkout", r.status === 404 && r.body.error.code === "unknown_checkout", r);

// ------------------------------------------------------------------ shared dish
let version = (await b(path)).body.checkout.version;
r = await b(`${path}/shared`, { method: "PUT", body: { itemId: "chicken-dum-biryani", portions: 1, version, requestId: randomUUID() } });
check("B shares the chicken biryani", r.status === 200 && r.body.checkout.sharedDishes[0]?.sharedByMe === true, r);
version = r.body.checkout.version;
r = await a(`${path}/shared`, { method: "PUT", body: { itemId: "chicken-dum-biryani", portions: 1, version, requestId: randomUUID() } });
check("A claims a portion: ₹371.93", r.status === 200 && r.body.checkout.myShare.totalPaise === 37193, r.body?.checkout?.myShare);
r = await b(path);
check("B's share drops to ₹262.07", r.body?.checkout?.myShare?.totalPaise === 26207, r.body?.checkout?.myShare);

// ------------------------------------------------------------------ confirm
const quoteVersion = r.body.checkout.quoteVersion;
r = await a(`${path}/confirm`, { method: "POST", body: { quoteVersion: quoteVersion - 1, requestId: randomUUID() } });
check("confirming a stale quote is 409", r.status === 409 && r.body.error.code === "stale_version", r);
r = await a(`${path}/pay`, { method: "POST", body: { quoteVersion, requestId: randomUUID() } });
check("paying before confirming is 409 not_confirmed", r.status === 409 && r.body.error.code === "not_confirmed", r);

// Sell out B's veg biryani: B's confirmation re-quotes instead of confirming.
sql("update public.menu_items set available = false where id = 'veg-dum-biryani'");
r = await b(`${path}/confirm`, { method: "POST", body: { quoteVersion, requestId: randomUUID() } });
sql("update public.menu_items set available = true where id = 'veg-dum-biryani'");
check("an unavailable item returns 409 quote_changed", r.status === 409 && r.body.error.code === "quote_changed", r);
r = await b(path);
check("the change is explained and amounts drop", r.body.checkout.changeReason === "An item became unavailable and was removed." && r.body.checkout.myShare.totalPaise < 26207, r.body.checkout);
const finalQuote = r.body.checkout.quoteVersion;

for (const s of [a, b]) {
  r = await s(`${path}/confirm`, { method: "POST", body: { quoteVersion: finalQuote, requestId: randomUUID() } });
}
check("both confirmations move to payment", r.body?.checkout?.status === "AWAITING_PAYMENT", r.body);

// ------------------------------------------------------------------ racing final payments
const payId = randomUUID();
const payments = await Promise.all([
  a(`${path}/pay`, { method: "POST", body: { quoteVersion: finalQuote, requestId: payId } }),
  a(`${path}/pay`, { method: "POST", body: { quoteVersion: finalQuote, requestId: payId } }),
  a(`${path}/pay`, { method: "POST", body: { quoteVersion: finalQuote, requestId: payId } }),
  b(`${path}/pay`, { method: "POST", body: { quoteVersion: finalQuote, requestId: randomUUID() } }),
]);
check("parallel payments and retries all succeed", payments.every((p) => p.status === 200), payments.map((p) => [p.status, p.body?.error]));
check("exactly one order exists", sql(`select count(*) from public.orders where pool_id = '${poolId}'`) === "1");
check("exactly one successful payment per student", sql(`select count(*) from public.checkout_payments where pool_id = '${poolId}' and status = 'SUCCEEDED'`) === "2");
check(
  "payments equal the order total",
  sql(`select (select sum(amount_paise) from public.checkout_payments where pool_id = '${poolId}' and status = 'SUCCEEDED') =
             (select total_paise from public.checkout_quotes q join public.orders o using (pool_id, quote_version) where o.pool_id = '${poolId}')`) === "t",
);
r = await a(path);
const orderId = r.body.checkout.orderId;
check("checkout is CONFIRMED with an order", r.body.checkout.status === "CONFIRMED" && orderId, r.body.checkout);

// ------------------------------------------------------------------ order and pickup
r = await a("/api/orders");
check("A's order list includes the order", r.body?.orders?.some((o) => o.id === orderId), r.body);
const orderA = (await a(`/api/orders/${orderId}`)).body.order;
const orderB = (await b(`/api/orders/${orderId}`)).body.order;
check("each student has a private six-digit code", /^\d{6}$/.test(orderA.pickupCode) && /^\d{6}$/.test(orderB.pickupCode), [orderA.pickupCode, orderB.pickupCode]);
check("A's order never contains B's code", !JSON.stringify(orderA).includes(orderB.pickupCode) || orderA.pickupCode === orderB.pickupCode);
check("payment is labelled simulated", orderA.paymentReference.startsWith("SIM-"), orderA.paymentReference);
r = await c(`/api/orders/${orderId}`);
check("other students get 404 unknown_order", r.status === 404 && r.body.error.code === "unknown_order", r);

r = await a(`/api/orders/${orderId}/pickup`, { method: "PUT", body: { assistance: "ALTERNATE_HUB", alternateHubId: "hostel-b", requestId: randomUUID() } });
check("A picks an accessible alternate hub before dispatch", r.status === 200 && r.body.order.alternateHubId === "hostel-b" && r.body.order.hubId === "gate-2" && r.body.order.hub.name === "Hostel B Lobby", r);
r = await a(`/api/orders/${orderId}/collect`, { method: "POST", body: { code: orderA.pickupCode, requestId: randomUUID() } });
check("collecting before arrival is 409 pickup_not_ready", r.status === 409 && r.body.error.code === "pickup_not_ready", r);

sql(`update public.orders set created_at = now() - interval '10 minutes', preparing_at = now() - interval '9 minutes',
     dispatch_at = now() - interval '7 minutes', arrive_at = now() - interval '4 minutes' where id = '${orderId}'`);
r = await a(`/api/orders/${orderId}`);
check("the simulated schedule reaches AT_HUB", r.body.order.status === "AT_HUB" && !r.body.order.assistanceEditable, r.body.order);
r = await a(`/api/orders/${orderId}/collect`, { method: "POST", body: { code: "999999" === orderA.pickupCode ? "000000" : "999999", requestId: randomUUID() } });
check("a wrong code is 422 with attempts left", r.status === 422 && r.body.error.message.includes("4 attempts"), r);
const collectId = randomUUID();
r = await a(`/api/orders/${orderId}/collect`, { method: "POST", body: { code: orderA.pickupCode, requestId: collectId } });
check("A collects with the right code", r.status === 200 && r.body.order.collectedAt, r);
r = await a(`/api/orders/${orderId}/collect`, { method: "POST", body: { code: orderA.pickupCode, requestId: collectId } });
check("retrying the collection is safe", r.status === 200 && r.body.order.collectedBags === 1, r.body);
r = await b(`/api/orders/${orderId}/collect`, { method: "POST", body: { code: orderB.pickupCode, requestId: randomUUID() } });
check("the last collection completes the order", r.body?.order?.status === "COMPLETED", r.body);

// ------------------------------------------------------------------ withdrawal re-quotes
await setCart(a, [{ itemId: "masala-dosa", quantity: 1 }]);
await setCart(b, [{ itemId: "ghee-podi-idli", quantity: 1 }]);
await setCart(c, [{ itemId: "jain-plain-dosa", quantity: 1 }]);
const pool2 = await lockedPool(a, [b, c], "campus-dosa-co");
const path2 = `/api/pools/${pool2}/checkout`;
r = await a(path2);
check("three students pay ₹10 delivery each", r.body.checkout.myShare.deliveryPaise === 1000, r.body.checkout.myShare);
await a(`${path2}/confirm`, { method: "POST", body: { quoteVersion: r.body.checkout.quoteVersion, requestId: randomUUID() } });
r = await c(path2);
r = await c(`${path2}/withdraw`, { method: "POST", body: { version: r.body.checkout.version, requestId: randomUUID() } });
check("C withdraws", r.status === 200 && r.body.checkout.myState === "WITHDRAWN" && r.body.checkout.myShare === null, r.body);
r = await a(path2);
check(
  "A's confirmation is reset and the higher fee is shown, never charged silently",
  r.body.checkout.myState === "PENDING" && r.body.checkout.myShare.deliveryPaise === 2000 && r.body.checkout.previousShare?.totalPaise > 0,
  r.body.checkout,
);
sql(`update public.checkouts set confirm_deadline = now() - interval '1 second' where pool_id = '${pool2}'`);
r = await b(path2);
check("an unfinished checkout cancels at its deadline", r.body.checkout.status === "CANCELLED", r.body.checkout);

for (const s of [a, b, c]) await reset(s);
console.log(failures ? `\n${failures} check(s) failed` : "\nall checks passed");
process.exit(failures ? 1 : 0);
