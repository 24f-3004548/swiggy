/**
 * Read-only Swiggy discovery with one student's own authorization. Each call
 * opens an MCP session with that student's access token, confirms the tool is
 * allowlisted and read-only as the server describes it, calls it with the
 * campus reference point, validates the `{success, data, message}` envelope
 * and passes through only what Swiggy returned. Nothing here can touch a cart,
 * an order, an address or a payment; `get_addresses` is never called.
 */
import { z } from "zod";
import { ProviderError, RateLimiter, logProviderFailure } from "@/lib/food-guide/provider";
import { MarketplaceError } from "@/lib/marketplace/errors";
import { McpProviderError, connectMcpWithToken, getSwiggyMcpUrl } from "@/lib/mcp/client";
import { checkReadOnlyTool, payloadOf, type ReadOnlyTool } from "@/lib/mcp/swiggy-adapter";
import type { McpCallResult, McpSession } from "@/lib/mcp/types";
import type { ActiveConnection } from "./connection";
import { SwiggyRateLimitedError, unavailable } from "./errors";
import type {
  DiscoveryLocation,
  ProviderPrice,
  ProviderProvenance,
  SwiggyDish,
  SwiggyDishList,
  SwiggyMenu,
  SwiggyRestaurant,
  SwiggyRestaurantList,
} from "./types";

type Env = Record<string, string | undefined>;

export const SWIGGY_CALL_TIMEOUT_MS = 8000;
export const MAX_RESTAURANTS = 20;
export const MAX_DISHES = 20;
const MENU_PAGE_SIZE = 8;
const CALLS_PER_MINUTE = 30;

export type DiscoveryDeps = {
  openSession?: (url: URL, token: string) => Promise<McpSession>;
  now?: () => Date;
  limiter?: RateLimiter;
};

const defaultLimiter = new RateLimiter(CALLS_PER_MINUTE, 60_000);

// ---------------------------------------------------------------------------
// Response schemas (lenient per item: a malformed entry is dropped, never repaired)

const text = (max = 300) => z.string().trim().min(1).max(max);
const optionalText = (max = 300) => z.string().trim().max(max).nullish();
const id = z.union([z.string().trim().min(1).max(100), z.number().int()]).nullish();
const finite = z.number().finite().nullish();

const restaurantSchema = z
  .object({
    id,
    name: text(),
    cuisines: z.array(z.string().trim().max(60)).max(20).nullish(),
    avgRating: finite,
    costForTwo: z.union([z.string().trim().max(60), z.number().finite()]).nullish(),
    areaName: optionalText(),
    distanceKm: finite,
    deliveryTimeMinutes: finite,
    deliveryTimeRange: optionalText(60),
    veg: z.boolean().nullish(),
    offer: optionalText(),
    imageUrl: optionalText(1000),
    availabilityStatus: z.string().max(40).nullish(),
    nextOpenTime: optionalText(100),
  })
  .loose();

const paging = {
  nextOffset: z.union([z.string().max(100), z.number().finite()]).nullish(),
  hasMore: z.boolean().nullish(),
};

const restaurantsDataSchema = z.object({ restaurants: z.array(z.unknown()), ...paging }).loose();

const searchItemSchema = z
  .object({
    name: text(),
    price: finite,
    isVeg: z.boolean().nullish(),
    menu_item_id: id,
    inStock: z.union([z.number().finite(), z.boolean()]).nullish(),
    restaurant_id: id,
    restaurant_name: optionalText(),
    imageUrl: optionalText(1000),
    description: optionalText(1000),
  })
  .loose();

const itemsDataSchema = z.object({ items: z.array(z.unknown()), ...paging }).loose();

const menuItemSchema = z
  .object({
    id,
    name: text(),
    description: optionalText(1000),
    price: finite,
    inStock: z.union([z.number().finite(), z.boolean()]).nullish(),
    isVeg: z.boolean().nullish(),
    imageUrl: optionalText(1000),
  })
  .loose();

