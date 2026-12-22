# TISS Mumbai campus data

Swiggy Quad's primary competition institution is the Tata Institute of
Social Sciences (TISS), Mumbai. This page records the institution, campus
and pickup-hub model, the public sources behind every location value and
what is still unverified. The same ids are used in the browser fixtures
(`src/lib/demo/fixture.ts`), the generated catalog seed (`supabase/seed.sql`)
and the scenario seeds.

## Model

Institution → Campus → Pickup hub. Hub ids are globally unique and prefixed
by campus, so the two Main Gates never collide and are never pooled together.

| Institution | `tiss-mumbai` |
| --- | --- |
| Name | TISS Mumbai |
| Full name | Tata Institute of Social Sciences |
| City | Deonar, Mumbai |
| Time zone | Asia/Kolkata |

| Campus id | Short name | Official name | Hubs |
| --- | --- | --- | --- |
| `tiss-main` | Main Campus | Main Campus | Main Gate (`tiss-main-gate`), Back Gate (`tiss-main-back-gate`), Quadrangle (`tiss-main-quadrangle`), Hostel 1–4 (`tiss-main-hostel-1` … `-4`) |
| `tiss-new` | New Campus | Malti and Jal A.D. Naoroji Campus Annexe | Main Gate (`tiss-new-gate`), Amphitheatre (`tiss-new-amphitheatre`), Hostel 5 (`tiss-new-hostel-5`), Hostel 6 (`tiss-new-hostel-6`) |

The UI labels hubs as "Campus · Hub" (for example "Main Campus · Main Gate").
The Quad Demo Campus (Gate 2, Hostel B) and the Quad North Campus remain for
regression and isolation tests.

All eleven hub names come from the product brief. They are **proposed pickup
points**: `proposed = true`, location "Proposed pickup point", access "Access
details not yet verified", no coordinates. Nothing claims that any hub accepts
commercial deliveries, is staffed or is step-free.

## Campus reference locations

Campus coordinates are **reference points for discovery only** (for example the
location sent to Swiggy restaurant search). They are polygon centroids, not
gates, entrances or delivery points.

### Main Campus — `verified`

- 19.0442812, 72.9125607 — OpenStreetMap way
  [302858264](https://www.openstreetmap.org/way/302858264), "Tata Institute of
  Social Sciences (TISS)", polygon centroid (Nominatim, checked 2026-12-22).
- 19.044257, 72.912494 — Wikipedia
  ([Tata Institute of Social Sciences](https://en.wikipedia.org/wiki/Tata_Institute_of_Social_Sciences)),
  coordinates from Wikidata, checked 2026-12-22.
- The two agree within about 10 m. Recorded as "verified" (two public sources
  agree within 200 m). They may share upstream data; neither is a survey.
- Address (official): V.N. Purav Marg, Deonar, Mumbai 400088, opposite the
  Deonar Bus Depot ([TISS admissions: About Mumbai Campus](https://admissions.tiss.ac.in/view/6/admissions/about-campuses/about-mumbai-campus/)).

### New Campus — `single_source`

- 19.0407254, 72.9128227 — OpenStreetMap way
  [122294390](https://www.openstreetmap.org/way/122294390), "Tata Institute of
  Social Sciences, New Campus", polygon centroid (Nominatim, checked 2026-12-22).
- The brief's Mapcarta reference (19.04083, 72.91289) is the same OSM object
  and agrees within about 15 m, so it is not independent.
- Consistent with the official description: "next to the BARC Hospital Gate on
  Deonar Farm Road" ([TISS location map](https://tiss.ac.in/uploads/files/LocationmapTISS.pdf))
  and "off V.N. Purav Marg on Deonar Farms Road" (admissions page). The map is
  a city-scale direction map with no coordinates.
- TISS publishes no separate postal address or PIN for this campus.

### Not available

- No public coordinates were found for any gate, hostel, the Quadrangle or the
  Amphitheatre. None are stored, and none may be derived from the campus
  centroids.
- Nominatim free-text searches for "Tata Institute of Social Sciences Deonar"
  returned nothing; the objects above were found with a bounded search.
  Mapcarta blocked automated fetches (403).

## Rules for using locations

- Discovery may use a campus reference point only when its verification is
  `verified` or `single_source`; otherwise the API returns `422 location_unavailable`.
- A hub gets coordinates only when a specific point is individually verified
  (`location_verified_at` set and `proposed = false`); the database rejects
  coordinates on proposed hubs and coordinates on campuses without a recorded
  source.
- Student GPS is never requested or stored.
- Campus pages and maps say "Schematic, not to scale" unless they use verified
  data.

## What is simulated

Restaurants, menus, prices, demo pools, scheduled windows, routines, meals,
circles, vendor activity and analytics at TISS hubs are simulated or
illustrative and labelled so. Window presets (Morning Chai, Lunch Break,
Evening Snacks, Dinner, Late-night Hunger) are illustrative, not official TISS
schedules. Venue names use only places named by TISS (the Dining Hall) or by
the brief (the Amphitheatre), with general areas only.

## Outstanding manual checks

1. Confirm the eleven pickup points with TISS administration, including which
   accept commercial deliveries, opening hours and accessibility.
2. Survey gate coordinates on site before any provider delivery integration.
3. Confirm whether the Main Campus and New Campus gates are both acceptable
   delivery destinations for Swiggy.
4. Confirm local names students use (for example "old campus") with campus
   ambassadors.
