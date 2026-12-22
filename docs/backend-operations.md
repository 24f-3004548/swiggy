# Backend operations

How the Swiggy Quad backend is set up, configured and operated. It covers the
local stack, environment, roles, migrations, background processing, realtime,
rate limits, privacy rules and recovery. Product behaviour lives in
[context.md](../context.md); local database details live in
[supabase/README.md](../supabase/README.md).

## Services

| Service | Required | Notes |
| --- | --- | --- |
| Next.js app (`src/app/api`) | Yes | All business rules run in Postgres functions; routes validate input and map errors. |
| Supabase Postgres | For account mode | Without it the app runs in demo mode with browser fixtures and every account-only route returns `503 accounts_unavailable`. |
| Supabase Auth | For account mode | Email and password sign-in. Sign-up is disabled locally. |
| Supabase Realtime | Optional | Private broadcast channels for invalidation. Polling covers everything when it is off. |
| pg_cron | Optional | Runs `public.run_maintenance()` every minute. Without it, deadlines settle lazily on reads. |
| Supabase Vault | Yes, with the Round 6–8 migrations | Holds the HMAC key that derives pickup codes. |
| Sarvam, Swiggy MCP | Optional | Food Guide works without them (see Food Guide below). |

Local stack with Realtime, using images already on disk:

```bash
supabase start -x storage-api,imgproxy,mailpit,postgres-meta,studio,edge-runtime,logflare,vector,supavisor
supabase migration up --local        # never `db reset` on a stack with data you want to keep
```

After starting Realtime on a stack where it was off when migrations ran, run
`select quad_private.install_realtime_policy();` once (as `postgres`) to add
the topic policy on `realtime.messages`.

## Environment

All variables are optional; see `.env.example`.

