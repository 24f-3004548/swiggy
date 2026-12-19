# Swiggy Quad — Design guide

A student opening the app between lectures should immediately see where pickup happens, what fits their budget and whether joining a pool helps. Lead with food photography, search and compact information. Use Uber Eats as a reference for marketplace density and browsing patterns. Keep Quad's identity original and use licensed or project-owned assets.

Read [product context](context.md) for behavior and [the work plan](work-plan.md) for the current slice. These patterns are directional. Prioritize working flows, usability, accessibility, performance and consistency before animation.

## Visual foundation

| Token | Starting value | Use |
| --- | --- | --- |
| Background | #FFFFFF | Page and sheet |
| Foreground | #141414 | Heading, price, action text |
| Secondary | #5F5F5F | Metadata |
| Muted | #8A8A8A | Decorative details where contrast permits |
| Surface / elevated | #F5F5F5 / #FAFAFA | Search, selected regions |
| Border / strong | #E5E5E5 / #D4D4D4 | Dividers and outlines |
| Brand | #FC8019 | Wordmark detail, progress, selected marker |
| Success / warning / error | #16803D / #B45309 / #DC2626 | Pair status with text or icon |

- Use dark text on orange where needed for contrast. Check text and control contrast in every state. Keep orange scarce. Avoid gradients, glow, glass effects, decorative blobs and purple chatbot styling.
- Choose one family from Geist, Inter or DM Sans. Start with 30–40 px page titles, 24–30 px section headings, 18–22 px card titles, 15–17 px body and 13–14 px supporting text. Scale with rem units. Use tabular numbers for prices and timers.
- Use consistent spacing and a small radius scale such as 8, 12 and 16 px. Separate collections with whitespace. Skip nested panels, heavy shadows, giant pills and oversized marketing headers.
- Use one icon family such as Lucide. Label unfamiliar actions. Keep photography authentic, use stable image ratios and responsive sizes, and reserve space before loading. Provide meaningful alt text or empty alt for decorative images. Avoid fabricated student portraits.

## Navigation and home

| Width | Structure | Interaction |
| --- | --- | --- |
| Below 768 px | Compact wordmark, hub and cart. Search beneath. | Bottom navigation, horizontal rails, filter sheets, sticky primary action |
| 768–1023 px | Flexible grid, compact navigation | Collapse the sidebar when content needs space |
| 1024 px and up | Persistent sidebar and wide header with hub, search, cart and profile | Remember collapse preference, show active route and keyboard focus |
| 1440 px and up | Add visible cards or columns | Preserve readable line lengths and predictable image crops |

Adapt at content breakpoints. Use the available desktop width. Allow the page to reflow at zoom. On mobile reserve space for safe areas, navigation and sticky actions.

**Mobile destinations** are Home, Explore, Pools, Food Guide and Profile. Keep Orders and Campus Pulse reachable from Home or Profile. Desktop can surface Orders, Pulse, Zero-Wait, DineTogether and Circles as they ship. Hide unavailable destinations.

**Home scan order**

1. Confirm campus and hub, then search by dish or restaurant.
2. Browse categories such as biryani, momos, pizza, South Indian, beverages and late-night food. Follow with compact filters for budget, vegetarian, ETA, open now, offers and compatible pools.
3. Show a relevant lunch window or verified promotion when useful. Keep the first actionable food or pool collection near the top.
4. Show compatible pools and the next meaningful fee change. Follow with meals under ₹150 and restaurants. Adapt to time of day. Omit empty optional sections.
5. Preserve filters and scroll position on return. A hub switch must refresh availability and explain any impact on an existing cart.

## Screen patterns

### Onboarding and marketplace

Ask for campus and preferred pickup hub first. Show accessible alternatives. Dietary, budget and language preferences are optional. Skip social profile questions. Return directly to relevant food.

A **restaurant card** uses one strong image, name, rating and ETA when known, delivery estimate and optional pool line. Use one concise verified offer. A **menu row** shows price, dietary details, availability and an add or quantity control. Explain unavailable items. The cart drawer keeps item quantities, charges and pickup context visible across navigation.

### Live pools

A **pool card** must answer where, how many, what it costs now, what changes next and when joining closes.

```text
Demo · Midnight Biryani                      Gate 2
3 joined                              Closes in 04:32
₹10 delivery each now
Join as the fourth student for estimated ₹0 delivery
[View pool]
```

Use a denominator only for real capacity. A savings threshold is separate. Derive countdowns from actual closing times. At expiry disable joining and refresh. If no more savings are available, show the current fee without nudging.

The **pool room** groups restaurant, hub, status and timer above the participant count and delivery progress. Give “Your cart” a distinct heading. Keep other students' private items and identities out of the shared summary. Show a clear join, leave or confirmation action appropriate to the state.

After an accepted join, update the anonymous participant stack, count, progress, fee and savings in sequence. Keep it short. A subtle highlight and one accessible status announcement suffice. With reduced motion, show the settled values immediately. If a departure changes the estimate, explain why. During reconnect show last-known values and a freshness message.

### Food Guide

Use **Food Guide** everywhere, including the navigation label. Build `/food-guide` as search with conversational refinement. Start with useful prompts, recent searches and chips such as Under ₹150, Spicy, Veg and Pool available. Avoid an empty chat canvas, bot mascot, sparkles and long answers.

