/**
 * Round 1 demo fixture. Every record here is simulated and must be labeled
 * as such wherever it appears. Money is integer paise. This module holds raw
 * inputs only; delivery fees and totals come from `@/lib/pricing`.
 */

import type { CampusLocation, Institution } from "@/lib/campus/types";

export type DietaryTag = "vegetarian" | "eggetarian" | "vegan" | "jain" | "non-vegetarian";

export type Hub = {
  id: string;
  name: string;
  location: string;
  access: string;
  /** A named pickup point with no verified coordinates, access details or delivery acceptance. */
  proposed?: boolean;
};

export type Campus = {
  id: string;
  name: string;
  simulated: true;
  hubs: readonly Hub[];
  /** Set for real institutions (TISS). The Quad Demo Campus has none. */
  institutionId?: string;
  /** Short label used with hub names, e.g. "Main Campus · Main Gate". */
  shortName?: string;
  officialName?: string;
  /** Campus-level reference point; never a delivery point. */
  location?: CampusLocation;
};

export type Restaurant = {
  id: string;
  name: string;
  cuisines: readonly string[];
  hubIds: readonly string[];
};

export type MenuItem = {
  id: string;
  restaurantId: string;
  name: string;
  description: string;
  dietary: DietaryTag;
  spicy: boolean;
  pricePaise: number;
  packagingPaise: number;
  taxPaise: number;
};

export type DemoPool = {
  id: string;
  restaurantId: string;
  hubId: string;
  /** Distinct active members in the simulated pool. */
  activeParticipants: number;
};

export const DEMO_CAMPUS: Campus = {
  id: "quad-demo-campus",
  name: "Quad Demo Campus",
  simulated: true,
  hubs: [
    {
      id: "gate-2",
      name: "Gate 2",
      location: "Main gate security desk",
      access: "Step-free, lit and staffed through the night",
    },
    {
      id: "hostel-b",
      name: "Hostel B Lobby",
      location: "Ground-floor lobby beside reception",
      access: "Step-free entrance from the east path",
    },
  ],
};

export const TISS_INSTITUTION: Institution = {
  id: "tiss-mumbai",
  name: "TISS Mumbai",
  fullName: "Tata Institute of Social Sciences",
  city: "Deonar, Mumbai",
  timezone: "Asia/Kolkata",
};

const proposedHub = (id: string, name: string): Hub => ({
  id,
  name,
  location: "Proposed pickup point",
  access: "Access details not yet verified",
  proposed: true,
});

const CHECKED_AT = "2026-12-22";

/**
 * TISS Mumbai, Main Campus. Restaurants, pools, windows and activity on these
 * hubs are simulated; hub names are proposed pickup points. See
 * docs/tiss-campus-data.md for sources.
 */
export const TISS_MAIN_CAMPUS: Campus = {
  id: "tiss-main",
  name: "TISS Mumbai Main Campus",
  shortName: "Main Campus",
  institutionId: TISS_INSTITUTION.id,
  simulated: true,
  location: {
    latitude: 19.0442812,
    longitude: 72.9125607,
    precision: "campus",
    address: "V.N. Purav Marg, Deonar, Mumbai 400088 (opposite Deonar Bus Depot)",
    verification: "verified",
    checkedAt: CHECKED_AT,
    sources: [
      {
        name: "OpenStreetMap",
        url: "https://www.openstreetmap.org/way/302858264",
        reference: "way 302858264, \"Tata Institute of Social Sciences (TISS)\" (polygon centroid)",
        latitude: 19.0442812,
        longitude: 72.9125607,
      },
      {
        name: "Wikipedia (Wikidata coordinates)",
        url: "https://en.wikipedia.org/wiki/Tata_Institute_of_Social_Sciences",
        reference: "institution coordinates 19°02′39″N 72°54′45″E",
        latitude: 19.044257,
        longitude: 72.912494,
      },
      {
        name: "TISS admissions: About Mumbai Campus",
        url: "https://admissions.tiss.ac.in/view/6/admissions/about-campuses/about-mumbai-campus/",
        reference: "address and landmark (opposite Deonar Bus Depot on V.N. Purav Marg)",
        latitude: null,
        longitude: null,
      },
    ],
    note: "Campus-level reference. The two coordinate sources agree within about 10 m. Not a gate or delivery point.",
  },
  hubs: [
    proposedHub("tiss-main-gate", "Main Gate"),
    proposedHub("tiss-main-back-gate", "Back Gate"),
    proposedHub("tiss-main-quadrangle", "Quadrangle"),
    proposedHub("tiss-main-hostel-1", "Hostel 1"),
    proposedHub("tiss-main-hostel-2", "Hostel 2"),
    proposedHub("tiss-main-hostel-3", "Hostel 3"),
    proposedHub("tiss-main-hostel-4", "Hostel 4"),
  ],
};

