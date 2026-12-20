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

Then run the app and the two-account API check:

```sh
pnpm dev
node supabase/scripts/api-smoke.mjs http://localhost:3000
node supabase/scripts/pools-smoke.mjs http://localhost:3000   # needs psql for the deadline check
```

## Files

- `migrations/` — schema, grants, RLS and `replace_cart`.
- Round 3 adds pools, private memberships, request deduplication and aggregate
  Pulse. Writes go through `create_pool`, `join_pool`, `leave_pool` and
  `replace_cart`; internal helpers live in the unexposed `quad_private` schema.
  Apply new migrations without a reset: `supabase migration up --local`.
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
