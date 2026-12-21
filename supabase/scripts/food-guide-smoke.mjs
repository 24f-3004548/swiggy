#!/usr/bin/env node
// Round 5 Food Guide, events and analytics checks against a running app backed
// by LOCAL Supabase. No provider credentials are used: the rules engine answers.
// Usage: node supabase/scripts/food-guide-smoke.mjs [baseUrl]
import { randomUUID } from "node:crypto";

const BASE = process.argv[2] ?? "http://localhost:3000";
const HUB = "gate-2";
let failures = 0;

function client() {
  const jar = new Map();
  return async (path, { method = "GET", body } = {}) => {
    const headers = { origin: BASE };
    if (body !== undefined) headers["content-type"] = "application/json";
    if (jar.size) headers.cookie = [...jar].map(([k, v]) => `${k}=${v}`).join("; ");
    const res = await fetch(`${BASE}${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body), redirect: "manual" });
    for (const cookie of res.headers.getSetCookie()) {
      const [pair, ...attrs] = cookie.split(";");
      const index = pair.indexOf("=");
      const name = pair.slice(0, index).trim();
      const value = pair.slice(index + 1).trim();
      if (attrs.some((a) => /max-age=0\b/i.test(a.trim())) || value === "") jar.delete(name);
      else jar.set(name, value);
    }
    return { status: res.status, body: res.status === 204 ? null : await res.json().catch(() => null) };
  };
}

function check(label, condition, detail) {
  if (condition) console.log(`ok   ${label}`);
  else {
    failures += 1;
    console.log(`FAIL ${label}`, detail === undefined ? "" : JSON.stringify(detail).slice(0, 500));
  }
}

async function signIn(email) {
  const c = client();
  const r = await c("/api/session", { method: "POST", body: { email, password: "quad-local-test" } });
  if (r.status !== 200) throw new Error(`sign-in failed for ${email}`);
  return { c, session: r.body };
}

async function leaveOpenPools(c) {
  const list = await c(`/api/pools?hubId=${HUB}`);
  for (const pool of list.body.pools) {
    if (pool.joined && pool.status === "OPEN") {
      await c(`/api/pools/${pool.id}/leave`, { method: "POST", body: { version: pool.version, requestId: randomUUID() } });
    }
  }
  const cart = await c(`/api/cart?hubId=${HUB}`);
  await c("/api/cart", { method: "PUT", body: { hubId: HUB, version: cart.body.version, lines: [] } });
}

const guide = (c, query, extra = {}) =>
  c("/api/food-guide", { method: "POST", body: { hubId: HUB, query, previous: null, requestId: randomUUID(), ...extra } });

// ------------------------------------------------------------------ signed out
const anon = client();
let r = await guide(anon, "Bhai 150 ke andar kuch spicy bata");
check("signed-out search works on the demo catalog", r.status === 200 && r.body.provenance.catalog === "demo" && r.body.results.length > 0, r.body?.provenance);
const demoIds = r.body.results.map((x) => x.itemId);
r = await anon("/api/food-guide/suggestions?hubId=gate-2");
check("suggestions are served", r.status === 200 && r.body.suggestions.length >= 4, r);
r = await anon("/api/admin/analytics?dataset=synthetic&range=7d");
check("synthetic analytics are open and labelled", r.status === 200 && r.body.dataset === "synthetic", r.body?.dataset);
r = await anon("/api/admin/analytics?dataset=observed");
check("observed analytics need sign-in", r.status === 401, r);

// ------------------------------------------------------------------ accounts
const { c: a, session: sessionA } = await signIn("student.a@quad.test");
const { c: b } = await signIn("student.b@quad.test");
const { c: admin, session: sessionAdmin } = await signIn("admin@quad.test");
check("sessions carry the role from app_metadata", sessionA.role === "student" && sessionAdmin.role === "admin", [sessionA.role, sessionAdmin.role]);
await leaveOpenPools(a);
await leaveOpenPools(b);

r = await guide(a, "Bhai 150 ke andar kuch spicy bata");
check("signed-in search uses the database catalog and real pools", r.body?.provenance?.catalog === "database" && r.body.provenance.pools === "database", r.body?.provenance);
check("database and demo catalogs give the same answer", JSON.stringify(r.body.results.map((x) => x.itemId)) === JSON.stringify(demoIds), [r.body.results.map((x) => x.itemId), demoIds]);
check("unavailable dishes never appear", !JSON.stringify(r.body).includes("mutton-biryani"));

const requestId = randomUUID();
const first = await guide(a, "something filling", { requestId });
const retry = await guide(a, "something filling", { requestId });
check("a retried search keeps the same query ID", first.body.queryId === retry.body.queryId, [first.body.queryId, retry.body.queryId]);

const event = { queryId: first.body.queryId, action: "view_meal", itemId: first.body.results[0].itemId };
const e1 = await a("/api/food-guide/events", { method: "POST", body: event });
const e2 = await a("/api/food-guide/events", { method: "POST", body: event });
check("actions are accepted and retries are safe", e1.status === 204 && e2.status === 204, [e1, e2]);
r = await b("/api/food-guide/events", { method: "POST", body: event });
check("another student cannot act on A's search (404)", r.status === 404 && r.body.error.code === "unknown_query", r);

// ------------------------------------------------------------------ real pools in results
await a("/api/cart", { method: "PUT", body: { hubId: HUB, version: (await a(`/api/cart?hubId=${HUB}`)).body.version, lines: [{ itemId: "spicy-paneer-rice-bowl", quantity: 1 }] } });
const created = await a("/api/pools", { method: "POST", body: { restaurantId: "midnight-biryani", hubId: HUB, capacity: 4, durationMinutes: 10, requestId: randomUUID() } });
r = await guide(b, "Only meals with a pool");
const pooled = r.body.results.find((x) => x.pool?.poolId === created.body.pool.id);
check("B sees A's real pool with a ₹20 joined estimate", pooled && pooled.pool.pooledDeliveryPaise === 2000 && pooled.pool.estimatedSavingsPaise === 2000, pooled?.pool);
check("only pool meals are returned", r.body.results.every((x) => x.pool), r.body.results.map((x) => x.itemId));
r = await guide(a, "Only meals with a pool");
check("A sees the pool as joined", r.body.results.some((x) => x.pool?.joined && x.matchesCart), r.body.results.map((x) => [x.itemId, x.pool?.joined, x.matchesCart]));

// ------------------------------------------------------------------ analytics
r = await a("/api/admin/analytics?dataset=observed&range=7d");
check("students are forbidden observed analytics (403)", r.status === 403 && r.body.error.code === "forbidden", r);
r = await admin("/api/admin/analytics?dataset=observed&range=7d");
check("admin reads observed analytics", r.status === 200 && r.body.dataset === "observed" && r.body.metrics.foodGuideSearches.value >= 3, r.body?.metrics?.foodGuideSearches);
check("every metric has a definition and kind", Object.values(r.body.metrics).every((m) => m.definition && m.kind), Object.keys(r.body.metrics));
check("analytics contain no identities or codes", !/a0000000|b0000000|@quad\.test|SIM-/.test(JSON.stringify(r.body)));

await leaveOpenPools(a);
await leaveOpenPools(b);
console.log(failures ? `\n${failures} check(s) failed` : "\nall checks passed");
process.exit(failures ? 1 : 0);
