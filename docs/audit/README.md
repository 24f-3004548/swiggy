# Layout and Web Vitals audit (#17)

Measured 2026-12-22 on a local production build (`pnpm start`), headless Chromium, browser demo mode, warm cache, no network throttling. These are **lab measurements on a developer laptop**, not field data. No real device, screen reader or slow-network test was performed.

Rerun: `pnpm build && pnpm start --port 3100`, then `pnpm exec playwright test -c playwright.audit.config.ts`. Raw values are in `measurements-<width>.json`; screenshots at 360, 820 and 1440 px are generated locally in `screens/`.

| Check | Target | Measured |
| --- | --- | --- |
| Horizontal overflow, 17 pages × 8 widths | 0 px | 0 px on every page after fixes (cart and vendor overflowed by 34 to 42 px at 360 px before) |
| LCP (lab) | ≤ 2.5 s | max 608 ms |
| CLS (lab, load only) | ≤ 0.1 | max 0.275; over target on /, /vendor, /zero-wait |
| INP | ≤ 200 ms | Not measured (needs real interaction traces) |

## Open defects

- **CLS above 0.1 on `/`, `/zero-wait` and `/vendor` at 768 px and wider.** Client data replaces skeletons whose heights differ from the content (Home pool section; Zero-Wait slot list; vendor stats). Fix: match skeleton footprints, or reserve min-heights.
- **Inline text links below 24 px tall** on Home, Explore, Pools, DineTogether and Circles. These are inline links in sentences (a WCAG 2.5.8 exception), but standalone ones should be raised to 44 px.

## Per page, CLS by width

| Page | 360 | 390 | 768 | 820 | 1024 | 1280 | 1440 | 1512 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| `/` | 0 | 0 | 0.135 | 0.129 | 0.275 | 0.207 | 0.176 | 0.16 |
| `/admin` | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| `/admin/hubs` | 0 | 0 | 0.047 | 0.047 | 0.031 | 0.027 | 0.025 | 0.024 |
| `/ambassador` | 0 | 0 | 0.057 | 0.057 | 0.038 | 0.006 | 0.005 | 0.005 |
| `/cart` | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| `/circles` | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| `/dine-together` | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| `/explore` | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| `/food-guide` | 0 | 0 | 0.031 | 0.031 | 0.02 | 0 | 0 | 0 |
| `/orders` | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| `/pools` | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| `/restaurant/midnight-biryani` | 0 | 0 | 0.004 | 0.004 | 0 | 0 | 0 | 0 |
| `/routines` | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| `/settings/social` | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| `/staff` | 0 | 0 | 0.041 | 0.041 | 0.027 | 0 | 0.004 | 0.004 |
| `/vendor` | 0 | 0 | 0.273 | 0.185 | 0.183 | 0.266 | 0.087 | 0.07 |
| `/zero-wait` | 0 | 0 | 0.124 | 0.125 | 0.137 | 0.088 | 0.077 | 0.056 |
