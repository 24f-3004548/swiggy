# Swiggy Quad execution plan

**Status** — Round 2 integrated. Round 3 below is active. Previous assignments are archived.

Codex maintains this file. [Product context](context.md) defines behavior, [design](design.md) defines interaction quality and [the roadmap](implementation-plan.md) covers the full pilot.

## Release sequence

| Round | Claude A | Claude B | Evidence for Codex review |
| --- | --- | --- | --- |
| 1 · Demo foundation | Root app, campus setup, responsive home | Pure fee and quote functions, tests | Saved hub survives reload and the Gate 2 fixture reconciles |
| 2 · Accounts and marketplace | Login, discovery, menu and cart | Supabase schema, Auth, RLS, seed and cart persistence | Two accounts cannot read one another's carts |
| 3 · Smart Pools | Create, room, join, leave and Pulse | Membership transactions, Realtime, matching and expiry | Two sessions agree on fees after join, leave and reconnect |
| 4 · AutoSplit and pickup | Review, confirmation, tracking and pickup | Allocation, versioned settlement, idempotency and codes | One simulated order, exact shares and private codes |
| 5 · Competition demo | Food Guide and basic metrics view | Intent validation, adapters, fallback and scoped aggregates | Hinglish query to pickup works with providers unavailable |
| 6 · Zero-Wait | Break selection, routines and delay recovery | Capacity, reservations and notifications | Full and delayed windows handled without silent changes |
| 7 · DineTogether | Public meetups, Open Seat, Circles and safety controls | Visibility, capacity, block and report policies | Opt-out and moderation tested with separate accounts |
| 8 · Operations and pilot | Role views and accessibility audit | Operational permissions, reliability and metrics | Role isolation and pilot checklist pass |

The core ordering milestone ends at round 4. The competition walkthrough adds Food Guide and basic aggregate reporting before full scheduling. Later operational tooling stays in the roadmap. Every round includes tests and failure states. Round 1 is a credential-free demo subset of foundation. Authentication and policies remain required for the full foundation milestone.

## Round 1 shared example (archive)

Use **Quad Demo Campus** with Gate 2 (`gate-2`) and Hostel B Lobby (`hostel-b`). Mark all examples as simulated. Use **Midnight Biryani** and **Spicy Paneer Rice Bowl** for the shared example. Keep this example at Gate 2. Hostel B Lobby can demonstrate the empty state.

| Input | Paise |
| --- | ---: |
| Item subtotal | 12900 |
| Packaging | 500 |
| Tax | 600 |
| Discount | 0 |

Three active participants owe an estimated ₹10 delivery each. At four the estimate drops to ₹0. For the bowl, the corresponding totals are ₹150 and ₹140. Capacity is independent of the promotion. No running countdown or interactive join until actual membership exists.

## Claude A · app and onboarding

**Own** root app configuration, package manifest, pnpm lockfile, ignore rules, `.env.example`, `public/`, `src/app/`, `src/components/`, `src/styles/`, `src/lib/demo/` and `tests/e2e/`. Leave all existing Markdown and B's paths alone.

1. Inspect the checkout. Scaffold a pnpm Next.js App Router app with TypeScript, Tailwind, ESLint, `src/` and `@/*`. Set package name to `swiggy-quad`. If generating in a temporary folder, copy only needed scaffold files. Preserve Git, planning files and concurrent work. Avoid nested apps and generated instruction files.
2. Own all installs. Configure Vitest for `tests/unit/**/*.test.ts` and Playwright for `tests/e2e/`. Provide `dev`, `build`, `start`, `lint`, `typecheck`, `test:run` and `test:e2e` scripts. Ignore local secrets, build and test output. Add safe environment placeholders from context. Keep unused providers out of this slice.
3. Build `/onboarding` and `/`. Choose campus and hub, optionally save dietary and budget preferences, persist locally for this demo, allow editing and handle missing or invalid saved values. Show the selected hub and a clearly labeled campus preview. Show the sample meal price and three-person pool preview at Gate 2. Offer a working hub switch from the empty state. Hide unavailable actions.
4. Use a responsive shell, accessible labels, focus and mobile targets. Keep sample inputs in a demo fixture. Do not duplicate fee calculations. Codex wires the quote to the preview after both handoffs.
5. Test first visit, reload, change of hub and recovery from invalid storage in Playwright. Run lint, typecheck, build and browser tests. Report viewport checks and any tooling blockers.

