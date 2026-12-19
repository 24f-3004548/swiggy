# Swiggy Quad — Product and engineering context

**Eat together. Spend less.** Swiggy Quad is an independent entry for Swiggy Campus — Food for Thought. The target repository name is `swiggy-quad`. This checkout already exists. Keep the application at its root.

Students in India share lecture breaks, pickup points, budgets and restaurant choices. A student should be able to benefit from that shared demand even if they know nobody on campus. They keep their own cart, see what they would pay and choose whether to join. Browsing and solo ordering stay available.

This document describes intended behavior. See [the implementation plan](implementation-plan.md) for the full sequence, [design](design.md) for interaction details and [the work plan](work-plan.md) for current assignments.

## Three ways to coordinate

| Student need | Product response | What makes it trustworthy |
| --- | --- | --- |
| “Who else is ordering now?” | Smart Pools, Pool Match, Campus Pulse and AutoSplit | Actual participation, private carts, explicit confirmation |
| “Can I eat between classes?” | Zero-Wait and Routine Pools | Capacity-aware windows, delay updates and alternatives |
| “Who wants to try this café?” | DineTogether, Open Seat and Food Circles | Voluntary participation, public venues and moderation |

Food Guide helps students find meals and compatible pools across these journeys. A shared delivery never enrolls someone in a meetup.

## Competition walkthrough

### Late night at Gate 2

1. At 11:30 pm a student selects their campus and Gate 2. Home shows restaurants, active pools and budget options for that hub.
2. In **Food Guide** they type `150 ke andar kuch spicy aur filling bata`. A demo paneer rice bowl costs ₹129 with ₹5 packaging and ₹6 tax. Three members currently pay an estimated ₹10 delivery each. Joining as the fourth would bring the estimate to ₹140 including ₹0 delivery.
3. The student reviews the offer, explicitly joins and adds the bowl to their own cart. The room reflects the accepted membership. If someone leaves before lock, the estimate returns to ₹150 and the change is explained.
4. At lock the server rechecks membership, menu availability and charges. Each student reviews their own split, confirms that version and completes simulated payment. Repeated taps produce one order.
5. A simulated consolidated drop arrives at Gate 2. Each student sees their own bag tag and pickup code. Staff can verify collection without showing a public list of codes. The dashboard counts the completed pool once.

The numbers above are labeled demo inputs. A budget filter uses the complete estimate. If a charge is unknown, say so and avoid claiming the meal fits.

### Lunch between lectures

A student selects a 12:30–12:45 pm break, restaurant and accessible hub. Zero-Wait groups demand by restaurant, hub and window. Simulate preparation capacity and rider availability separately. Recheck both when reserving. A full window offers alternatives. A delay shows the revised estimate and available choices. Cancellation releases capacity. Never move a student to another hub or window silently.

Routine Pools can suggest recurring windows such as morning chai, lunch or post-gym meals. Recurrence and reminders require separate opt-ins. A routine alone cannot authorize an order or payment.

### A first week on campus

A new student discovers a college-hosted DineTogether lunch at a public café. They can inspect the host, venue, time and available seats before joining. Open Seat lets them explicitly signal willingness to share a meal. Food Circles such as Night Owls or Budget Eats can narrow discovery. Joining, leaving, hiding, blocking and reporting must work before social discovery launches. Start with college partners. Student-hosted events come later with moderation review.

## Coordination and money

- One pool has one campus, restaurant, hub and closing time. Capacity and fee thresholds are independent. Show the current estimate and the projected effect of joining separately.
- Count distinct active members from accepted server state. Revalidate capacity and expiry atomically. Handle simultaneous joins, retries, stale clients, departures and reconnects. A countdown reaching zero triggers refresh.
- Pool Match filters by campus, hub, restaurant, availability and timing. Rank compatible results by total, stated preferences and expected arrival. Explain the match. Do not infer sensitive traits or require a contact list.
- Campus Pulse shows aggregate campus events with real timestamps. Omit identifying details, room numbers, precise locations and activity that could identify an individual. Clearly mark simulated activity.
- Use integer paise throughout. The configurable demo delivery schedule is per participant.