const flatMenuCategorySchema = z
  .object({
    title: text(),
    items: z.array(z.unknown()),
    hasMoreItems: z.boolean().nullish(),
  })
  .loose();
const nestedMenuCategorySchema = z
  .object({
    title: text(),
    subcategories: z.array(
      z
        .object({
          title: text(),
          items: z.array(z.unknown()),
          hasMoreItems: z.boolean().nullish(),
        })
        .loose(),
    ),
  })
  .loose();
const menuCategorySchema = z.union([flatMenuCategorySchema, nestedMenuCategorySchema]);

const menuDataSchema = z
  .object({
    restaurant: z
      .object({
        id: z.union([z.string().trim().min(1).max(100), z.number().int()]),
        name: text(),
        areaName: optionalText(),
        isOpen: z.boolean().nullish(),
        slaString: optionalText(100),
      })
      .loose(),
    categories: z.array(menuCategorySchema),
    page: z.number().int().nonnegative().nullish(),
    hasMore: z.boolean().nullish(),
  })
  .loose();

// ---------------------------------------------------------------------------
// Normalization: pass through, never invent

const str = (value: string | number | null | undefined): string | null =>
  value === null || value === undefined || value === "" ? null : String(value);

function httpsUrl(value: string | null | undefined): string | null {
  if (!value) return null;
  try {
    const url = new URL(value);
    return url.protocol === "https:" && !url.username && !url.password ? url.toString() : null;
  } catch {
    return null;
  }
}

function availability(value: string | null | undefined): SwiggyRestaurant["availability"] {
  switch (value?.toUpperCase()) {
    case "OPEN":
      return "open";
    case "CLOSED":
      return "closed";
    case "UNAVAILABLE":
      return "unavailable";
    default:
      return "unknown";
  }
}

function price(amount: number | null | undefined): ProviderPrice | null {
  return typeof amount === "number" && amount >= 0 ? { amount, unit: "as_reported" } : null;
}

function inStock(value: number | boolean | null | undefined): boolean | null {
  if (typeof value === "boolean") return value;
  if (typeof value === "number") return value > 0;
  return null;
}

export function normalizeRestaurant(raw: z.infer<typeof restaurantSchema>): SwiggyRestaurant {
  return {
    providerId: str(raw.id),
    name: raw.name,
    cuisines: (raw.cuisines ?? []).filter((cuisine) => cuisine.length > 0),
    areaName: raw.areaName || null,
    rating: raw.avgRating ?? null,
    costForTwo: str(raw.costForTwo),
    distanceKm: raw.distanceKm ?? null,
    deliveryTime: { minutes: raw.deliveryTimeMinutes ?? null, range: raw.deliveryTimeRange || null },
    veg: raw.veg ?? null,
    offer: raw.offer || null,
    imageUrl: httpsUrl(raw.imageUrl),
    availability: availability(raw.availabilityStatus),
    nextOpenTime: raw.nextOpenTime || null,
  };
}

export function normalizeSearchDish(raw: z.infer<typeof searchItemSchema>): SwiggyDish {
  return {
    providerId: str(raw.menu_item_id),
    name: raw.name,
    description: raw.description || null,
    price: price(raw.price),
    veg: raw.isVeg ?? null,
    inStock: inStock(raw.inStock),
    imageUrl: httpsUrl(raw.imageUrl),
    restaurant: { providerId: str(raw.restaurant_id), name: raw.restaurant_name || null },
  };
}

function parseEach<T extends z.ZodType>(schema: T, values: unknown[], limit: number): z.infer<T>[] {
  const out: z.infer<T>[] = [];
  for (const value of values) {
    if (out.length >= limit) break;
    const parsed = schema.safeParse(value);
    if (parsed.success) out.push(parsed.data);
  }
  return out;
}

function nextOffset(value: string | number | null | undefined): string | number | null {
  return value === undefined || value === null || value === "" ? null : value;
}

// ---------------------------------------------------------------------------
// Calls

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isNestedMenuCategory(
  category: z.infer<typeof menuCategorySchema>,
): category is z.infer<typeof nestedMenuCategorySchema> {
  return nestedMenuCategorySchema.safeParse(category).success;
}