## Claude B · pricing

**Own only** `src/lib/pricing/` and `tests/unit/pricing/`. No installs or edits to shared configuration. Begin with standalone TypeScript and Vitest test source even if A has yet to scaffold. Use relative test imports. Avoid framework, database and provider dependencies.

Export this contract from `src/lib/pricing/index.ts`. The optional schedule is a four-element tuple in paise for one, two, three and four-or-more participants.

```ts
export type FeeSchedule = readonly [number, number, number, number]
export type QuoteInput = {
  participants: number
  subtotalPaise: number
  packagingPaise: number
  taxPaise: number
  discountPaise: number
}
export type Quote = QuoteInput & {
  deliveryFeePaise: number
  totalPaise: number
}
export declare function getDeliveryFeePerStudent(
  participants: number, schedule?: FeeSchedule
): number
export declare function quoteStudent(
  input: QuoteInput, schedule?: FeeSchedule
): Quote
```

- Implement the functions with real bodies. Default schedule is `[4000, 2000, 1000, 0]`. Validate positive safe integer participant counts and nonnegative safe integer money, schedule entries and computed sums. Throw `RangeError` for invalid numeric values or schedule length. An empty pool has no quote.
- For this slice discounts apply to food only. Reject a discount above subtotal. Compute subtotal less discount plus packaging, tax and delivery exactly once. Return a fresh result. No formatting, UI, persistence, network or shared-item allocation yet.
- Test counts 1, 2, 3, 4 and above, custom schedule, Gate 2 totals, odd paise, zero subtotal, invalid counts, invalid money, excessive discount, overflow and input immutability. Run `pnpm test:run tests/unit/pricing` when available. If setup is pending, report the unrun command to Codex.

## Codex integration and handoff

Both workers return their reports directly. Leave shared Markdown unchanged. Use this format.

```text
Worker and round
Files changed
Working behavior and assumptions
Checks run and results
Skipped checks, blockers and requested decisions
```

Codex reviews both diffs, connects A's raw fixture to B's quote function, checks current versus projected totals, and adds a browser assertion for the shared example. Run `pnpm lint`, `pnpm typecheck`, `pnpm test:run`, `pnpm build` and `pnpm test:e2e`. Inspect mobile and desktop rendering, keyboard navigation, reload behavior, labels and ignored secrets. Record actual results here before assigning the next round.

**Round 1 review** — Gate 2 now shows ₹150 at three members and ₹140 at four, with budget feedback. Fixed sparse fee schedule validation. Lint, typecheck, 85 unit tests and 24 desktop/mobile browser tests passed. The standalone production build passed after Turbopack cleared its cache following an internal error. Manual screen-reader and zoom checks remain open. The meal photo is a placeholder.

Keep the frozen default schedule, existing error types and flexible custom tiers. Only advertise savings when fees actually fall. Keep Vitest's .mts config and the current formatter until another domain needs it.

## Round 2 — Accounts, marketplace and private carts

**Goal** — A student can sign in or continue in a labeled local demo, select a hub, find a meal, edit a single-restaurant cart and return to it after reload. Keep the Gate 2 preview. Pool membership and checkout remain later work.

### Shared interface

Use the existing demo IDs as stable public string IDs in both modes. Keep the current Preferences shape and MenuItem and Restaurant fields in `src/lib/demo/`. B owns new `src/lib/marketplace/types.ts` and exports the following types. A can use structurally equivalent local types while B works.

```ts
type Catalog = {
  restaurants: Restaurant[]
  items: (MenuItem & { available: boolean })[]
}
type Cart = {
  hubId: string
  restaurantId: string | null
  lines: { itemId: string; quantity: number }[]
  version: number
  quote: Quote | null
}
type Session = { mode: "demo" | "account"; signedIn: boolean; preferences: Preferences | null }
```

B owns JSON endpoints under `src/app/api/`. Return the object directly on success. Errors return `{ error: { code: string, message: string } }` with safe copy. A owns browser calls. Use same-origin cookies for account sessions.

