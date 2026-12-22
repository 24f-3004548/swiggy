# Layout and Web Vitals audit (#17)

Measured 2026-12-22 on a local production build (`pnpm start`), headless Chromium, Quick Demo state at TISS Main Campus · Main Gate, warm cache, no network throttling, in **light and dark** themes. These are lab measurements on a loaded developer laptop, not field data. No real device, screen reader or throttled-network run was performed.

Rerun: `pnpm build && pnpm start --port 3100`, then `pnpm exec playwright test -c playwright.audit.config.ts`. Screenshots (light and dark at 360, 820 and 1440 px) are written to `screens/` and are kept local, not committed.

| Check | Target | Measured |
| --- | --- | --- |
| Horizontal overflow, 23 pages × 8 widths × 2 themes | 0 px | 0 px everywhere, after fixing a 16 px overflow on Home at 360 px found in this run (rechecked at 360 and 390 in both themes) |
| LCP (lab) | ≤ 2.5 s | max 540 ms |
| CLS (lab, load only) | ≤ 0.1 | max 0.036 |
| Interaction latency (lab INP proxy, Event Timing) | ≤ 200 ms | max 56 ms over 8 scripted interactions (`interaction-latency.json`) |

Field INP needs real users; the scripted figure only shows that common interactions (category, Food Guide typing, add to cart, theme switch) are not blocked by long tasks.

## Three.js mascots

- `three` loads only on screens that render a mascot; at most one WebGL context per page.
- Reduced motion renders a single still frame; without WebGL the same-size SVG fallback shows (no layout shift).

## CLS by page and width (light / dark)

| Page | 360 | 390 | 768 | 820 | 1024 | 1280 | 1440 | 1512 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| `/` | 0 / 0 | 0 / 0 | 0 / 0 | 0 / 0 | 0 / 0 | 0 / 0 | 0 / 0 | 0 / 0 |
| `/admin` | 0 / 0 | 0 / 0 | 0 / 0 | 0 / 0 | 0 / 0 | 0 / 0 | 0 / 0 | 0 / 0 |
| `/admin/hubs` | 0 / 0 | 0 / 0 | 0.002 / 0.002 | 0.002 / 0.002 | 0 / 0 | 0.004 / 0.004 | 0.004 / 0.004 | 0.003 / 0.003 |
| `/ambassador` | 0 / 0 | 0 / 0 | 0 / 0 | 0 / 0 | 0 / 0 | 0 / 0 | 0 / 0 | 0 / 0 |
| `/campus` | 0 / 0 | 0 / 0 | 0 / 0 | 0 / 0 | 0.003 / 0.003 | 0.003 / 0.003 | 0.002 / 0.002 | 0.002 / 0.002 |
| `/cart` | 0 / 0 | 0 / 0 | 0 / 0 | 0 / 0 | 0 / 0 | 0 / 0 | 0 / 0 | 0 / 0 |
| `/circles` | 0 / 0 | 0 / 0 | 0 / 0 | 0 / 0 | 0 / 0 | 0 / 0 | 0 / 0 | 0 / 0 |
| `/credits` | 0 / 0 | 0 / 0 | 0 / 0 | 0 / 0 | 0 / 0 | 0 / 0 | 0 / 0 | 0 / 0 |
| `/dine-together` | 0 / 0 | 0 / 0 | 0 / 0 | 0 / 0 | 0 / 0 | 0 / 0 | 0 / 0 | 0 / 0 |
| `/discover` | 0 / 0 | 0 / 0 | 0.022 / 0.022 | 0.022 / 0.022 | 0.014 / 0.014 | 0.012 / 0.012 | 0.011 / 0.011 | 0.01 / 0.01 |
| `/explore` | 0 / 0 | 0 / 0 | 0 / 0 | 0 / 0 | 0 / 0 | 0 / 0 | 0 / 0 | 0 / 0 |
| `/food-guide` | 0 / 0 | 0 / 0 | 0 / 0.036 | 0.036 / 0.036 | 0.019 / 0.019 | 0 / 0 | 0 / 0 | 0 / 0 |
| `/login` | 0 / 0 | 0 / 0 | 0 / 0 | 0 / 0 | 0 / 0 | 0 / 0 | 0 / 0 | 0 / 0 |
| `/onboarding` | 0 / 0 | 0 / 0 | 0 / 0 | 0 / 0 | 0.01 / 0.01 | 0.006 / 0.006 | 0.005 / 0.005 | 0.005 / 0.005 |
| `/orders` | 0 / 0 | 0 / 0 | 0 / 0 | 0 / 0 | 0 / 0 | 0 / 0 | 0 / 0 | 0 / 0 |
| `/pools` | 0 / 0 | 0 / 0 | 0 / 0 | 0 / 0 | 0 / 0 | 0 / 0 | 0 / 0 | 0 / 0 |
| `/restaurant/midnight-biryani` | 0 / 0 | 0 / 0 | 0 / 0 | 0 / 0 | 0 / 0 | 0 / 0 | 0 / 0 | 0 / 0 |
| `/routines` | 0 / 0 | 0 / 0 | 0 / 0 | 0 / 0 | 0 / 0 | 0 / 0 | 0 / 0 | 0 / 0 |
| `/settings` | 0 / 0 | 0 / 0 | 0.015 / 0.015 | 0.014 / 0.014 | 0.01 / 0.01 | 0.006 / 0.006 | 0.005 / 0.005 | 0.004 / 0.004 |
| `/settings/social` | 0 / 0 | 0 / 0 | 0 / 0 | 0 / 0 | 0 / 0 | 0 / 0 | 0 / 0 | 0 / 0 |
| `/staff` | 0 / 0 | 0 / 0 | 0 / 0 | 0 / 0 | 0 / 0 | 0 / 0 | 0 / 0 | 0 / 0 |
| `/vendor` | 0 / 0 | 0 / 0 | 0 / 0 | 0 / 0 | 0 / 0 | 0 / 0 | 0 / 0 | 0 / 0 |
| `/zero-wait` | 0 / 0 | 0 / 0 | 0 / 0 | 0 / 0 | 0 / 0 | 0 / 0 | 0 / 0 | 0 / 0 |
