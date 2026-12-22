# Local Supabase

Round 2 accounts, preferences and carts. Everything here targets the **local**
stack only. Do not link or push to a hosted project.

## Without Supabase

Leave `NEXT_PUBLIC_SUPABASE_URL` or `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`
unset. `/api/session` reports `mode: "demo"`, `/api/catalog` serves the
simulated catalog, and private routes return `503 accounts_unavailable`.

## Setup

Requires Docker with roughly 5 GB free disk for the images.

```sh
supabase start            # first run pulls images
supabase db reset         # applies migrations, seed.sql and seeds/*.sql
supabase test db          # pgTAP: RLS, isolation and cart transaction tests
supabase status -o env    # shows the local API URL and publishable key
```

Put the local values in `.env.local` (git-ignored):

```sh
NEXT_PUBLIC_SUPABASE_URL=http://127.0.0.1:54321
NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=<publishable key from supabase status>
```

The service role key is not used by the app. Do not add it to `.env.local`.

Seeded local test accounts (public sign-up is disabled):

| Email | Password |
| --- | --- |
| student.a@quad.test | quad-local-test |
| student.b@quad.test | quad-local-test |
| student.c@quad.test | quad-local-test |
| admin@quad.test | quad-local-test (app_metadata.role = admin, for observed analytics) |

Then run the app and the two-account API check:

```sh
pnpm dev
node supabase/scripts/api-smoke.mjs http://localhost:3000
node supabase/scripts/pools-smoke.mjs http://localhost:3000   # needs psql for the deadline check
node supabase/scripts/checkout-smoke.mjs http://localhost:3000   # Round 4 checkout, payment, order and pickup
node supabase/scripts/autosplit-crosscheck.mjs 500                 # TypeScript vs database AutoSplit
node supabase/scripts/food-guide-smoke.mjs http://localhost:3000    # Round 5 Food Guide, events and analytics
```

## Files

- `migrations/` — schema, grants, RLS and `replace_cart`.
- Round 3 adds pools, private memberships, request deduplication and aggregate
  Pulse. Writes go through `create_pool`, `join_pool`, `leave_pool` and
  `replace_cart`; internal helpers live in the unexposed `quad_private` schema.
  Apply new migrations without a reset: `supabase migration up --local`.
- Round 4 adds checkouts that open when a pool locks, AutoSplit quotes stored
  per version, simulated payments, orders and private pickup codes. All amounts
  are computed in `quad_private.compute_quote`; students reference versions only.
  The Data API loads `pg_safeupdate`, so every UPDATE and DELETE needs a WHERE.
- Round 5 adds catalog attributes (category, filling, high_protein), Food Guide
  search and action records (structured intent only, no query text) and
  `campus_analytics`, which requires `app_metadata.role = 'admin'`.
- `seed.sql` — generated from `src/lib/marketplace/demo-catalog.ts`. Regenerate
  with `pnpm test:run tests/unit/marketplace/seed.test.ts -u`.
- `seeds/local-test-users.sql` — local-only test accounts.
- `tests/database/` — pgTAP tests.

## Realtime

`public.pools` is in the `supabase_realtime` publication. Its rows hold only
aggregate counts, so a change notification reveals no student or cart.
`src/lib/pools/realtime.ts` subscribes per hub and only triggers a refetch
through the authorized API. The reduced local stack (`supabase start -x
realtime,...`) has no Realtime service, so the subscription path is unverified;
polling remains the baseline and the hook reports `live: false`.

## Operations, scheduling and social (rounds 6–8)

Apply the new migrations without resetting, then load the new seeds once:

```bash
supabase migration up --local
psql "postgresql://postgres:postgres@127.0.0.1:54322/postgres" -f supabase/seeds/campus-operations.sql
psql "postgresql://postgres:postgres@127.0.0.1:54322/postgres" -f supabase/seeds/local-test-users.sql
psql "postgresql://postgres:postgres@127.0.0.1:54322/postgres" -f supabase/seeds/tiss-scenario.sql
```

After `supabase migration up`, regenerate and reload the catalog seed so the
TISS campuses and hubs exist: `psql … -f supabase/seed.sql` (idempotent).

Both seed files are idempotent. Re-running `campus-operations.sql` moves the
DineTogether meals to the next seven campus days, which resets the
competition scenario without touching sign-ups.

Test accounts (password `quad-local-test`) and their server-assigned roles:
`admin@`, `moderator@`, `ambassador@` (Quad Demo Campus), `staff@` (Gate 2),
`vendor@` (Midnight Biryani), `admin2@` and `staff2@` (Quad North Campus),
`student.a@`–`student.c@` (Quad Demo Campus) and `student.d@` (Quad North Campus).
TISS: `student.tiss@` (Main Campus · Main Gate), `student.tissnew@` (New Campus ·
Hostel 5), `admin.tiss@` (both TISS campuses), `staff.tissmain@` and
`staff.tissnew@` (one Main Gate each).

Checks:

```bash
supabase test db                                    # includes operations, tiss and profiles suites
node supabase/scripts/operations-smoke.mjs http://localhost:3000   # races, roles, privacy (needs psql)
```

Setup, roles, background processing, realtime, rate limits and recovery
procedures are in [docs/backend-operations.md](../docs/backend-operations.md).
