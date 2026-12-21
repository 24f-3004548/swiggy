import { z } from "zod";

/** A tool input schema we can satisfy with a single text query. */
export const queryInputSchema = z.object({
  type: z.literal("object"),
  properties: z.object({ query: z.object({ type: z.literal("string") }).loose() }).loose(),
  required: z.array(z.string()).optional(),
});

const listing = z
  .object({
    name: z.string().trim().min(1).max(120),
    restaurantName: z.string().trim().max(120).optional(),
    restaurant_name: z.string().trim().max(120).optional(),
    restaurant: z.union([z.string().trim().max(120), z.object({ name: z.string().trim().max(120) }).loose()]).optional(),
    /** Whole rupees, as documented for display prices. */
    price: z.number().nonnegative().max(100_000).optional(),
    url: z.string().max(500).optional(),
  })
  .loose();

export type RawListing = z.infer<typeof listing>;

/** Accepts a bare array or a common wrapper key. Anything else is invalid. */
export const listingsPayloadSchema = z.union([
  z.array(listing),
  z.object({ items: z.array(listing) }).loose().transform((value) => value.items),
  z.object({ results: z.array(listing) }).loose().transform((value) => value.results),
  z.object({ dishes: z.array(listing) }).loose().transform((value) => value.dishes),
]);