| Active participants | Fee in paise | Display |
| ---: | ---: | ---: |
| 1 | 4000 | ₹40 |
| 2 | 2000 | ₹20 |
| 3 | 1000 | ₹10 |
| 4 or more | 0 | ₹0 |

Zero members means no quote. A free-delivery promotion requires funding. Four hypothetical solo trips at ₹40 versus a ₹60 consolidated trip imply ₹100 in potential cost reduction. This illustration is separate from actual fees charged and makes no claim about Swiggy economics.

### Lifecycle and settlement

```text
OPEN → LOCKED → AWAITING_CONFIRMATION → AWAITING_PAYMENT → CONFIRMED
     → PREPARING → OUT_FOR_DELIVERY → AT_HUB → COMPLETED
```

The second line continues from CONFIRMED. Unfilled open pools can expire. Explicit cancellation follows the applicable stage rules. Completed, cancelled and expired pools are terminal.

1. On lock, freeze a versioned quote. Show owned items, shared quantities, packaging, applicable taxes, discounts, delivery and final amount. Individual carts remain private.
2. AutoSplit supports itemized and agreed equal splits. Allocate shared items by agreed shares, eligible discounts proportionally and shared fees once. Reconcile leftover paise by largest remainder with stable participant ID as tie-breaker. No negative balances. The sum of shares must equal the order total.
3. A withdrawal or unavailable item after lock requires explicit resolution. Invalidate affected quotes and confirmations before re-quoting, or cancel. Never increase a confirmed charge silently.
4. Require each participant's explicit confirmation and simulated settlement. Preserve successful states on retry. Create the order transactionally once all required states succeed. Issue private pickup codes only for confirmed orders.
5. Distinguish delivery to the hub from collection by each student. Offer accessible pickup assistance and explain any hub change before confirmation.

## Architecture

Build a mobile-first responsive web app with a path to PWA support. Use pnpm, Next.js App Router, TypeScript, React and Tailwind. Prefer server-rendered reads and small interactive components. Use Route Handlers or Server Actions for authenticated mutations. Use Zod at input and provider boundaries. Add shadcn/ui, Radix, TanStack Query, Zustand or React Hook Form when a concrete interaction needs them.

Supabase Postgres holds durable state. Plan for Auth, SSR sessions via `@supabase/supabase-js` and `@supabase/ssr`, Row Level Security and Realtime updates. Reconcile subscriptions with fresh snapshots after reconnect. Keep pricing and AutoSplit as pure modules. The server owns all binding quotes and transitions.

| Area | Routes |
| --- | --- |
| Campus and account | `/login`, `/onboarding`, `/hubs`, `/profile`, `/settings` |
| Marketplace | `/`, `/explore`, `/restaurant/[id]`, `/food-guide` |
| Coordination | `/pools`, `/pools/create`, `/pools/[id]`, `/pulse` |
| Settlement and pickup | `/checkout`, `/orders`, `/orders/[id]` |
| Scheduled ordering | `/zero-wait`, `/routines` |
| Social discovery | `/dine-together`, `/dine-together/[id]`, `/circles`, `/circles/[id]` |
| Operations | `/admin` |

These are planned routes. Expose navigation as destinations become usable.

### Data and permissions

Use robust internal IDs, separate provider IDs, timestamped events and transactional writes. Suggested entities by ownership follow.

| Area | Entities | Access boundary |
| --- | --- | --- |
| Campus | campuses, campus_hubs, restaurants, menu_items | Campus-scoped reads, authorized maintenance |
| Student | profiles, user_preferences, carts, cart_items, notifications | Owner only |
| Pool | pools, pool_members, activity_events | Public campus summaries, membership-scoped detail |
| Fulfilment | orders, order_items, payment_splits, pickup_codes | Own share and code, restricted operational views |
| Scheduling | service_windows, reservations, routines | Aggregate capacity, private reservations |
| Social | meetups, attendees, food_circles, circle_members, blocks, reports | Opt-in visibility, confidential reports |
| Operations | feature_flags, fee_rules, integration_logs | Role and campus scoped |

