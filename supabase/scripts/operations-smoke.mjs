#!/usr/bin/env node
// Rounds 6–8 API checks against a running app backed by LOCAL Supabase:
// concurrent last-seat races, duplicate submissions, role and campus
// isolation, scheduling, routines, social safety and privacy.
// Usage: node supabase/scripts/operations-smoke.mjs [baseUrl]   (needs psql and the seeded local stack)
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";

const BASE = process.argv[2] ?? "http://localhost:3000";
const DB = process.env.SUPABASE_DB_URL ?? "postgresql://postgres:postgres@127.0.0.1:54322/postgres";
const HUB = "gate-2";
let failures = 0;

const sql = (query) => execFileSync("psql", [DB, "-At", "-v", "ON_ERROR_STOP=1", "-c", query], { encoding: "utf8" }).trim();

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
    console.log(`FAIL ${label}`, detail === undefined ? "" : JSON.stringify(detail).slice(0, 400));
  }
}

async function signIn(email) {
  const c = client();
  const r = await c("/api/session", { method: "POST", body: { email, password: "quad-local-test" } });
  if (r.status !== 200) throw new Error(`sign-in failed for ${email}: ${r.status}`);
  return { c, session: r.body };
}

const accounts = {};
for (const name of [
  "student.a", "student.b", "student.c", "student.d", "admin", "admin2", "ambassador", "moderator", "staff", "staff2", "vendor",
  "student.tiss", "student.tissnew", "admin.tiss", "staff.tissmain",
]) {
  accounts[name] = await signIn(`${name}@quad.test`);
}
const { c: a } = accounts["student.a"];
const { c: b } = accounts["student.b"];
const { c: c3 } = accounts["student.c"];
const { c: d } = accounts["student.d"];
const { c: admin } = accounts.admin;
const { c: admin2 } = accounts.admin2;
const { c: moderator } = accounts.moderator;
const { c: staff } = accounts.staff;
const { c: staff2 } = accounts.staff2;
const { c: vendor } = accounts.vendor;
const { c: ambassador } = accounts.ambassador;

// ------------------------------------------------------------------ sessions and roles
check("sessions carry server-assigned roles",
  accounts.staff.session.role === "staff" && accounts.vendor.session.role === "vendor"
    && accounts.moderator.session.role === "moderator" && accounts.admin.session.role === "admin"
    && accounts["student.a"].session.role === "student" && accounts["student.a"].session.scope === null,
  Object.fromEntries(Object.entries(accounts).map(([k, v]) => [k, v.session.role])));
check("staff scope is the assigned hub", JSON.stringify(accounts.staff.session.scope?.hubIds) === '["gate-2"]', accounts.staff.session.scope);

for (const [label, request, expected] of [
  ["students cannot list admin rows", () => a("/api/admin/hubs"), 403],
  ["students cannot open the staff queue", () => a("/api/staff/hubs"), 403],
  ["students cannot see vendor orders", () => a("/api/vendor/orders"), 403],
  ["students cannot read reports", () => a("/api/moderation/reports"), 403],
  ["staff at North Gate cannot open Gate 2", () => staff2(`/api/staff/hubs/${HUB}/bags`), 403],
  ["vendors cannot see another restaurant", () => vendor("/api/vendor/orders?restaurantId=campus-dosa-co"), 403],
  ["ambassadors cannot manage flags", () => ambassador("/api/admin/flags"), 403],
  ["moderators cannot manage hubs", () => moderator("/api/admin/hubs"), 403],
]) {
  const r = await request();
  check(label, r.status === expected, r);
}
let r = await admin2("/api/admin/hubs/gate-2", { method: "PATCH", body: { status: "paused", version: 1, requestId: randomUUID() } });
check("an admin cannot change another campus's hub (404)", r.status === 404, r);
r = await admin("/api/admin/hubs");
check("admins list only their campus's hubs", r.status === 200 && r.body.items.every((h) => h.campusId === "quad-demo-campus"), r.body?.items?.map((h) => h.id));

// ------------------------------------------------------------------ Zero-Wait last-seat race
const tomorrow = new Date(Date.now() + 86_400_000).toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
r = await a(`/api/zero-wait/slots?hubId=${HUB}&restaurantId=midnight-biryani&date=${tomorrow}`);
check("slots are listed for tomorrow", r.status === 200 && r.body.slots.length > 0, r);
const slot = r.body.slots.find((s) => s.status === "open");
sql(`update public.service_windows set prep_capacity = 1, reserved = 0 where id = '${slot.id}'`);
sql(`delete from public.scheduled_reservations where window_id = '${slot.id}'`);
const reserve = (c, requestId = randomUUID()) =>
  c("/api/zero-wait/reservations", {
    method: "POST",
    body: { slotId: slot.id, hubId: HUB, restaurantId: "midnight-biryani", lines: [{ itemId: "veg-dum-biryani", quantity: 1 }], requestId },
  });
