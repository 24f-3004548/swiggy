#!/usr/bin/env node
// Round 3 end-to-end pool checks against a running app backed by LOCAL Supabase.
// Usage: node supabase/scripts/pools-smoke.mjs [baseUrl]
// Requires the seeded students A, B and C. Uses psql (DB_URL) only to move one
// deadline into the past for the expiry check.
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";

const BASE = process.argv[2] ?? "http://localhost:3000";
const DB_URL = process.env.DB_URL ?? "postgresql://postgres:postgres@127.0.0.1:54322/postgres";
const PASSWORD = "quad-local-test";
const HUB = "gate-2";
const POOL_KEYS = [
  "capacity", "checkoutStatus", "closesAt", "deliveryFeePaise", "hubId", "id", "joined", "participants",
  "projectedFeePaise", "restaurantId", "status", "version",
];
let failures = 0;

function client() {
  const jar = new Map();
  return async (path, { method = "GET", body, origin = BASE } = {}) => {
    const headers = { origin };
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
    console.log(`FAIL ${label}`, detail === undefined ? "" : JSON.stringify(detail));
  }
}

async function signIn(email) {
  const c = client();
  const r = await c("/api/session", { method: "POST", body: { email, password: PASSWORD } });
  if (r.status !== 200) throw new Error(`sign-in failed for ${email}: ${JSON.stringify(r)}`);
  return c;
}

/** Leave any open pool at the hub and empty the cart, so runs are repeatable. */
async function reset(c) {
  const list = await c(`/api/pools?hubId=${HUB}`);
  for (const pool of list.body.pools) {
    if (pool.joined && pool.status === "OPEN") {
      await c(`/api/pools/${pool.id}/leave`, {
        method: "POST",
        body: { version: pool.version, requestId: randomUUID() },
      });
    }
  }
  const cart = await c(`/api/cart?hubId=${HUB}`);
  await c("/api/cart", { method: "PUT", body: { hubId: HUB, version: cart.body.version, lines: [] } });
}

async function setCart(c, lines) {
  const cart = await c(`/api/cart?hubId=${HUB}`);
  return c("/api/cart", { method: "PUT", body: { hubId: HUB, version: cart.body.version, lines } });
}

const anon = client();
let r = await anon(`/api/pools?hubId=${HUB}`);
check("signed-out pool list is 401", r.status === 401, r);
r = await anon(`/api/pulse?hubId=${HUB}`);
check("signed-out pulse is 401", r.status === 401, r);

const a = await signIn("student.a@quad.test");
const b = await signIn("student.b@quad.test");
const c = await signIn("student.c@quad.test");
await reset(a);
await reset(b);
await reset(c);

// Private carts from the same restaurant.
await setCart(a, [{ itemId: "spicy-paneer-rice-bowl", quantity: 1 }]);
await setCart(b, [{ itemId: "veg-dum-biryani", quantity: 2 }]);

// ------------------------------------------------------------------ create
const createId = randomUUID();
const create = { restaurantId: "midnight-biryani", hubId: HUB, capacity: 2, durationMinutes: 10, requestId: createId };
r = await a("/api/pools", { method: "POST", body: create });
const pool = r.body?.pool;
check("A creates a pool and is its first member", r.status === 200 && pool.joined && pool.participants === 1, r);
check("pool summary has exactly the contract fields", JSON.stringify(Object.keys(pool ?? {}).sort()) === JSON.stringify(POOL_KEYS), Object.keys(pool ?? {}));
check("solo member sees ₹40 now and no projection", pool?.deliveryFeePaise === 4000 && pool?.projectedFeePaise === null, pool);
check("serverTime is a UTC ISO string", /Z$/.test(r.body?.serverTime ?? ""), r.body?.serverTime);
const closesIn = Date.parse(pool.closesAt) - Date.parse(r.body.serverTime);
check("deadline is ten minutes of server time", closesIn > 599_000 && closesIn <= 600_000, closesIn);

