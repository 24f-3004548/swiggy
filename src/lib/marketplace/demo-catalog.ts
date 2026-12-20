/**
 * Simulated marketplace catalog. Served in demo mode and mirrored into
 * `supabase/seed.sql` (see tests/unit/marketplace/seed.test.ts), so public IDs
 * match in both modes. Money is integer paise.
 */
import {
  DEMO_CAMPUSES,
  MIDNIGHT_BIRYANI,
  SPICY_PANEER_RICE_BOWL,
  type Campus,
  type Hub,
  type Restaurant,
} from "@/lib/demo/fixture";
import type { Catalog, CatalogItem } from "./types";

export const DEMO_RESTAURANTS: readonly Restaurant[] = [
  MIDNIGHT_BIRYANI,
  {
    id: "campus-dosa-co",
    name: "Campus Dosa Co.",
    cuisines: ["South Indian", "Breakfast"],
    hubIds: ["gate-2"],
  },
  {
    id: "night-owl-rolls",
    name: "Night Owl Rolls",
    cuisines: ["Rolls", "Street food"],
    hubIds: ["gate-2"],
  },
  {
    id: "green-tiffin",
    name: "Green Tiffin",
    cuisines: ["Healthy", "Salads"],
    hubIds: ["gate-2"],
  },
];

export const DEMO_ITEMS: readonly CatalogItem[] = [
  { ...SPICY_PANEER_RICE_BOWL, available: true },
  {
    id: "veg-dum-biryani",
    restaurantId: "midnight-biryani",
    name: "Veg Dum Biryani",
    description: "Slow-cooked basmati with seasonal vegetables, fried onion and raita.",
    dietary: "vegetarian",
    spicy: false,
    pricePaise: 14900,
    packagingPaise: 500,
    taxPaise: 700,
    available: true,
  },
  {
    id: "chicken-dum-biryani",
    restaurantId: "midnight-biryani",
    name: "Chicken Dum Biryani",
    description: "Hyderabadi-style chicken biryani with salan and boiled egg.",
    dietary: "non-vegetarian",
    spicy: true,
    pricePaise: 18900,
    packagingPaise: 500,
    taxPaise: 900,
    available: true,
  },
  {
    id: "mutton-biryani",
    restaurantId: "midnight-biryani",
    name: "Mutton Biryani",
    description: "Slow-cooked mutton biryani. Sold out for tonight.",
    dietary: "non-vegetarian",
    spicy: true,
    pricePaise: 24900,
    packagingPaise: 500,
    taxPaise: 1200,
    available: false,
  },
  {
    id: "masala-dosa",
    restaurantId: "campus-dosa-co",
    name: "Masala Dosa",
    description: "Crisp rice crêpe with potato masala, sambar and coconut chutney.",
    dietary: "vegetarian",
    spicy: false,
    pricePaise: 8900,
    packagingPaise: 300,
    taxPaise: 450,
    available: true,
  },
  {
    id: "ghee-podi-idli",
    restaurantId: "campus-dosa-co",
    name: "Ghee Podi Idli",
    description: "Mini idlis tossed in ghee and gunpowder spice.",
    dietary: "vegetarian",
    spicy: true,
    pricePaise: 6900,
    packagingPaise: 300,
    taxPaise: 350,
    available: true,
  },
  {
    id: "jain-plain-dosa",
    restaurantId: "campus-dosa-co",
    name: "Jain Plain Dosa",
    description: "Plain dosa with tomato chutney. No onion, garlic or root vegetables.",
    dietary: "jain",
    spicy: false,
    pricePaise: 7900,
    packagingPaise: 300,
    taxPaise: 400,
    available: true,
  },
  {
    id: "egg-kathi-roll",
    restaurantId: "night-owl-rolls",
    name: "Egg Kathi Roll",
    description: "Double-egg paratha roll with onion, green chutney and chilli.",
    dietary: "eggetarian",
    spicy: true,
    pricePaise: 7900,
    packagingPaise: 300,
    taxPaise: 400,
    available: true,
  },
  {
    id: "paneer-tikka-roll",
    restaurantId: "night-owl-rolls",
    name: "Paneer Tikka Roll",
    description: "Charred paneer tikka, pickled onion and mint mayo in a paratha.",
    dietary: "vegetarian",
    spicy: false,
    pricePaise: 9900,
    packagingPaise: 300,
    taxPaise: 500,
    available: true,
  },
  {
    id: "chicken-tikka-roll",
    restaurantId: "night-owl-rolls",
    name: "Chicken Tikka Roll",
    description: "Smoky chicken tikka with onion and green chutney.",
    dietary: "non-vegetarian",
    spicy: true,
    pricePaise: 10900,
    packagingPaise: 300,
    taxPaise: 550,
    available: true,
  },
  {
    id: "vegan-buddha-bowl",
    restaurantId: "green-tiffin",
    name: "Vegan Buddha Bowl",
    description: "Millet, roasted chickpeas, greens and peanut-lime dressing.",
    dietary: "vegan",
    spicy: false,
    pricePaise: 16900,
    packagingPaise: 500,
    taxPaise: 850,
    available: true,
  },
  {
    id: "chana-chaat-salad",
    restaurantId: "green-tiffin",
    name: "Chana Chaat Salad",
    description: "Black chana, cucumber, tomato, lemon and chaat masala.",
    dietary: "vegan",
    spicy: true,
    pricePaise: 7500,
    packagingPaise: 300,
    taxPaise: 375,
    available: true,
  },
];

export function findDemoHub(hubId: string): { campus: Campus; hub: Hub } | undefined {
  for (const campus of DEMO_CAMPUSES) {
    const hub = campus.hubs.find((candidate) => candidate.id === hubId);
    if (hub) return { campus, hub };
  }
  return undefined;
}

/** Fresh copy of the simulated catalog for one hub. Unknown hubs return undefined. */
export function getDemoCatalog(hubId: string): Catalog | undefined {
  if (!findDemoHub(hubId)) return undefined;
  const restaurants = DEMO_RESTAURANTS.filter((restaurant) => restaurant.hubIds.includes(hubId));
  const ids = new Set(restaurants.map((restaurant) => restaurant.id));
  return {
    restaurants: restaurants.map((restaurant) => ({
      ...restaurant,
      cuisines: [...restaurant.cuisines],
      hubIds: [...restaurant.hubIds],
    })),
    items: DEMO_ITEMS.filter((item) => ids.has(item.restaurantId)).map((item) => ({ ...item })),
  };
}
