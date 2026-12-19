# Swiggy Quad Implementation Plan

This plan covers Swiggy Quad through the campus pilot, including **Zero-Wait** and **DineTogether**. Each area has a readiness check. Follow the [work plan](work-plan.md) for execution order and worker assignments. The competition demo brings Food Guide and basic aggregate reporting forward after pooled checkout.

## 1. Foundation and campus setup

- Set up the Next.js app, responsive layout, authentication, and environment configuration.
- Create campus onboarding: choose a campus, set preferences, and select an available pickup hub.
- Seed one demo campus, restaurants, menus, hubs, and sample activity. Clearly label simulated data.
- Establish server-side authorization and database access policies before adding user-generated data.
- Add loading, empty, error, and logged-out states to the main app shell.

**Ready when:** a student can sign in, select a campus and hub, and see campus-specific demo content.

## 2. Marketplace and individual orders

- Build the home and explore experiences: restaurant discovery, search, categories, budget and dietary filters.
- Add restaurant pages, menus, item availability, and an individual cart.
- Persist carts and preferences across normal navigation.
- Show a clear, itemized estimated total; store money in integer paise.
- Add order history and profile/settings basics.

**Ready when:** a student can find a restaurant, build a cart, and review an accurate estimate.

## 3. Smart Pools, Pool Match, and Campus Pulse

- Implement pool creation and joining, limited initially to one restaurant and one hub per pool.
- Keep each participant’s cart separate while showing aggregate pool progress.
- Add pool states and transitions: open, locked, confirming, preparing, in delivery, at hub, completed, cancelled, and expired.
- Calculate delivery-fee estimates with deterministic rules; show thresholds only when based on real pool participation.
- Add compatible-pool recommendations using campus, restaurant, hub, budget, preferences, and desired time—without requiring existing friendships.
- Add Campus Pulse with aggregate activity, such as nearby pool counts and closing windows; never expose precise student locations.
- Support leaving a pool, expiry, full pools, stale updates, and duplicate actions.

**Ready when:** multiple test accounts can join the same pool, see correct updates, and retain independent carts.

## 4. Checkout, AutoSplit, and order tracking

- Implement itemized and equal splits, shared dishes, proportional discounts, taxes, and fees.
- Make the calculation deterministic, transparent, and revalidated on the server.
- Add participant confirmation and settlement states; simulate payment for the initial release.
- Create an order only after all required confirmations and prevent duplicate submissions.
- Simulate consolidated delivery to a campus hub, with individually tagged bags, pickup codes, and order status updates.
- Provide accessible alternatives if a student cannot use the default pickup point.

**Ready when:** a pool can be checked out end-to-end in a simulated flow, with correct totals and pickup codes.

## 5. Routine Pools and Zero-Wait

Build on pool scheduling and hub operations:

- Let students schedule orders for a selected lunch break or other campus time window.
- Add recurring, opt-in routines such as lunch or post-class ordering; reminders must also be opt-in.
- Aggregate planned demand by restaurant, time window, and hub.
- Represent restaurant preparation capacity and delivery-partner availability. For the prototype, simulate these inputs and label them as such.
- Show the scheduled arrival window and progress through preparation and delivery.
- Provide operational states for a slot that is full, delayed, unavailable, or cancelled, with clear student notifications.
- Avoid guaranteeing arrival times unless the service can support that guarantee.

**Ready when:** students can place scheduled orders for a shared time window and follow the order through an honest status flow.

## 6. Food Guide

- Add a conversational food-discovery experience grounded in actual menu, restaurant, and pool data.
- Use a provider adapter for supported language understanding; verify external capabilities before relying on them.
- Return browsable food cards with price, availability, dietary details, and compatible pools, rather than relying on chat text alone.
- Calculate prices, discounts, eligibility, and totals in application code—not model responses.
- Add clearly labeled demo responses when integrations are unavailable.
- Require explicit confirmation for consequential actions such as joining a pool or starting checkout.

**Ready when:** recommendations can be traced to verified or clearly simulated data, and an integration failure does not fabricate results.

## 7. DineTogether, Open Seat, and Food Circles

- Add an optional DineTogether discovery flow for students interested in a meal or cafe visit.
- Start with college-partnered meetups at public campus locations; later support student-organised meetups.
- Let users view event details, join or leave, and see group capacity without exposing private information.
- Add optional Food Circles (for example, hostel or interest-based groups) as discovery contexts, never a requirement for ordering.
- Include opt-in controls, hide/disable settings, block and report flows, and moderation review.
- Do not expose room numbers, precise location, or inferred sensitive attributes.

**Ready when:** users can join a public, opt-in dining meetup and control or report unwanted interactions.

## 8. Campus operations and administration

- Build an admin view for managing campuses, hubs, fee rules, feature flags, reports, and aggregate metrics.
- Give campus ambassadors limited tools for onboarding, hub setup, feedback, and operational escalation.
- Add a vendor role in a later increment for menu availability, consolidated orders, preparation status, and pooled-demand visibility.
- Keep administrator and vendor access separate from student permissions.

**Ready when:** each role can access only its permitted campus and operational data.

## 9. Reliability, privacy, and pilot

- Test pool lifecycle, fee thresholds, AutoSplit, scheduled orders, permissions, and duplicate submissions.
- Add integration timeouts, safe error messages, retry/recovery paths, and audit-friendly logs without secrets.
- Test mobile layouts, keyboard behavior, accessibility, and reduced motion.
- Pilot with one campus, a small set of hubs and restaurants, and a seeded demo scenario.
- Track pooled-order completion, pool size, estimated savings, scheduled-order punctuality, cancellations, checkout failures, and unwanted social interactions.
- Treat social and behavioral benefits as hypotheses to measure, not promises.

### Suggested release order

1. **Core MVP:** onboarding, marketplace, Smart Pools, independent carts, AutoSplit, simulated checkout, hubs, pickup codes.
2. **Discovery and coordination:** Pool Match, Campus Pulse, Food Guide, Routine Pools.
3. **Scheduled operations:** Zero-Wait, with simulated capacity coordination first.
4. **Social dining:** DineTogether and Food Circles, with safety controls included from launch.
5. **Operational expansion:** admin and ambassador tools, then vendor workflows and verified external integrations.

Keep real payments, live delivery coordination, and unverified provider capabilities out of the MVP until the required integrations and operational support are confirmed.