r = await a("/api/pools", { method: "POST", body: create });
check("retrying create returns the same pool", r.body?.pool?.id === pool.id && r.body.pool.participants === 1, r.body);

r = await a("/api/pools", { method: "POST", body: { ...create, requestId: randomUUID(), restaurantId: "green-tiffin" } });
check("second open pool at the hub is 409 membership_conflict", r.status === 409 && r.body.error.code === "membership_conflict", r);

r = await a("/api/pools", { method: "POST", body: { ...create, capacity: 9, requestId: randomUUID() } });
check("capacity 9 is 400", r.status === 400, r);
r = await a("/api/pools", { method: "POST", body: create, origin: "https://evil.example" });
check("cross-site create is 403", r.status === 403, r);

// ------------------------------------------------------------------ viewer projections
r = await b(`/api/pools?hubId=${HUB}`);
const seen = r.body?.pools?.find((p) => p.id === pool.id);
check("B sees the pool with ₹40 now and ₹20 if joining", seen && !seen.joined && seen.deliveryFeePaise === 4000 && seen.projectedFeePaise === 2000, seen);

r = await b(`/api/pools/${pool.id}/join`, { method: "POST", body: { version: 99, requestId: randomUUID() } });
check("stale join is 409 stale_version", r.status === 409 && r.body.error.code === "stale_version", r);

// ------------------------------------------------------------------ last-seat race
await setCart(c, [{ itemId: "chicken-dum-biryani", quantity: 1 }]);
const [raceB, raceC] = await Promise.all([
  b(`/api/pools/${pool.id}/join`, { method: "POST", body: { version: 1, requestId: randomUUID() } }),
  c(`/api/pools/${pool.id}/join`, { method: "POST", body: { version: 1, requestId: randomUUID() } }),
]);
const winners = [raceB, raceC].filter((x) => x.status === 200);
const losers = [raceB, raceC].filter((x) => x.status !== 200);
check("exactly one student takes the last seat", winners.length === 1 && winners[0].body.pool.participants === 2, [raceB, raceC]);
check("the other gets 409 pool_full", losers.length === 1 && losers[0].status === 409 && losers[0].body.error.code === "pool_full", losers);

// Restore: whoever won leaves, so A and B can run the acceptance scenario.
const winner = raceB.status === 200 ? b : c;
const won = winners[0].body.pool;
r = await winner(`/api/pools/${pool.id}/leave`, { method: "POST", body: { version: won.version, requestId: randomUUID() } });
check("full pools allow departures", r.status === 200 && r.body.pool.participants === 1, r);
let version = r.body.pool.version;

// ------------------------------------------------------------------ duplicate join retries
const joinId = randomUUID();
const dupes = await Promise.all(
  [1, 2, 3].map(() => b(`/api/pools/${pool.id}/join`, { method: "POST", body: { version, requestId: joinId } })),
);
check("three parallel retries of one join all succeed", dupes.every((x) => x.status === 200), dupes.map((x) => x.status));
check("and count the student once", dupes.every((x) => x.body.pool.participants === 2), dupes.map((x) => x.body?.pool?.participants));

// ------------------------------------------------------------------ acceptance: ₹20 each
r = await a(`/api/pools/${pool.id}`);
check("A sees ₹20 delivery with two members", r.body?.pool?.deliveryFeePaise === 2000 && r.body.pool.joined, r.body);
r = await b(`/api/pools/${pool.id}`);
check("B sees ₹20 delivery with two members", r.body?.pool?.deliveryFeePaise === 2000 && r.body.pool.joined, r.body);
version = r.body.pool.version;

r = await a(`/api/cart?hubId=${HUB}`);
check("A's cart holds only A's items", JSON.stringify(r.body.lines) === JSON.stringify([{ itemId: "spicy-paneer-rice-bowl", quantity: 1 }]), r.body.lines);
r = await b(`/api/cart?hubId=${HUB}`);
check("B's cart holds only B's items", JSON.stringify(r.body.lines) === JSON.stringify([{ itemId: "veg-dum-biryani", quantity: 2 }]), r.body.lines);

