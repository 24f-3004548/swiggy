import { DEMO_CAMPUSES } from "@/lib/demo/fixture";
import { DEMO_ITEM_DETAILS, DEMO_ITEMS, DEMO_RESTAURANTS } from "./demo-catalog";
import { DEMO_OFFERS } from "@/lib/checkout/autosplit";

export function text(value: string): string {
  return `'${value.replaceAll("'", "''")}'`;
}

function textArray(values: readonly string[]): string {
  return values.length === 0 ? "'{}'::text[]" : `array[${values.map(text).join(", ")}]::text[]`;
}

function integer(value: number): string {
  if (!Number.isSafeInteger(value)) throw new RangeError(`not an integer: ${value}`);
  return String(value);
}

function rows(values: string[][]): string {
  return values.map((row) => `  (${row.join(", ")})`).join(",\n");
}

/**
 * Builds supabase/seed.sql from the demo catalog so demo and database IDs,
 * prices and availability stay identical. Idempotent: reruns update in place.
 */
export function buildCatalogSeedSql(): string {
  const campusOf = new Map<string, string>();
  for (const campus of DEMO_CAMPUSES) {
    for (const hub of campus.hubs) campusOf.set(hub.id, campus.id);
  }
  const restaurantCampus = (hubIds: readonly string[]): string => {
    const campuses = new Set(hubIds.map((hubId) => campusOf.get(hubId)));
    const [campusId] = campuses;
    if (campuses.size !== 1 || !campusId) {
      throw new Error(`restaurant hubs must belong to one known campus: ${hubIds.join(", ")}`);
    }
    return campusId;
  };

  const campuses = DEMO_CAMPUSES.map((campus) => [
    text(campus.id),
    text(campus.name),
    String(campus.simulated),
  ]);
  const hubs = DEMO_CAMPUSES.flatMap((campus) =>
    campus.hubs.map((hub, index) => [
      text(hub.id),
      text(campus.id),
      text(hub.name),
      text(hub.location),
      text(hub.access),
      integer(index),
    ]),
  );
  const restaurants = DEMO_RESTAURANTS.map((restaurant, index) => [
    text(restaurant.id),
    text(restaurantCampus(restaurant.hubIds)),
    text(restaurant.name),
    textArray(restaurant.cuisines),
    "true",
    integer(index),
  ]);
  const restaurantHubs = DEMO_RESTAURANTS.flatMap((restaurant) =>
    restaurant.hubIds.map((hubId) => [
      text(restaurantCampus(restaurant.hubIds)),
      text(restaurant.id),
      text(hubId),
    ]),
  );
  const offers = Object.entries(DEMO_OFFERS).map(([restaurantId, offer]) => [
    text(restaurantId),
    text(offer.label),
    integer(offer.minSubtotalPaise),
    integer(offer.discountPaise),
  ]);
  const details = (id: string) => {
    const found = DEMO_ITEM_DETAILS[id];
    if (!found) throw new Error(`missing item details for ${id}`);
    return found;
  };
  const items = DEMO_ITEMS.map((item, index) => [
    text(item.id),
    text(item.restaurantId),
    text(item.name),
    text(item.description),
    text(item.dietary),
    String(item.spicy),
    integer(item.pricePaise),
    integer(item.packagingPaise),
    integer(item.taxPaise),
    String(item.available),
    integer(index),
    text(details(item.id).category),
    String(details(item.id).filling),
    String(details(item.id).highProtein),
  ]);

  return `-- GENERATED from src/lib/marketplace/demo-catalog.ts. Do not edit by hand.
-- Regenerate: pnpm test:run tests/unit/marketplace/seed.test.ts -u
-- Simulated catalog for local development. Safe to rerun.

insert into public.campuses (id, name, simulated) values
${rows(campuses)}
on conflict (id) do update set name = excluded.name, simulated = excluded.simulated;

insert into public.campus_hubs (id, campus_id, name, location, access, sort_order) values
${rows(hubs)}
on conflict (id) do update set
  campus_id = excluded.campus_id, name = excluded.name, location = excluded.location,
  access = excluded.access, sort_order = excluded.sort_order;

insert into public.restaurants (id, campus_id, name, cuisines, simulated, sort_order) values
${rows(restaurants)}
on conflict (id) do update set
  campus_id = excluded.campus_id, name = excluded.name, cuisines = excluded.cuisines,
  simulated = excluded.simulated, sort_order = excluded.sort_order;

insert into public.restaurant_hubs (campus_id, restaurant_id, hub_id) values
${rows(restaurantHubs)}
on conflict do nothing;

insert into public.menu_items (
  id, restaurant_id, name, description, dietary, spicy,
  price_paise, packaging_paise, tax_paise, available, sort_order,
  category, filling, high_protein
) values
${rows(items)}
on conflict (id) do update set
  restaurant_id = excluded.restaurant_id, name = excluded.name,
  description = excluded.description, dietary = excluded.dietary, spicy = excluded.spicy,
  price_paise = excluded.price_paise, packaging_paise = excluded.packaging_paise,
  tax_paise = excluded.tax_paise, available = excluded.available,
  sort_order = excluded.sort_order, category = excluded.category,
  filling = excluded.filling, high_protein = excluded.high_protein;

insert into public.restaurant_offers (restaurant_id, label, min_subtotal_paise, discount_paise) values
${rows(offers)}
on conflict (restaurant_id) do update set
  label = excluded.label, min_subtotal_paise = excluded.min_subtotal_paise,
  discount_paise = excluded.discount_paise;
`;
}