/** TISS Mumbai, New Campus (Malti and Jal A.D. Naoroji Campus Annexe). */
export const TISS_NEW_CAMPUS: Campus = {
  id: "tiss-new",
  name: "TISS Mumbai New Campus",
  shortName: "New Campus",
  officialName: "Malti and Jal A.D. Naoroji Campus Annexe",
  institutionId: TISS_INSTITUTION.id,
  simulated: true,
  location: {
    latitude: 19.0407254,
    longitude: 72.9128227,
    precision: "campus",
    address: "Deonar Farms Road, Deonar, Mumbai (next to the BARC Hospital Gate)",
    verification: "single_source",
    checkedAt: CHECKED_AT,
    sources: [
      {
        name: "OpenStreetMap",
        url: "https://www.openstreetmap.org/way/122294390",
        reference: "way 122294390, \"Tata Institute of Social Sciences, New Campus\" (polygon centroid)",
        latitude: 19.0407254,
        longitude: 72.9128227,
      },
      {
        name: "TISS official location map",
        url: "https://tiss.ac.in/uploads/files/LocationmapTISS.pdf",
        reference: "\"next to the BARC Hospital Gate on Deonar Farm Road\" (no coordinates)",
        latitude: null,
        longitude: null,
      },
    ],
    note: "Campus-level reference from one mapping source (OpenStreetMap; Mapcarta mirrors the same object). Not a gate or delivery point.",
  },
  hubs: [
    proposedHub("tiss-new-gate", "Main Gate"),
    proposedHub("tiss-new-amphitheatre", "Amphitheatre"),
    proposedHub("tiss-new-hostel-5", "Hostel 5"),
    proposedHub("tiss-new-hostel-6", "Hostel 6"),
  ],
};

export const TISS_CAMPUSES: readonly Campus[] = [TISS_MAIN_CAMPUS, TISS_NEW_CAMPUS];

/** TISS first as the primary experience; the Quad Demo Campus stays for regression. */
export const DEMO_CAMPUSES: readonly Campus[] = [...TISS_CAMPUSES, DEMO_CAMPUS];

/** Every hub id served by the simulated restaurants. */
export const TISS_HUB_IDS: readonly string[] = TISS_CAMPUSES.flatMap((campus) => campus.hubs.map((hub) => hub.id));

export const MIDNIGHT_BIRYANI: Restaurant = {
  id: "midnight-biryani",
  name: "Midnight Biryani",
  cuisines: ["Biryani", "Rice bowls"],
  hubIds: ["gate-2", ...TISS_HUB_IDS],
};

export const SPICY_PANEER_RICE_BOWL: MenuItem = {
  id: "spicy-paneer-rice-bowl",
  restaurantId: MIDNIGHT_BIRYANI.id,
  name: "Spicy Paneer Rice Bowl",
  description: "Paneer tikka over masala rice with onion salad and mint chutney.",
  dietary: "vegetarian",
  spicy: true,
  pricePaise: 12900,
  packagingPaise: 500,
  taxPaise: 600,
};

export const GATE_2_DEMO_POOL: DemoPool = {
  id: "demo-pool-gate-2",
  restaurantId: MIDNIGHT_BIRYANI.id,
  hubId: "gate-2",
  activeParticipants: 3,
};

/**
 * Shared Gate 2 example from the work plan, shaped for `quoteStudent`.
 * Add `participants` (e.g. `GATE_2_DEMO_POOL.activeParticipants`) to quote it.
 */
export const GATE_2_SAMPLE_CHARGES = {
  subtotalPaise: SPICY_PANEER_RICE_BOWL.pricePaise,
  packagingPaise: SPICY_PANEER_RICE_BOWL.packagingPaise,
  taxPaise: SPICY_PANEER_RICE_BOWL.taxPaise,
  discountPaise: 0,
} as const;

const RESTAURANTS: readonly Restaurant[] = [MIDNIGHT_BIRYANI];
const MENU_ITEMS: readonly MenuItem[] = [SPICY_PANEER_RICE_BOWL];
const POOLS: readonly DemoPool[] = [GATE_2_DEMO_POOL];

export function findCampus(campusId: string): Campus | undefined {
  return DEMO_CAMPUSES.find((campus) => campus.id === campusId);
}

export function findHub(campusId: string, hubId: string): Hub | undefined {
  return findCampus(campusId)?.hubs.find((hub) => hub.id === hubId);
}

export function findRestaurant(restaurantId: string): Restaurant | undefined {
  return RESTAURANTS.find((restaurant) => restaurant.id === restaurantId);
}

export type FeaturedMeal = { item: MenuItem; restaurant: Restaurant };

/** Simulated content available for pickup at one hub. */
export function getHubContent(hubId: string): {
  meals: FeaturedMeal[];
  pools: DemoPool[];
} {
  const meals = MENU_ITEMS.flatMap((item) => {
    const restaurant = findRestaurant(item.restaurantId);
    return restaurant && restaurant.hubIds.includes(hubId) ? [{ item, restaurant }] : [];
  });
  return { meals, pools: POOLS.filter((pool) => pool.hubId === hubId) };
}