r = await setCart(b, [{ itemId: "masala-dosa", quantity: 1 }]);
check("B cannot switch cart restaurant while pooled (409 cart_conflict)", r.status === 409 && r.body.error.code === "cart_conflict", r);

r = await b(`/api/pools/${pool.id}/leave`, { method: "POST", body: { version, requestId: joinId } });
check("reusing a join request ID for leave is 409 request_conflict", r.status === 409 && r.body.error.code === "request_conflict", r);

// ------------------------------------------------------------------ acceptance: ₹40 after leave
const leaveId = randomUUID();
r = await b(`/api/pools/${pool.id}/leave`, { method: "POST", body: { version, requestId: leaveId } });
check("B leaves", r.status === 200 && !r.body.pool.joined && r.body.pool.participants === 1, r);
r = await b(`/api/pools/${pool.id}/leave`, { method: "POST", body: { version, requestId: leaveId } });
check("retrying the leave is safe", r.status === 200 && r.body.pool.participants === 1, r);
r = await a(`/api/pools/${pool.id}`);
check("A now sees ₹40 as the remaining student", r.body?.pool?.deliveryFeePaise === 4000, r.body);
r = await b(`/api/cart?hubId=${HUB}`);
check("leaving preserved B's private cart", JSON.stringify(r.body.lines) === JSON.stringify([{ itemId: "veg-dum-biryani", quantity: 2 }]), r.body.lines);

// ------------------------------------------------------------------ join vs cart change race
await setCart(c, []);
const cv = (await c(`/api/cart?hubId=${HUB}`)).body.version;
version = (await c(`/api/pools/${pool.id}`)).body.pool.version;
const [cartRace, joinRace] = await Promise.all([
  c("/api/cart", { method: "PUT", body: { hubId: HUB, version: cv, lines: [{ itemId: "masala-dosa", quantity: 1 }] } }),
  c(`/api/pools/${pool.id}/join`, { method: "POST", body: { version, requestId: randomUUID() } }),
]);
const bothSucceeded = cartRace.status === 200 && joinRace.status === 200;
const oneConflict = [cartRace, joinRace].filter((x) => x.status === 409 && x.body.error.code === "cart_conflict").length === 1;
check("concurrent join and cart switch never both succeed", !bothSucceeded && oneConflict, [cartRace, joinRace]);

// ------------------------------------------------------------------ privacy
r = await c(`/api/pulse?hubId=${HUB}`);
check("pulse returns aggregate events only", r.status === 200 && r.body.events.every((e) =>
  JSON.stringify(Object.keys(e).sort()) === JSON.stringify(["hubId", "id", "occurredAt", "participants", "restaurantId"]) && e.participants >= 3), r.body);

// ------------------------------------------------------------------ deadlines
r = await a(`/api/pools/${pool.id}`);
const members = r.body.pool.participants;
execFileSync("psql", [DB_URL, "-qc", `update public.pools set closes_at = now() - interval '1 second' where id = '${pool.id}'`]);
r = await a(`/api/pools/${pool.id}`);
const expected = members >= 2 ? "LOCKED" : "EXPIRED";
check(`at the deadline the pool becomes ${expected}`, r.body?.pool?.status === expected && r.body.pool.projectedFeePaise === null, r.body);
r = await a(`/api/pools/${pool.id}/leave`, { method: "POST", body: { version: r.body.pool.version, requestId: randomUUID() } });
check("ended pools reject changes with 409 pool_closed", r.status === 409 && r.body.error.code === "pool_closed", r);

await reset(a);
await reset(b);
await reset(c);
console.log(failures ? `\n${failures} check(s) failed` : "\nall checks passed");
process.exit(failures ? 1 : 0);