| Request | Success |
| --- | --- |
| GET /api/session | Session. Demo mode uses A's existing local preferences |
| POST /api/session with email and password | Session for an existing test account |
| DELETE /api/session | Signed-out Session |
| PUT /api/preferences with Preferences | Validated Preferences |
| GET /api/catalog?hubId=gate-2 | Catalog for the selected campus and hub |
| GET /api/cart?hubId=gate-2 | Cart for that user and hub |
| PUT /api/cart with hubId, version and complete lines | Updated Cart. Stale versions return 409 and require refresh |

Demo mode uses A's local adapter for preferences and carts. B supplies the public seeded catalog in demo mode. No demo auth or cart writes on the server. Account mode requires authenticated access to private routes. Missing configuration must fail safely. Never copy demo data into an account automatically.

### Claude A — Marketplace and student experience

Own UI routes under `src/app/` except `api/`, components, styles, public assets, client adapter in `src/lib/client/` and browser tests. B owns dependency changes this round. Leave existing demo types and pricing logic intact.

1. Build /login for account sign-in and labeled demo access when configured. Load session state, support sign-out and isolate account state. Connect onboarding and hub selection to the appropriate adapter.
2. Build /explore, /restaurant/[id] and a reachable cart. Add real search, category and dietary filters, a complete-estimate budget filter, availability, quantity controls and empty recovery. Use project-owned or licensed imagery with source information when available.
3. Persist demo carts by hub across refresh. Use quoteStudent with one participant and quantity-adjusted charges. For accounts render server quotes. Confirm before replacing a restaurant cart. Handle stale versions, failed saves and unavailable items. Avoid checkout controls.
4. Test responsive navigation, first visit, filters, quantity changes, reload, hub isolation, replacement and error recovery. Use Playwright route mocks for API cases while B works. Keep existing tests passing and distinguish mocked evidence from integrated tests.

### Claude B — Supabase, catalog and cart API

Own `supabase/`, `src/app/api/`, `src/lib/marketplace/`, `src/lib/supabase/`, unit and database tests, package manifest and lockfile. Own necessary Supabase session refresh plumbing. Preserve A's UI and existing fixtures.

1. Publish types and a credential-free catalog endpoint first. Extend the existing Gate 2 sample with at least one competing restaurant, multiple categories and an unavailable item. Preserve Hostel B's empty state. Keep demo and database seed IDs aligned.
2. Add Supabase SSR authentication for existing local test accounts, session refresh, logout, scoped preferences, campus, hub, menu and cart migrations. Include repeatable local seeds and safe setup instructions. Do not touch any hosted database.
3. Apply RLS and restrict direct table access. Derive identity from the verified session. Validate campus, hub, item eligibility, availability, positive integer quantities and one restaurant per cart. Recompute charges in paise from trusted records. Empty carts have a null quote. Protect concurrent replacements transactionally.
4. Test demo fallback, signed-out access, malformed writes, price tampering, stale updates and two-account isolation. Run local database tests when available. Report any missing runtime or credentials explicitly. Mocks alone cannot prove RLS.

### Integration gate

Codex reviews the real API connection, verifies the complete browser flow in demo mode and checks account isolation against local Supabase before accepting account mode. Workers report files, commands, results, skipped checks and blockers. No worker commits or pushes. Codex coordinates a single reviewed commit message per round.

## Round 2 review

Codex verified lint, typecheck, 152 unit tests, production build, 52 browser checks, 20 local API checks and 37 pgTAP assertions. Browser account cases used mocks. The real API tests used two local accounts. Fixed Next.js control-flow handling, loopback origin handling and database test isolation after smoke runs. Actual expiration and refresh remain untested. Keep demo-only login when Supabase is absent, omit account email and count all cart quantities including items needing attention. Photography remains pending.

## Round 3 — Smart Pools, Pool Match and Campus Pulse

**Acceptance scenario** — Two students with different carts at Gate 2 share one restaurant pool. Both see ₹20 delivery each, then ₹40 for the remaining student after the other leaves. Neither sees the other's cart. Keep the existing three-to-four student example clearly simulated and separate from real membership.

### Shared contract