```text
Food Guide                                      Demo
[150 ke andar spicy aur filling                 ] [Search]
[Under ₹150] [Spicy] [Veg] [Pool available]

One option fits your budget at Gate 2.
Spicy Paneer Rice Bowl                         ₹129
Packaging ₹5 · Tax ₹6
Estimated total if you join as fourth          ₹140
[View meal] [Review pool]
```

Show source and freshness when relevant. A suggestion never joins a pool automatically. Offer voice only when usable. Keep the composer and send action above the mobile keyboard using viewport-aware layout. Preserve drafts on retry, avoid scroll jumps and let focus leave normally.

### AutoSplit, orders and pickup

- Present individual items, agreed shared portions, discounts, packaging, taxes, delivery and total in aligned rows. Explain equal versus itemized allocation and rounding. Show the student's own amount prominently.
- Distinguish estimate, locked quote, confirmation, simulated payment and confirmed order. Make any changed amount easy to compare before re-confirmation. Prevent repeat submissions.
- In tracking, show preparation, consolidated dispatch, arrival and collection separately. Give the hub name, accessible pickup option and private bag code a clear hierarchy. Avoid a decorative map or misleading rider position.
- For consequential cancellation or withdrawal after lock, explain the effect and obtain confirmation. Keep trivial edits reversible.

### Zero-Wait and routines

Show the student's desired break beside available estimated arrival windows. Give each slot a readable state and action. A full slot offers nearby times, a delay gives a revised estimate, and a cancellation explains next steps. Keep the hub visible. Let students edit or skip a recurring window and control reminders separately. Avoid guaranteed arrival copy.

### Campus Pulse, DineTogether and Circles

Pulse is a small aggregate feed with hub, event and age. Link to the relevant pool. Avoid individual tracking, follower counts and public chat.

DineTogether cards show the public venue, host type, time, capacity and join or leave action. Open Seat visibility is opt-in. Make hide, block and report easy to find. Circles show relevant meals, routines and optional membership. Keep ordering usable with all social features disabled.

### Operations

Use searchable, sortable and paginated tables for operational work where needed. Label simulated metrics, expose only role-appropriate controls and confirm destructive bulk actions. Keep dense administration controls off student screens.

## State and interaction rules

| Situation | Expected response |
| --- | --- |
| First load | Skeleton matching the card, menu row or summary footprint |
| Refresh or partial failure | Keep usable data, mark stale sections and offer scoped retry |
| No campus | “Choose a campus and pickup hub to see nearby food.” → Set up campus |
| No pools | “No active pools at this hub.” → Start a pool |
| Empty search | “No meals match these filters.” → Clear filters |
| No orders | “Your orders will appear here after checkout.” → Explore food |
| Provider failure | “Food Guide couldn't reach live restaurant data.” → Retry or Browse demo results |
| Offline | Retain drafts and last-known content. Explain which actions need a connection |
| Permission or session failure | Explain the access issue and offer a safe way back or sign-in |
| Save failure | Keep edits and show “Couldn't save. Try again.” beside the field |

- Use short, specific copy. “Choose a pickup hub before creating this pool” explains how to recover. Never show raw SQL, stack traces, provider errors or secrets.
- Make primary, secondary, text and destructive controls visually distinct. Aim for at least 44 px important mobile targets. Provide immediate press feedback and explain disabled actions.
- Keep labels visible, use suitable mobile input types, validate inline and preserve edits. Autosave low-risk preferences with a discreet saving, saved or retry state.
- Optimistically update reversible quantities, favorites and preferences with rollback. Wait for authoritative state on lock, final price, payment, refunds and placement.
- Persist campus, hub, cart, dietary choices and budget appropriately. Scope recent searches, drafts and saved restaurants to the account. Clear local account data on switch.
- Debounce remote search, cancel obsolete requests and deduplicate reads. Throttle expensive resize or scroll work. Cache hubs and menus with freshness limits. Recheck prices, offers, capacity and availability before commitments.
- Optional shortcuts include slash for search, Escape for overlays and Cmd/Ctrl + K for navigation. Preserve browser shortcuts and typing in fields. Keep visible controls available.

## Motion, accessibility and performance

Use CSS for press and hover states, Motion for component transitions and GSAP only for complex timelines. Prefer transform and opacity. Lazy-load heavy effects. Keep native scrolling in ordering flows. Lenis or Three.js would require a distinct storytelling use case. No animation should delay checkout.

Use semantic landmarks, logical headings, visible focus, accessible names and text status alongside color. Dialogs contain focus while open, close predictably and return focus to the initiating control. Announce meaningful updates once. Avoid screen-reader announcements every second.

Design for ordinary phones on inconsistent networks. Render on the server where helpful, keep interactive bundles small and lazy-load below-fold images. Aim for LCP ≤ 2.5 s, INP ≤ 200 ms and CLS ≤ 0.1. Report measurements separately from targets.

## Review before handoff

- [ ] Check narrow phone, tablet, desktop, text scaling and zoom. Verify no clipped prices, page overflow or obscured sticky actions.
- [ ] Complete the flow by keyboard. Check focus return, accessible labels, contrast and reduced motion.
- [ ] Check Food Guide with a mobile keyboard open, including draft recovery.
- [ ] Test refresh, back navigation, account switch, slow network, empty data and retry.
- [ ] Verify a repeated tap cannot duplicate a consequential action.
- [ ] Confirm simulation labels, fee changes, pickup details and confirmation states are clear.
- [ ] Remove dead controls, fabricated urgency, repetitive decoration and unnecessary libraries.