const race = await Promise.all([reserve(a), reserve(b), reserve(c3)]);
const won = race.filter((x) => x.status === 201);
const lost = race.filter((x) => x.status === 409);
check("exactly one of three simultaneous requests gets the last seat", won.length === 1 && lost.length === 2, race.map((x) => x.status));
check("the others get slot_full with alternatives", lost.every((x) => x.body.error.code === "slot_full" && Array.isArray(x.body.alternatives)), lost.map((x) => x.body));
check("the window count matches", sql(`select reserved from public.service_windows where id = '${slot.id}'`) === "1");
const winner = [a, b, c3][race.indexOf(won[0])];
const reservation = won[0].body;
check("prices come from the catalog", reservation.totals.totalPaise > 0 && reservation.lines[0].pricePaise > 0, reservation.totals);

const retryId = randomUUID();
sql(`update public.service_windows set prep_capacity = 3 where id = '${slot.id}'`);
const loser = [a, b, c3].find((c) => c !== winner);
const first = await reserve(loser, retryId);
const second = await reserve(loser, retryId);
check("a retried reservation returns the same reservation", first.status === 201 && second.status === 201 && first.body.id === second.body.id, [first.status, second.status]);
check("a retry does not take another seat", sql(`select reserved from public.service_windows where id = '${slot.id}'`) === "2");
r = await loser(`/api/zero-wait/reservations/${first.body.id}/cancel`, { method: "POST", body: { version: first.body.version, requestId: randomUUID() } });
check("cancelling releases the seat", r.status === 200 && r.body.status === "cancelled" && sql(`select reserved from public.service_windows where id = '${slot.id}'`) === "1", r);
r = await winner(`/api/zero-wait/reservations/${reservation.id}`);
check("the owner reads the reservation", r.status === 200 && r.body.id === reservation.id, r.status);
r = await (winner === a ? b : a)(`/api/zero-wait/reservations/${reservation.id}`);
check("another student cannot read it (404)", r.status === 404, r);

// Delay with a proposal.
r = await admin(`/api/admin/capacity/${slot.id}/delay`, {
  method: "POST",
  body: { minutes: 20, reason: "Kitchen rush", version: Number(sql(`select version from public.service_windows where id = '${slot.id}'`)), requestId: randomUUID() },
});
check("an admin delays the window", r.status === 200 && r.body.status === "delayed", r);
r = await winner(`/api/zero-wait/reservations/${reservation.id}`);
check("the student sees the delay and a proposal, unchanged window", r.body.delay?.minutes === 20 && r.body.proposedChange && r.body.slot.id === slot.id, r.body);
r = await winner(`/api/zero-wait/reservations/${reservation.id}/respond`, { method: "POST", body: { accept: false, version: r.body.version, requestId: randomUUID() } });
check("declining cancels with a refund", r.status === 200 && r.body.status === "cancelled", r);
r = await winner("/api/notifications");
check("delay notifications arrive in the inbox", r.status === 200 && r.body.notifications.some((n) => n.kind === "reservation_change"), r.body?.notifications?.map((n) => n.kind));
sql(`update public.service_windows set delay_minutes = 0, delay_reason = null where id = '${slot.id}'`);

// ------------------------------------------------------------------ routines
r = await a("/api/routines", {
  method: "POST",
  body: { name: "Lunch", preset: "lunch_break", weekdays: [1, 2, 3, 4, 5], time: "13:00", restaurantId: "campus-dosa-co", hubId: HUB, requestId: randomUUID() },
});
check("a routine is created with reminders off", r.status === 201 && r.body.reminders.enabled === false && r.body.upcoming.length === 5, r);
const routine = r.body;
r = await a(`/api/routines/${routine.id}/skip`, { method: "POST", body: { date: routine.upcoming[0].date, version: routine.version, requestId: randomUUID() } });
check("an occurrence is skipped", r.status === 200 && r.body.upcoming[0].skipped === true, r.body?.upcoming?.[0]);
r = await b(`/api/routines/${routine.id}`, { method: "PATCH", body: { status: "paused", version: 2, requestId: randomUUID() } });
check("another student cannot edit it (404)", r.status === 404, r);
r = await a(`/api/routines/${routine.id}`, { method: "DELETE" });
check("the routine is cancelled", r.status === 204, r);
check("routines never created an order or reservation",
  sql(`select count(*) from public.scheduled_reservations r join public.routines t on t.user_id = r.user_id where t.id = '${routine.id}' and r.created_at > t.created_at`) === "0");

