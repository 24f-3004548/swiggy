# Swiggy Quad execution plan

**Status** — Planning complete for round 1. Both assignments are ready to start. No application or tests have been implemented yet.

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

## Round 1 shared example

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