/** Reads structured tool data or a JSON-envelope fallback without treating failures as empty results. */
function readToolData(result: McpCallResult): unknown {
  if (result.isError) throw new ProviderError("server");
  const payload = payloadOf(result);
  if (!isRecord(payload)) throw new ProviderError("invalid_response");
  if (payload.success === false) throw new ProviderError("server");
  if (payload.success === true && "data" in payload) {
    const siblings = Object.fromEntries(Object.entries(payload).filter(([key]) => !["success", "message", "data"].includes(key)));
    if (payload.data === undefined) return siblings;
    return isRecord(payload.data) ? { ...siblings, ...payload.data } : payload.data;
  }
  return payload;
}

function offsetArg(raw: string | number | null | undefined, inputSchema: unknown): string | number | undefined {
  if (raw === undefined || raw === null || raw === "") return undefined;
  const type = (inputSchema as { properties?: { offset?: { type?: unknown } } } | null)?.properties?.offset?.type;
  if ((type === "number" || type === "integer") && /^\d+$/.test(String(raw))) return Number(raw);
  return String(raw);
}

function toApiError(error: unknown): MarketplaceError {
  if (error instanceof MarketplaceError) return error;
  if (error instanceof ProviderError && error.kind === "rate_limited") {
    return new SwiggyRateLimitedError(error instanceof McpProviderError ? error.retryAfterSeconds : null);
  }
  logProviderFailure("swiggy-mcp", error);
  return unavailable();
}

type CallInput = {
  userId: string;
  auth: ActiveConnection;
  tool: ReadOnlyTool;
  args: (inputSchema: unknown) => Record<string, unknown>;
  env?: Env;
  deps?: DiscoveryDeps;
};

/**
 * Calls one allowlisted read-only tool. On 401 it refreshes once and retries;
 * a second 401 or a 419 (revoked) expires the connection.
 */
export async function callSwiggyTool({ userId, auth, tool, args, env = process.env, deps = {} }: CallInput): Promise<unknown> {
  const limiter = deps.limiter ?? defaultLimiter;
  if (!limiter.take(userId)) throw new SwiggyRateLimitedError(60, "Too many Swiggy searches. Wait a minute and try again.");
  const url = getSwiggyMcpUrl(env);
  if (!url) throw unavailable();
  const open = deps.openSession ?? ((target: URL, token: string) => connectMcpWithToken(target, token, { timeoutMs: SWIGGY_CALL_TIMEOUT_MS }));

  for (let attempt = 0; attempt < 2; attempt += 1) {
    let session: McpSession | null = null;
    try {
      session = await open(url, auth.accessToken);
      const tools = await session.listTools();
      const definition = tools.find((candidate) => candidate.name === tool);
      const input = args(definition?.inputSchema);
      const check = checkReadOnlyTool(
        tools,
        tool,
        Object.keys(input),
        tool === "get_restaurant_menu" ? { addressId: ["latitude", "longitude"] } : undefined,
      );
      if (!check.ok) {
        console.warn(`[swiggy-mcp] refused ${tool}: ${check.reason}`);
        throw new ProviderError("unavailable");
      }
      return readToolData(await session.callTool(tool, input, SWIGGY_CALL_TIMEOUT_MS));
    } catch (error) {
      if (error instanceof ProviderError && error.kind === "unauthorized") {
        logProviderFailure("swiggy-mcp", error);
        if (error.status === 419 || attempt > 0) return auth.expire();
        await auth.refresh();
        continue;
      }
      throw toApiError(error);
    } finally {
      await session?.close();
    }
  }
  return auth.expire();
}

function provenance(location: DiscoveryLocation, now: Date): ProviderProvenance {
  return { source: "swiggy_live", provider: "Swiggy", attribution: "Powered by Swiggy", fetchedAt: now.toISOString(), location };
}

function invalid(): never {
  console.warn("[swiggy-mcp] invalid_response");
  throw unavailable();
}

