#!/usr/bin/env node
// Cross-checks the TypeScript AutoSplit against the database implementation on
// random checkouts. Runs everything inside one transaction that rolls back.
// Usage: node supabase/scripts/autosplit-crosscheck.mjs [scenarios]   (needs psql and local Supabase)
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { autoSplit } from "../../src/lib/checkout/autosplit.ts";

const DB_URL = process.env.DB_URL ?? "postgresql://postgres:postgres@127.0.0.1:54322/postgres";
const RUNS = Number(process.argv[2] ?? 200);
const ITEMS = [
  "spicy-paneer-rice-bowl", "veg-dum-biryani", "chicken-dum-biryani", "mutton-biryani", "masala-dosa",
  "ghee-podi-idli", "jain-plain-dosa", "egg-kathi-roll", "paneer-tikka-roll", "chicken-tikka-roll",
  "vegan-buddha-bowl", "chana-chaat-salad",
];
const FEES = [4000, 2000, 1000, 0];
const USERS = Array.from({ length: 6 }, (_, i) => `e0000000-0000-4000-8000-00000000000${i}`);
const pick = (max) => Math.floor(Math.random() * (max + 1));
// jsonb reorders keys, so compare with sorted keys at every level.
const canon = (value) =>
  JSON.stringify(value, (_key, v) =>
    v && typeof v === "object" && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => a.localeCompare(b))) : v);
const q = (value) => `'${String(value).replaceAll("'", "''")}'`;

const scenarios = [];
let sql = `begin;\nset local client_min_messages = warning;\n`;
sql += `insert into auth.users (instance_id, id, aud, role, email) values ${USERS.map(
  (id, i) => `('00000000-0000-0000-0000-000000000000', ${q(id)}, 'authenticated', 'authenticated', 'xcheck${i}@quad.test')`,
).join(", ")} on conflict do nothing;\n`;

for (let run = 0; run < RUNS; run++) {
  const n = 1 + pick(4);
  const ids = Array.from({ length: n }, () => randomUUID()).sort();
  const items = [...ITEMS].sort(() => Math.random() - 0.5);
  const line = () => ({
    itemId: items.pop(),
    quantity: 1 + pick(4),
    unitPricePaise: pick(30000),
    unitPackagingPaise: pick(800),
    unitTaxPaise: pick(1500),
  });
  const participants = ids.map((id) => ({
    id,
    lines: Array.from({ length: pick(2) }, line).sort((a, b) => a.itemId.localeCompare(b.itemId)),
  }));
  const sharedDishes = Array.from({ length: pick(2) }, () => {
    const owner = pick(n - 1);
    return {
      ...line(),
      owner,
      portions: Object.fromEntries(ids.map((id, i) => [id, i === owner ? 1 + pick(3) : pick(3)]).filter(([, p]) => p > 0)),
    };
  }).sort((a, b) => a.itemId.localeCompare(b.itemId));
  const mode = pick(1) ? "EQUAL" : "ITEMIZED";
  const offer = pick(1) ? pick(8000) + 1 : 0;
  const pool = randomUUID();
  scenarios.push({ pool, ids, participants, sharedDishes, mode, offer, n });

  sql += `insert into public.pools (id, restaurant_id, hub_id, status, capacity, participants, closes_at)
    values (${q(pool)}, 'midnight-biryani', 'gate-2', 'LOCKED', 8, ${n}, now());\n`;
  sql += `insert into public.checkouts (pool_id, restaurant_id, hub_id, confirm_deadline)
    values (${q(pool)}, 'midnight-biryani', 'gate-2', now() + interval '1 hour');\n`;
  ids.forEach((id, i) => {
    sql += `insert into public.checkout_participants (id, pool_id, user_id, equal_vote)
      values (${q(id)}, ${q(pool)}, ${q(USERS[i])}, ${mode === "EQUAL"});\n`;
  });
  const insertLine = (owner, l, shared) =>
    `insert into public.checkout_lines (id, pool_id, owner_id, item_id, name, quantity, unit_price_paise, unit_packaging_paise, unit_tax_paise, shared)
      values (${q(l.lineId)}, ${q(pool)}, ${q(owner)}, ${q(l.itemId)}, ${q(l.itemId)}, ${l.quantity}, ${l.unitPricePaise}, ${l.unitPackagingPaise}, ${l.unitTaxPaise}, ${shared});\n`;
  for (const p of participants) for (const l of p.lines) sql += insertLine(p.id, { ...l, lineId: randomUUID() }, false);
  for (const d of sharedDishes) {
    const lineId = randomUUID();
    sql += insertLine(ids[d.owner], { ...d, lineId }, true);
    for (const [pid, portions] of Object.entries(d.portions)) {
      sql += `insert into public.checkout_portions values (${q(lineId)}, ${q(pid)}, ${portions});\n`;
    }
  }
  sql += offer
    ? `insert into public.restaurant_offers values ('midnight-biryani', 'xcheck', 0, ${offer})
         on conflict (restaurant_id) do update set min_subtotal_paise = 0, discount_paise = ${offer};\n`
    : `delete from public.restaurant_offers where restaurant_id = 'midnight-biryani';\n`;
  sql += `select quad_private.compute_quote(${q(pool)});\n`;
  sql += `select jsonb_build_object('run', ${run}, 'shares', jsonb_object_agg(participant_id, jsonb_build_object(
      'lines', lines, 'itemsPaise', items_paise, 'sharedPaise', shared_paise, 'discountPaise', discount_paise,
      'packagingPaise', packaging_paise, 'taxPaise', tax_paise, 'deliveryPaise', delivery_paise,
      'roundingPaise', rounding_paise, 'totalPaise', total_paise)))
    from public.checkout_shares where pool_id = ${q(pool)};\n`;
}
sql += "rollback;\n";

const output = execFileSync("psql", [DB_URL, "-qAt", "-v", "ON_ERROR_STOP=1"], { input: sql, maxBuffer: 64 << 20 })
  .toString()
  .split("\n")
  .filter((row) => row.startsWith("{"));

let mismatches = 0;
for (const row of output) {
  const { run, shares: database } = JSON.parse(row);
  const s = scenarios[run];
  const named = (l) => ({ ...l, name: l.itemId });
  const food = [...s.participants.flatMap((p) => p.lines), ...s.sharedDishes].reduce(
    (sum, l) => sum + l.unitPricePaise * l.quantity,
    0,
  );
  const ts = autoSplit({
    mode: s.mode,
    participants: s.participants.map((p) => ({ id: p.id, lines: p.lines.map(named) })),
    sharedDishes: s.sharedDishes.map((d) => ({ ...named(d), portions: d.portions })),
    discountPaise: Math.min(s.offer, food),
    deliveryFeePerStudentPaise: FEES[Math.min(s.n, 4) - 1],
  }).shares;
  if (canon(ts) !== canon(database)) {
    mismatches += 1;
    if (mismatches <= 4) {
      for (const id of s.ids) {
        for (const key of Object.keys(ts[id] ?? {})) {
          if (canon(ts[id][key]) !== canon(database[id]?.[key])) {
            console.log(`MISMATCH run ${run} mode ${s.mode} n ${s.n} offer ${s.offer} ${key}: ts=${canon(ts[id][key])} db=${canon(database[id]?.[key])}`);
          }
        }
      }
    }
  }
}
console.log(`${output.length} scenarios compared, ${mismatches} mismatches`);
process.exit(mismatches || output.length !== RUNS ? 1 : 0);
