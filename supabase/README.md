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

Then run the app and the two-account API check:

```sh
pnpm dev
node supabase/scripts/api-smoke.mjs http://localhost:3000
```

## Files

- `migrations/` — schema, grants, RLS and `replace_cart`.
- `seed.sql` — generated from `src/lib/marketplace/demo-catalog.ts`. Regenerate
  with `pnpm test:run tests/unit/marketplace/seed.test.ts -u`.
- `seeds/local-test-users.sql` — local-only test accounts.
- `tests/database/` — pgTAP tests.
