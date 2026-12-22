# Competition demo walkthrough

A 10-minute walkthrough of Swiggy Quad. It runs in the **browser demo** with no
Docker, Supabase or AI provider keys. Everything simulated carries a visible
**Demo** or **Simulated** label. Nothing is ordered, charged or dispatched.

## Before you start

```sh
pnpm install
pnpm build && pnpm start   # leave NEXT_PUBLIC_SUPABASE_* unset for the browser demo
```

Open `http://localhost:3000/login` in a fresh browser profile and use a phone-sized window (390 px) for the student flow. **Try demo** opens TISS Mumbai at **Main Campus · Main Gate** with a populated marketplace. The 11 TISS pickup points are proposed locations; access details and exact positions are not yet verified. The earlier Quad Demo Campus and Gate 2 remain available under onboarding for regression checks.

Food Guide uses Sarvam when `SARVAM_API_KEY` is set on the server. Without it, or
when Sarvam fails, Food Guide uses its built-in rules and says so in a
banner. The walkthrough is designed for that fallback path.

## Student flow

| # | Step | Where | What to show |
| --- | --- | --- | --- |
| 1 | Campus onboarding | `/login` → **Try demo**, then `/onboarding` | TISS Mumbai → **Main Campus** or **New Campus** → a pickup point. Labels always carry the campus (“New Campus · Main Gate”). Show `/campus`, the schematic map (not to scale) with a list alternative. |
| 2 | Hinglish Food Guide query | `/food-guide` | Type `Hostel 3 ke paas kuch spicy bata` or `150 ke andar spicy aur filling`. Show the filter chips and provenance. Try `Hostel 5 ke liye dinner` from Main Campus: Food Guide explains the campus difference and asks before switching. If the provider is off, show the fallback banner. |
| 3 | Affordable recommendation | Food Guide result card | Read the solo estimate: price, packaging, tax and delivery. Prices come from the catalog, never from model text. |
| 4 | Compatible pool discovery | Result card pool line, or `/pools` | The demo seeds pools at Main Gate, Quadrangle, Hostel 3, New Campus Main Gate, Amphitheatre and Hostel 5, labelled **Demo**. If none has room, start one from `/pools`. Show the pooled estimate and the countdown. |
| 5 | Join a pool | **Join pool** → confirmation dialog | Joining only happens after explicit confirmation; the dialog opens on **Not now**. |
| 6 | Delivery fee reduction | Pool room | Show the participant count and fee ladder: delivery each falls as students join. Tango celebrates only after the server confirms the lower fee. |
| 7 | Personal cart | **Add** on the card, then the header cart | The cart is private. A different restaurant asks before replacing. |
| 8 | AutoSplit | `/checkout?pool=…` after the pool locks | Show equal versus itemized split, the rounding note, and each student's share. |
| 9 | Simulated payment | **Confirm**, then **Pay** | The payment is labelled simulated. Tapping twice still makes one order. |
| 10 | Consolidated delivery | `/orders/[id]` | Preparation, consolidated dispatch, arrival and collection are shown as separate steps. |
| 11 | Private pickup | Order page → **Show code** | Each student sees only their own code. The hub handoff is the labelled demo flow; the staff side is `/staff`. |
| 12 | Zero-Wait lunch scheduling | `/zero-wait` | Choose the lunch break. Slots are labelled **Simulated capacity**. Then **Reserve this window**, confirm, and open the reservation. Arrival is always an estimate. |
| 13 | Routine creation | `/routines` | Use the **Lunch Break** preset, choose weekdays and create it. Reminders are a separate opt-in. A routine never orders or pays by itself. |
| 14 | DineTogether discovery | `/dine-together` | Public venues, host type, time and seats left. Open Seat is opt-in in `/settings/social`. Report and block are on every meal. |
| 15 | Campus analytics | `/admin` | **Competition demo** tab with synthetic data, labelled as such; **Observed** is admin-only. Open **Operations** for hubs, fee rules and flags, with change history. |

## Swiggy connection (optional)

`/discover` shows read-only **Live Swiggy listings** after **Connect Swiggy**, which needs a Quad account and opens Swiggy's own phone and OTP sign-in. Quad never sees the OTP and can't order on Swiggy. Production access is invite-based, so live listings may be unavailable; the page says so instead of showing anything invented. Skip this step when the deployment isn't approved.

## Operations side (optional, 2 minutes)

The demo role switcher on these pages is labelled **Simulated**. Real access comes from the account's role.

- `/staff`: verify a bag by code. Show a wrong-code attempt, attempts left and collection. Codes are never listed.
- `/vendor`: the preparation queue, availability toggles, and aggregate pooled and scheduled demand. No student names, codes or payments appear.
- `/ambassador`: the onboarding checklist, hub feedback and escalation, with aggregate metrics only.
- `/moderation`: needs an admin session. Confidential report review with an audit history.

## What is simulated

- **Demo data:** restaurants, menus, prices, pools, payments, dispatch and pickup handoff in the browser demo.
- **Simulated store:** Zero-Wait capacity and delays, routines, DineTogether events, Food Circles, social settings, moderation reports, and all admin, staff, vendor and ambassador data. These come from a labelled browser simulation until Worker B's APIs ship.
- **Synthetic analytics:** the competition dataset on `/admin`.

## Known limits for the demo

- The account mode with two real students needs local Supabase (Docker). See the README section on local accounts.
- The new Round 6–8 surfaces run on the browser simulation only. Server-side capacity checks, roles and moderation permissions are not implemented yet.
- Food photography credits are listed in [asset-credits.md](asset-credits.md).