B publishes `src/lib/pools/types.ts` first. Reuse existing public IDs, authenticated session cookies, error envelopes and pricing functions. All timestamps are UTC ISO strings. Summaries include viewer-specific membership only.

```ts
type Pool = {
  id: string
  restaurantId: string
  hubId: string
  status: "OPEN" | "LOCKED" | "EXPIRED" | "CANCELLED"
  closesAt: string
  capacity: number
  participants: number
  joined: boolean
  version: number
  deliveryFeePaise: number | null
  projectedFeePaise: number | null
}
type PoolCreate = { restaurantId: string; hubId: string; capacity: number; durationMinutes: number; requestId: string }
type PoolChange = { version: number; requestId: string }
type PulseEvent = { id: string; restaurantId: string; hubId: string; participants: number; occurredAt: string }
```

| Method and path | Response |
| --- | --- |
| GET /api/pools?hubId=gate-2 | { pools: Pool[], serverTime: string } |
| GET /api/pools/[id] | { pool: Pool, serverTime: string } |
| POST /api/pools with PoolCreate | { pool: Pool, serverTime: string } |
| POST /api/pools/[id]/join or /leave with PoolChange | { pool: Pool, serverTime: string } |
| GET /api/pulse?hubId=gate-2 | { events: PulseEvent[] } |

- Create also joins the creator. Limit capacity to 2–8 and duration to 5, 10 or 15 minutes. Use UUID request IDs and reuse on retry. Deduplicate before version checks. Return 409 for stale, full, closed or conflicting membership and refresh the UI.
- One active membership per user per hub. Joining with an empty cart is fine. Reject incompatible restaurants on both join and cart changes. Leaving preserves the private cart. No automatic replacement or checkout.
- Full pools stay open until deadline and allow departures. Last departure cancels. At deadline lock pools of two or more, expire smaller pools. No edits to locked membership. Enforce server time on reads and writes. Hide projections unless joining is possible. No price for zero participants.
- Account mode uses authenticated APIs. Demo mode uses a clearly labeled browser simulation with the same shapes and local persistence, never server account writes. Keep solo cart quotes separate from pool estimates.

### Claude A — Student flows

Own UI routes outside api, components, styles, browser adapters under src/lib/client and tests/e2e. No dependency edits. Build /pools, /pools/create, /pools/[id] and /pulse with working navigation from Home, restaurant and cart. Implement the demo adapter and use B's endpoints in account mode. Provide a discovery path when no pools exist.

Rank compatible pools using hub, restaurant, dietary and full budget estimates, time remaining and fee. Explain why each match fits. Show personal cart, aggregate count, capacity, fee now and projected fee separately. Show a server-aligned timer, reconnect and conflict recovery, disabled reasons and explicit join and leave actions. Preserve focus and reduced motion. No public student details. Refresh on visibility and reconnect. Poll visible active rooms every five seconds with cleanup and backoff as the baseline. Use B's optional invalidation hook if available.

Test desktop and mobile creation, join, leave, fee changes, incompatible cart, duplicate taps, lost connection, stale/full/expired states, reload and privacy. Keep earlier tests passing. Distinguish demo, mocked and real account evidence.

### Claude B — Pool coordination

Own src/app/api, src/lib/pools, server marketplace and Supabase modules, supabase/, unit and database tests, package manifest and lockfile. Publish types first. Add forward migrations, scoped policies, transactional membership functions, aggregate Pulse, API handlers and repeatable two-account tests. Preserve existing carts and migration history. Derive identity from the session. Serialize capacity races and prevent cart/restaurant conflicts even on concurrent changes. Only return aggregate data and the viewer's own membership. Suppress small identifying Pulse events.

Provide privacy-safe Realtime invalidation when supported, with fresh authorized reads. The reduced local stack lacks Realtime. Keep polling functional and document any unverified subscription behavior. Avoid large image downloads or destructive resets. Test last-slot races, retries, stale versions, expiry, RLS and cart isolation. Use local Supabase only.

### Codex review

Check two browser sessions against local Supabase, fee transitions, private carts, refresh and reconnect, race handling and terminal states. Keep checkout, AutoSplit and payment out of this round. Both workers return changed files, commands, outcomes and gaps without committing, pushing or editing shared plans.
