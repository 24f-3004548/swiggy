import { DEMO_CAMPUSES, TISS_INSTITUTION } from "@/lib/demo/fixture";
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
  // A restaurant's home campus is its first hub's campus; it may also serve
  // hubs on other campuses (the simulated restaurants serve TISS and the demo campus).
  const restaurantCampus = (hubIds: readonly string[]): string => {
    const campusId = campusOf.get(hubIds[0] ?? "");
    if (!campusId || hubIds.some((hubId) => !campusOf.has(hubId))) {
      throw new Error(`restaurant hubs must be known hubs: ${hubIds.join(", ")}`);
    }
    return campusId;
  };

  const nullable = (value: string | undefined) => (value === undefined ? "null" : text(value));
  const institutions = [TISS_INSTITUTION].map((institution) => [
    text(institution.id),
    text(institution.name),
    text(institution.fullName),
    text(institution.city),
    text(institution.timezone),
  ]);
  const campuses = DEMO_CAMPUSES.map((campus) => [
    text(campus.id),
    text(campus.name),
    String(campus.simulated),
    nullable(campus.institutionId),
    nullable(campus.shortName),
    nullable(campus.officialName),
    nullable(campus.location?.address),
    campus.location ? String(campus.location.latitude) : "null",
    campus.location ? String(campus.location.longitude) : "null",
    text(campus.location?.verification ?? "unverified"),
    `${text(JSON.stringify(campus.location?.sources ?? []))}::jsonb`,
    campus.location ? `${text(campus.location.checkedAt)}::date` : "null",
  ]);
  const hubs = DEMO_CAMPUSES.flatMap((campus) =>
    campus.hubs.map((hub, index) => [
      text(hub.id),
      text(campus.id),
      text(hub.name),
      text(hub.location),
      text(hub.access),
      integer(index),
      String(hub.proposed ?? false),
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
  // One service area per campus a restaurant serves (its home campus included).
  const restaurantCampuses = DEMO_RESTAURANTS.flatMap((restaurant) =>
    [...new Set(restaurant.hubIds.map((hubId) => campusOf.get(hubId)!))].map((campusId) => [
      text(restaurant.id),
      text(campusId),
    ]),
  );
  const restaurantHubs = DEMO_RESTAURANTS.flatMap((restaurant) =>
    restaurant.hubIds.map((hubId) => [
      text(campusOf.get(hubId)!),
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

insert into public.institutions (id, name, full_name, city, timezone) values
${rows(institutions)}
on conflict (id) do update set
  name = excluded.name, full_name = excluded.full_name, city = excluded.city, timezone = excluded.timezone;

insert into public.campuses (
  id, name, simulated, institution_id, short_name, official_name,
  address, latitude, longitude, location_verification, location_sources, location_checked_at
) values
${rows(campuses)}
on conflict (id) do update set
  name = excluded.name, simulated = excluded.simulated, institution_id = excluded.institution_id,
  short_name = excluded.short_name, official_name = excluded.official_name, address = excluded.address,
  latitude = excluded.latitude, longitude = excluded.longitude,
  location_verification = excluded.location_verification, location_sources = excluded.location_sources,
  location_checked_at = excluded.location_checked_at;

insert into public.campus_hubs (id, campus_id, name, location, access, sort_order, proposed) values
${rows(hubs)}
on conflict (id) do update set
  campus_id = excluded.campus_id, name = excluded.name, location = excluded.location,
  access = excluded.access, sort_order = excluded.sort_order, proposed = excluded.proposed;

insert into public.restaurants (id, campus_id, name, cuisines, simulated, sort_order) values
${rows(restaurants)}
on conflict (id) do update set
  campus_id = excluded.campus_id, name = excluded.name, cuisines = excluded.cuisines,
  simulated = excluded.simulated, sort_order = excluded.sort_order;

insert into public.restaurant_campuses (restaurant_id, campus_id) values
${rows(restaurantCampuses)}
on conflict do nothing;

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