| Variable | Scope | Purpose |
| --- | --- | --- |
| `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | Browser + server | Enable account mode. Publishable key only; no service key is used by the app. |
| `RATE_LIMIT_SECRET` | Server | ≥32 random characters. Signed-out callers are rate limited by an HMAC of their address with this secret. Without it, signed-out limits are per instance. |
| `FOOD_GUIDE_RATE_LIMIT_PER_MINUTE` | Server | Food Guide searches per minute per caller (1–1000, default 20). |
| `SARVAM_API_KEY` | Server | Language understanding in Food Guide. |
| `SWIGGY_TOKEN_KEY` | Server | Base64 of 32 bytes. Encrypts each student's Swiggy tokens; without it Swiggy discovery reports `unavailable`. |
| `SWIGGY_MCP_URL`, `SWIGGY_CLIENT_ID`, `QUAD_PUBLIC_ORIGIN` | Server | Swiggy server (default production food server), optional issued client id, public origin for the OAuth redirect. See [docs/swiggy-mcp-setup.md](swiggy-mcp-setup.md). |
| `FOOD_GUIDE_FORCE_PROVIDER_FAILURE` | Tests only | `1` forces provider failure paths. |

## Roles

Roles are rows in `quad_private.role_assignments`, which no client role can
read or write. `user_metadata` is never consulted; `app_metadata.role = admin`
(also server-controlled) marks a platform analytics administrator only.

| Role | Scope | May |
| --- | --- | --- |
| Student | Own account | Order, pool, reserve, routines, social features. |
| Admin | Campus | Campuses, hubs, restaurants, fee rules, flags, capacity, incidents, audit; moderation; delay windows; staff and vendor actions on their campus. |
| Moderator | Campus | Read and resolve confidential reports on their campus; hide events or circles; restrict a person from discovery. |
| Ambassador | Campus | Onboarding tasks, hub feedback, escalations, suppressed campus metrics. No configuration. |
| Hub staff | Hub | Queue for their hub (including alternate-hub bags), verify codes, recover locked bags, hand over bags. |
| Vendor | Restaurant service area | Menu availability, consolidated batches, preparation status, unavailable items, demand, window delays. |

Restaurants have one identity and explicit service areas (`restaurant_campuses`).
A campus admin pauses or tunes a restaurant only on their own campus and
delays only their campus's windows; the shared menu belongs to the vendor or
the restaurant's home-campus admin.

Profiles (`GET/PATCH /api/profile`) hold display name, avatar, language, theme
and notification toggles. They have no role field; display names that imitate
a role or organisation are rejected in the API and the database.

Assign roles with SQL as `postgres` (there is deliberately no API for it):

```sql
insert into quad_private.role_assignments (user_id, role, campus_id, hub_id, restaurant_id)
values ('<auth user id>', 'staff', 'quad-demo-campus', 'gate-2', null);
```

`GET /api/session` returns `role`, `roles` and `scope` from `public.my_roles()`.
Rows outside a caller's scope behave as if they do not exist (`404`), so
existence is not leaked across campuses.

## Migrations

Forward-only, applied with `supabase migration up`. Each new table has RLS on
and no client grants; clients reach data only through `security definer`
functions with `set search_path = ''`, an `auth.uid()` check and execute
revoked from `public` and `anon`.

| Migration | Adds |
| --- | --- |
| `…_operations_foundation` | Roles, audit log, request idempotency, feature flags, fee rules, incidents, hub feedback, onboarding tasks, operational columns on campuses, hubs, restaurants and menu items. |
| `…_zero_wait_routines` | Simulated capacity, service windows, reservations and events, routines and skips, notifications, pickup code derivation. |
| `…_social_safety_dining_circles` | Social profiles, blocks, venues, DineTogether, circles, reports and moderation audit. |
| `…_staff_pickup_vendor` | Drops stored pickup codes; staff verification; vendor batches; post-payment item removal with simulated refunds. |
| `…_campus_administration` | Admin and ambassador functions; operations analytics. |
| `…_realtime_reliability` | Realtime signals and topic policy, maintenance job, shared rate limits. |
| `…_tiss_campus_model` | Institutions; campus reference locations with sources; proposed hubs; restaurants serving several campuses; `pools.simulated`; campus fee rules in new quotes; vendor delay fields. |
| `…_swiggy_connections` | Encrypted per-student Swiggy tokens and cached client registrations. |
| `…_tiss_demo_scenario` | Display-only demo pools and their refresh; `dinner` preset; `outdoor` venues. |
| `…_student_profiles` | Owner-only profile (display name, avatar, language, theme, notification toggles); partial updates with version conflicts; inbox honours toggles. |
| `…_restaurant_service_areas` | `restaurant_campuses` (per-campus status and prep time); vendors assigned per service area; windows carry the hub's campus (existing rows corrected); campus admins manage only their service areas and windows. |
| `…_fee_rule_scheduling` | Several active rules per campus; the latest effective one applies, so future-dated rules do not displace the current one early. |

Seeds: `supabase/seed.sql` (generated catalog, including TISS campuses and hubs), `supabase/seeds/tiss-scenario.sql` (TISS venues, meals, circles, demo pools), `supabase/seeds/campus-operations.sql`
(second campus, capacity, flags, fee rule, venues, meals, circles; safe to re-run
to refresh meal times) and `supabase/seeds/local-test-users.sql` (local test
accounts and role assignments; local only).

## Error codes

Database functions raise `QAxxx` SQLSTATEs with safe messages; `src/lib/operations/rpc.ts`
maps them. Outcomes that must persist (wrong pickup codes, full windows) are
returned rather than raised, because raising rolls back.

## Idempotency and concurrency

- Every mutation carries a client `requestId`. `quad_private.ops_requests`
  records (account, request, action, target). A retry returns the current state
  of the same target; reusing an id for another action is `409 request_conflict`.
- Versioned rows reject stale writes with `409 stale_version`.
- Capacity is enforced under row locks: a reservation locks its window row; a
  DineTogether join locks the event row. Lock order for reservations is windows
  by id, then the reservation.
- Rescheduling holds a seat in the proposed window until the student accepts or
  declines; nothing moves without their answer.

## Background processing

Transitions and who performs them:

| Transition | Required timing | Performed by |
| --- | --- | --- |
| Pool closes (lock or expire) | At `closes_at` | `run_maintenance` every minute; also lazily on pool reads and writes. Demo pools expire instead of locking and are topped up by the same job. |
| Checkout deadline (cancel unpaid, place paid) | At `confirm_deadline` | `run_maintenance`; also lazily on checkout reads and writes. |
| Order progress, reservation status | Display only | Computed from timestamps on read; no background work needed. |
| Routine reminders | Before each occurrence | `run_maintenance` (all students) and lazily when a student opens notifications. |
| Pruning (request ids after 7 days, rate buckets after 1 hour) | Housekeeping | `run_maintenance`. |

`run_maintenance()` takes an advisory lock (one run at a time), handles each
item in its own subtransaction so one failure does not block others, and
records counts in `quad_private.maintenance_runs`. Every step is idempotent:
settling an already-settled pool, re-sending a reminder (dedupe key) or
re-pruning is a no-op, so retries cannot create duplicate orders, charges,
reservations or reminders.

Monitoring: `GET /api/admin/maintenance` (admins) reports the last run, the
last run's failures and stalled pools and checkouts (overdue by more than two
minutes). Without pg_cron, run it from any scheduler with the service role:

```bash
curl -X POST "$SUPABASE_URL/rest/v1/rpc/run_maintenance" \
  -H "apikey: $SERVICE_ROLE_KEY" -H "Authorization: Bearer $SERVICE_ROLE_KEY"