// ------------------------------------------------------------------ DineTogether last-seat race
const eventId = "chai-circle-d2";
sql(`delete from public.dining_participants where event_id = '${eventId}'`);
sql(`update public.dining_events set joined_count = 0, capacity = 2, hidden = false where id = '${eventId}'`);
await d(`/api/dine-together/events/${eventId}/join`, { method: "POST", body: { requestId: randomUUID() } }).then((x) =>
  check("another campus's meal is invisible", x.status === 404, x));
sql(`insert into public.dining_participants (event_id, user_id) values ('${eventId}', 'd0000000-0000-4000-8000-00000000000d')`);
sql(`update public.dining_events set joined_count = 1 where id = '${eventId}'`);
const joins = await Promise.all([a, b, c3].map((c) => c(`/api/dine-together/events/${eventId}/join`, { method: "POST", body: { requestId: randomUUID() } })));
check("exactly one of three simultaneous joins gets the last seat",
  joins.filter((x) => x.status === 200).length === 1 && joins.filter((x) => x.status === 409 && x.body.error.code === "event_full").length === 2,
  joins.map((x) => x.status));
check("the seat count matches", sql(`select joined_count from public.dining_events where id = '${eventId}'`) === "2");
sql(`delete from public.dining_participants where event_id = '${eventId}'`);
sql(`update public.dining_events set joined_count = 0, capacity = 6 where id = '${eventId}'`);

// ------------------------------------------------------------------ reports and moderation
r = await a("/api/social/reports", { method: "POST", body: { targetType: "event", targetId: eventId, category: "spam", details: "Looks like an advert", requestId: randomUUID() } });
check("a report returns only a receipt", r.status === 201 && Object.keys(r.body).sort().join() === "createdAt,id,status", r);
const reportId = r.body.id;
r = await moderator(`/api/moderation/reports/${reportId}`);
check("the moderator reads it without the reporter's identity", r.status === 200 && !/a0000000|student\.a/.test(JSON.stringify(r.body)), r.status);
r = await admin2(`/api/moderation/reports/${reportId}`);
check("another campus cannot read it (404)", r.status === 404, r);

// ------------------------------------------------------------------ privacy in operator views
r = await staff(`/api/staff/hubs/${HUB}/bags`);
const codes = sql(`select string_agg(quad_private.bag_code(b), ',') from public.order_bags b where b.collected_at is null`).split(",").filter(Boolean);
check("staff queue never contains pickup codes", r.status === 200 && codes.every((code) => !JSON.stringify(r.body).includes(`"${code}"`)), r.status);
r = await vendor("/api/vendor/orders");
check("vendor batches carry no codes, payments or identities", r.status === 200 && !/SIM-|@quad\.test|pickupCode/.test(JSON.stringify(r.body)), r.status);

// ------------------------------------------------------------------ TISS campuses
const { c: tiss } = accounts["student.tiss"];
const { c: tissAdmin } = accounts["admin.tiss"];
const { c: tissStaff } = accounts["staff.tissmain"];
r = await tiss("/api/catalog?hubId=tiss-main-gate");
check("Main Campus · Main Gate has a populated simulated catalog", r.status === 200 && r.body.restaurants.length === 8, r.body?.restaurants?.length);
r = await tiss("/api/pools?hubId=tiss-main-gate");
check("demo pools are labelled and not joinable",
  r.status === 200 && r.body.pools.some((p) => p.simulated) && r.body.pools.filter((p) => p.simulated).every((p) => p.projectedFeePaise === null),
  r.body?.pools?.map((p) => [p.simulated, p.projectedFeePaise]));
const demo = r.body.pools.find((p) => p.simulated);
r = await tiss(`/api/pools/${demo.id}/join`, { method: "POST", body: { version: demo.version, requestId: randomUUID() } });
check("joining a demo pool is refused", r.status === 409, r);
r = await tiss("/api/pools?hubId=tiss-new-gate");
check("the two Main Gates are separate pool destinations", r.body.pools.every((p) => p.hubId === "tiss-new-gate"), r.body?.pools?.map((p) => p.hubId));
r = await tissStaff("/api/staff/hubs/tiss-new-gate/bags");
check("Main Campus staff cannot open New Campus pickup", r.status === 403, r);
r = await tissAdmin("/api/admin/hubs");
check("the TISS admin manages both TISS campuses", r.status === 200 && r.body.total === 11, r.body?.total);
r = await tiss("/api/food-guide", { method: "POST", body: { hubId: "tiss-main-gate", query: "Hostel 5 ke liye kuch 150 ke andar", previous: null, requestId: randomUUID() } });
check("Food Guide asks before switching campus", r.status === 200 && r.body.campusMismatch?.mentionedCampusId === "tiss-new", r.body?.campusMismatch);
r = await tiss("/api/swiggy/status");
check("Swiggy status reports no guest discovery", r.status === 200 && r.body.guestDiscovery === false, r.body);

console.log(failures ? `\n${failures} check(s) failed` : "\nall checks passed");
process.exit(failures ? 1 : 0);