Students cannot read peers' private rows. Ambassadors support onboarding, hubs, aggregate metrics and escalation. Administrators manage campuses, rules, flags and reports. Later vendors see only their restaurant's fulfilment work. Test these boundaries with separate accounts before accepting real user data. Clear account caches on logout.

### Food Guide and provider boundaries

Use the exact name **Food Guide**, route `/food-guide`, and directories `src/app/food-guide/` and `src/components/food-guide/`.

1. Accept English, Hindi or Hinglish text. Consider Sarvam (`sarvamai`) for supported normalization, translation and intent extraction. Voice is optional later.
2. Validate structured intent including budget in paise, cuisine, dietary preferences, spice, protein, hub and interest in active pools. Ask for missing constraints when needed.
3. In `src/lib/mcp/`, connect only to the authorized Swiggy MCP endpoint. Discover tools, check schemas and allowlist supported operations. Verify the proposed `@modelcontextprotocol/client` package and transport against the supplied server before installation. Never assume search, menu, offer, cart or order tools exist.
4. Validate results, combine them with campus pools and compute totals in code. Rank available meals and return short explanations plus actionable cards. The model cannot authorize mutations or set prices.
5. Time out failed requests, cancel obsolete searches and offer retry or clearly labeled demo results. Keep live and demo transactions separate. Never fabricate inventory or submit real orders.

### Configuration and demo mode

During scaffolding, ignore `.env.local` and commit a safe `.env.example` with empty credentials. Only public configuration belongs in browser bundles.

```dotenv
NEXT_PUBLIC_SUPABASE_URL=
NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=
SUPABASE_SERVICE_ROLE_KEY=
SARVAM_API_KEY=
SWIGGY_MCP_URL=
SWIGGY_MCP_TOKEN=
NEXT_PUBLIC_APP_URL=http://localhost:3000
DEMO_MODE=true
NEXT_PUBLIC_POSTHOG_KEY=
NEXT_PUBLIC_POSTHOG_HOST=
```

Keep privileged credentials server-only. Validate mutations, limit abuse-prone requests and redact logs. Rotate exposed credentials. In demo mode use a repeatable campus, two hostels, accessible hubs, restaurants, menus and simulated participation. Label estimates, simulated payments, offers and deliveries where they appear. External outages must leave a usable demo. Real payments and dispatch are outside the prototype.

## Evidence and pilot

Start with one campus. Measure completed pooled orders per active campus user, pool size, completion, fill time, estimated fee savings, repeat use, Food Guide actions, time to confirmation, settlement and consolidated drops. Track delays, cancellations, checkout failures, inaccurate suggestions, privacy complaints, unwanted interactions and operational burden. Separate simulated activity from pilot results.

Compare solo and pooled orders, browsing and Food Guide, visible and hidden aggregate demand, and on-demand and scheduled windows. Measure satisfaction alongside behavior.

| Hypothesis to test | Design choice | Reading |
| --- | --- | --- |
| Weak ties can connect campus groups | Discover pools beyond friends and hostel clusters | Granovetter, *The Strength of Weak Ties* (1973), Burt, *Structural Holes* (1992) |
| Participation may depend on visible demand and reinforcement | Honest threshold progress and aggregate social proof | Granovetter, *Threshold Models of Collective Behavior* (1978), Centola, *The Spread of Behavior in an Online Social Network Experiment* (2010) |
| Budgets and choice complexity may shape discovery | Complete estimates and short, grounded result lists | Thaler, *Mental Accounting Matters* (1999), Iyengar and Lepper, *When Choice Is Demotivating* (2000) |

Treat these as hypotheses. Measure whether transparent splitting actually reduces coordination effort.