```

## Realtime

Row triggers broadcast `{kind, id, at}` with event `invalidate` on private
topics: `hub:<hubId>` (pools, slots, events), `user:<userId>` (checkout, order,
reservation, notification), `staff:<hubId>` (bags) and `vendor:<restaurantId>`
(batches, menu). Payloads never carry amounts, identities, codes, reports or
cart contents. `public.realtime_topic_allowed` authorizes each topic. Broadcast
errors never fail the originating transaction. Clients (`src/lib/realtime/client.ts`)
refetch on every signal and once after every subscribe, debounce bursts, remove
channels on unmount, hub change and sign-out, and keep polling.

## Rate limits

| Endpoint | Limit | Keyed by |
| --- | --- | --- |
| `POST /api/food-guide` | `FOOD_GUIDE_RATE_LIMIT_PER_MINUTE` (20) per minute | Account, or HMAC of address |
| `POST /api/session` (sign-in) | 10 per minute | HMAC of address (Supabase Auth also limits) |
| Food Guide searches recorded | 30 per minute per account | Database |
| Social reports | 10 per hour per account | Database |
| Sarvam calls | 60 per minute per instance | Instance |

Shared limits use `public.take_rate_limit`, a fixed-window counter in the
database. If it is unavailable, the per-instance limiter applies (fail open to
a bounded local limit, never unlimited).

## Privacy rules

- Pickup codes are derived (`quad_private.pickup_code`, HMAC-SHA256 with the
  Vault key `quad_pickup_code_key`, keyed by bag and epoch) and never stored.
  They appear only in the owning student's order or reservation. Staff type the
  code the student shows them. Recovery bumps the epoch, so the old code stops
  working. Codes expire 12 hours after arrival or recovery.
- Staff, vendor, analytics, audit and realtime payloads never contain codes,
  payment references or student identities.
- Students see one another only as "First L." with an opaque `socialId`, and
  only after opting in. Blocks hide people in both directions.
- Reports are visible only to moderators and admins of the report's campus;
  reporters appear as an opaque label.
- Aggregates below three are suppressed.
- Logs record error codes and provider failure kinds only: no credentials, raw
  queries, request bodies or codes.

## Recovery procedures

| Situation | Action |
| --- | --- |
| Stalled pools or checkouts reported | Check `select * from cron.job_run_details order by start_time desc limit 5;`. Run `select public.run_maintenance();` as `postgres`. Re-running is safe. |
| A bag is locked after wrong codes | Hub staff use Recover with a reason after checking the student in person. A new code appears in the student's order. |
| Pickup code key suspected leaked | Rotate: `select vault.update_secret((select id from vault.secrets where name = 'quad_pickup_code_key'), encode(extensions.gen_random_bytes(32), 'hex'));`. Every unused code changes; students see new codes. |
| Kitchen running late | Admin or vendor sets a delay on the window. Students are notified; past the window end they get a held seat in the next window to accept or decline (full refund). |
| Item unavailable after payment | Vendor marks it unavailable on the batch. Students get a simulated refund and a notification; totals only decrease. |
| Realtime down | Nothing to do: clients poll. After re-enabling, run `quad_private.install_realtime_policy()` if the policy is missing. |
| Shared rate limiter errors | Requests fall back to per-instance limits; check database health. |
| Wrong role granted | Delete the row from `quad_private.role_assignments`; the change applies on the next request. |

## Known limitations

- Capacity, rider availability, preparation times, delays and payments are
  simulated and labelled as such.
- Fee rules apply to new quotes on the rule's campus once active and
  effective: the active rule with the latest effective time that has passed
  (`quad_private.applicable_fee_rule`). Cart, pool, Food Guide, reservation and
  checkout quotes all read the same schedule (`public.fee_schedule`).
  Confirmed quotes and reservations are snapshots and never change. Without an
  active rule the illustrative default applies. The savings metric still
  measures against the illustrative ₹40 solo fee.
- Demo pools (`simulated = true`) are display-only: they cannot be joined and
  expire instead of locking, so simulated participants never affect real fees.
- Swiggy discovery needs each student's own Swiggy sign-in; live behaviour is
  not yet verified end to end (see docs/swiggy-mcp-setup.md).
- Capacity is modelled per restaurant-hub window, not shared across hubs.
- Notifications are in-app only; no SMS, email or push provider is connected.
- Platform analytics (`campus_analytics`, `operations_analytics`) are for
  platform administrators (`app_metadata.role = admin`); campus admins get
  scoped operational views instead.
- `x-forwarded-for` is trusted for signed-out rate limits; deploy behind a proxy
  that sets it.
