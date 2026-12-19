/**
 * Round 1 demo fixture. Every record here is simulated and must be labeled
 * as such wherever it appears. Money is integer paise. This module holds raw
 * inputs only; delivery fees and totals come from `@/lib/pricing`.
 */

export type DietaryTag = "vegetarian" | "eggetarian" | "vegan" | "jain" | "non-vegetarian";

export type Hub = {
  id: string;
  name: string;
  location: string;
  access: string;
};

export type Campus = {
  id: string;
  name: string;
  simulated: true;
  hubs: readonly Hub[];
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

export const DEMO_CAMPUSES: readonly Campus[] = [DEMO_CAMPUS];

export const MIDNIGHT_BIRYANI: Restaurant = {
  id: "midnight-biryani",
  name: "Midnight Biryani",
  cuisines: ["Biryani", "Rice bowls"],
  hubIds: ["gate-2"],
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
