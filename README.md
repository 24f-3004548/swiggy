# Swiggy Quad

![Swiggy Quad — Eat together. Spend less. Four campus routes meet at a takeaway bag tagged Gate 2.](docs/assets/quad-hero.svg)

<p align="center">
  <a href="#quick-start"><strong>Quick start</strong></a> ·
  <a href="#the-gate-2-demo">Try the demo</a> ·
  <a href="#build-checklist">Build checklist</a> ·
  <a href="#architecture">Architecture</a> ·
  <a href="#local-accounts">Local accounts</a> ·
  <a href="#testing">Testing</a>
</p>

**Order your own meal. Share the delivery.** Students ordering from the same restaurant can meet at a campus pickup hub without coordinating in a group chat. Each student keeps a private cart, confirms their own share and collects a tagged bag with a personal code.

> Independent prototype for **Swiggy Campus — Food for Thought**. Payments, delivery and pickup handoff are simulated. The fee schedule illustrates the competition demo.

## Quick start

For the browser demo, install Node.js and pnpm, then run the following from the repository root. Leave both public Supabase settings unset. No Docker or provider keys are needed.

```sh
pnpm install
pnpm dev
```

Open [localhost:3000](http://localhost:3000) and select **Try demo** to jump into the Gate 2 menu. Use **Account → Exit demo** to return to account access. The shortcut works even when Supabase is configured. For two independent students, use [local accounts](#local-accounts).

The [demo walkthrough](docs/demo-walkthrough.md) covers the full ordering journey. The catalog has 30 dishes from 8 simulated restaurants with [credited food photographs](docs/asset-credits.md). Optional Swiggy MCP listings are read-only and appear in Food Guide when configured. The catalog works independently.

## The Gate 2 demo

![Two students bring separate carts to a Smart Pool. AutoSplit calculates their shares and each student receives a separate bag and code.](docs/assets/pool-journey.svg)

1. **Find a meal.** Open Explore, choose Midnight Biryani and add the Spicy Paneer Rice Bowl. The bowl costs ₹129, plus ₹5 packaging and ₹6 tax.
2. **Join a pool.** Open Pools and choose a compatible Gate 2 pool. Watch the delivery estimate change as students join or leave.
3. **Check your share.** When the pool locks with at least two students, review AutoSplit. Everyone confirms before simulated payment opens. If the quote changes, everyone reviews it again.
4. **Collect your bag.** Follow the order to the hub, open your private pickup code and try the simulated handoff. Alternate pickup is available.

| Students in pool | Delivery per student | Bowl total | Saving vs solo |
| ---: | ---: | ---: | ---: |
| 1 | ₹40 | ₹180 | — |
| 2 | ₹20 | ₹160 | ₹20 |
| 3 | ₹10 | ₹150 | ₹30 |
| 4+ | ₹0 | **₹140** | **₹40** |

These estimates use the [demo fee schedule](src/lib/pricing/delivery-fee.ts) before restaurant offers. The fourth student brings the bowl within a ₹140 budget. Pool capacity is a separate limit.

## Build checklist

**5 of 8 rounds implemented** · Rounds 6–8 are in browser testing. Local database verification is pending.

- [x] **01 · Foundation** — Campus onboarding, hub selection, saved preferences and pricing in integer paise.
- [x] **02 · Marketplace** — Search, dietary and budget filters, menus, Supabase sign-in and private carts.
- [x] **03 · Smart Pools** — Create, join and leave pools, see fee changes, find matches and browse aggregate Campus Pulse activity.
- [x] **04 · AutoSplit and pickup** — Shared dishes, equal or itemized splits, versioned quotes, simulated payments, tracking and pickup codes.
- [x] **05 · Food Guide and analytics** — English and Hinglish search, meal cards, pool suggestions and a campus dashboard.
- [ ] **06 · Zero-Wait** — Schedule meals around class breaks, manage recurring windows and handle delays.
- [ ] **07 · DineTogether** — Discover opt-in meals at public venues, Open Seat and Food Circles with reporting and blocking.
- [ ] **08 · Operations and pilot** — Staff pickup verification, role-specific tools, accessibility checks and pilot measurement.

**Still to verify** · Supabase Realtime subscriptions and expired-session refresh. Pool rooms already refresh by polling. The current pickup screen simulates the staff handoff.

## Architecture

![Next.js route handlers validate requests. Account data flows through Supabase to checkout and pickup. The demo catalog supports local pricing.](docs/assets/system-map.svg)

| Layer | Responsibility |
| --- | --- |
| [Next.js App Router](src/app/) | React and TypeScript screens, responsive Tailwind layouts and route handlers |
| [Browser adapters](src/lib/client/) | Local demo state, session-aware requests and recovery after stale updates |
| [Pools](src/lib/pools/) | Membership, capacity, deadlines and delivery estimates |
| [Checkout](src/lib/checkout/) | Split calculations, quote validation and order transitions |
| [Supabase](supabase/) | Auth, Postgres transactions, Row Level Security and seeded test accounts |

The browser demo uses a seeded catalog and local simulation. In account mode, the server derives identity from the session and calculates prices from trusted records. Other students see aggregate participation. Cart contents and pickup codes stay private.

## Local accounts

Use Docker and the Supabase CLI to run the multi-student flow. From the repository root, run these commands after installing dependencies.

```sh
supabase start
cp -n .env.example .env.local
pnpm dev
```

The copy command preserves an existing `.env.local`. Check the following entries against `supabase status` and restart the development server after edits.

```dotenv
NEXT_PUBLIC_SUPABASE_URL=http://127.0.0.1:54321
NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=sb_publishable_ACJWlzQHlZjBrEguHvfOxg_3BJgxAaH
DEMO_MODE=false
```

Use your local project URL and publishable key if they differ. Keep `.env.local` and secret keys out of Git. To return to the browser demo, clear both public Supabase values and restart the server.

**Try two students** · Open [Sign in](http://localhost:3000/login) in a regular window and a private window. Use `student.a@quad.test` and `student.b@quad.test` with the local test password `quad-local-test`. Choose Gate 2 and different dishes from Midnight Biryani. Create a pool in one window and join from the other. Both students should see ₹20 delivery and only their own cart.

See [local database setup](supabase/README.md) for migrations, additional accounts and API checks.

Session state is refreshed when a tab regains focus and when another tab signs in or out. Carts, orders, Food Guide search history and unsent drafts are scoped to the signed-in account. A Food Guide draft is saved only in the current tab; after a session expires, sign in again in that tab to recover the same account's draft. Closing the tab clears unsent drafts.

## Testing

Run the browser suite with both public Supabase values unset. Install Chromium once before the first run.

```sh
pnpm lint
pnpm typecheck
pnpm test:run
pnpm exec playwright install chromium
pnpm test:e2e
```

Playwright builds the production app and exercises desktop and mobile layouts. The standard suite uses the browser demo and mocked account responses. Run `supabase test db --local` separately against the seeded local database to check permissions and transactions.

## Project notes

[Product context](context.md) · [Design guide](design.md) · [Implementation roadmap](implementation-plan.md) · [Work plan](work-plan.md) · [Contributor instructions](AGENTS.md)

## GitHub checks

[Quad CI](.github/workflows/ci.yml) runs on pull requests targeting `main` and pushes to `main`. The app job runs lint, type checks, unit tests and Playwright against a production build in demo mode. A separate job starts a disposable Supabase stack, applies migrations and seeds, and runs the database tests.

Neither job needs hosted credentials. Keep the local test accounts and seed data out of production. Vercel deployment is configured separately by the repository owner.