type ListingInput = {
  userId: string;
  auth: ActiveConnection;
  location: DiscoveryLocation;
  env?: Env;
  deps?: DiscoveryDeps;
};

export async function searchRestaurants(
  input: ListingInput & { query: string; offset?: string | number | null },
): Promise<SwiggyRestaurantList> {
  const data = await callSwiggyTool({
    ...input,
    tool: "search_restaurants",
    args: (schema) => {
      const offset = offsetArg(input.offset, schema);
      return {
        query: input.query,
        latitude: input.location.latitude,
        longitude: input.location.longitude,
        ...(offset === undefined ? {} : { offset }),
      };
    },
  });
  const parsed = restaurantsDataSchema.safeParse(data);
  if (!parsed.success) return invalid();
  return {
    ...provenance(input.location, (input.deps?.now ?? (() => new Date()))()),
    query: input.query,
    restaurants: parseEach(restaurantSchema, parsed.data.restaurants, MAX_RESTAURANTS).map(normalizeRestaurant),
    nextOffset: nextOffset(parsed.data.nextOffset),
    hasMore: parsed.data.hasMore ?? false,
  };
}

export async function searchDishes(
  input: ListingInput & { query: string; veg?: boolean; offset?: string | number | null },
): Promise<SwiggyDishList> {
  const data = await callSwiggyTool({
    ...input,
    tool: "search_menu",
    args: (schema) => {
      const offset = offsetArg(input.offset, schema);
      return {
        query: input.query,
        latitude: input.location.latitude,
        longitude: input.location.longitude,
        ...(input.veg ? { vegFilter: 1 } : {}),
        ...(offset === undefined ? {} : { offset }),
      };
    },
  });
  const parsed = itemsDataSchema.safeParse(data);
  if (!parsed.success) return invalid();
  return {
    ...provenance(input.location, (input.deps?.now ?? (() => new Date()))()),
    query: input.query,
    dishes: parseEach(searchItemSchema, parsed.data.items, MAX_DISHES).map(normalizeSearchDish),
    nextOffset: nextOffset(parsed.data.nextOffset),
    hasMore: parsed.data.hasMore ?? false,
  };
}

export async function getRestaurantMenu(input: ListingInput & { restaurantId: string; page: number }): Promise<SwiggyMenu> {
  const data = await callSwiggyTool({
    ...input,
    tool: "get_restaurant_menu",
    args: () => ({
      restaurantId: input.restaurantId,
      latitude: input.location.latitude,
      longitude: input.location.longitude,
      page: input.page,
      pageSize: MENU_PAGE_SIZE,
    }),
  });
  const parsed = menuDataSchema.safeParse(data);
  if (!parsed.success) return invalid();
  const restaurant = parsed.data.restaurant;
  const restaurantRef = { providerId: String(restaurant.id), name: restaurant.name };
  const categories = parsed.data.categories.flatMap((category) =>
    isNestedMenuCategory(category)
      ? category.subcategories.map((subcategory) => ({
          ...subcategory,
          title: `${category.title} / ${subcategory.title}`,
        }))
      : [category],
  );
  return {
    ...provenance(input.location, (input.deps?.now ?? (() => new Date()))()),
    restaurant: {
      providerId: String(restaurant.id),
      name: restaurant.name,
      areaName: restaurant.areaName || null,
      isOpen: restaurant.isOpen ?? null,
      deliveryTime: restaurant.slaString || null,
    },
    categories: categories.map((category) => ({
      title: category.title,
      dishes: parseEach(menuItemSchema, category.items, MAX_DISHES).map(
        (item): SwiggyDish => ({
          providerId: str(item.id),
          name: item.name,
          description: item.description || null,
          price: price(item.price),
          veg: item.isVeg ?? null,
          inStock: inStock(item.inStock),
          imageUrl: httpsUrl(item.imageUrl),
          restaurant: restaurantRef,
        }),
      ),
      hasMoreDishes: category.hasMoreItems ?? false,
    })),
    page: parsed.data.page ?? input.page,
    hasMore: parsed.data.hasMore ?? false,
  };
}
