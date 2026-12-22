import { z } from "zod";
import { DEMO_CAMPUSES } from "@/lib/demo/fixture";
import { MarketplaceError } from "@/lib/marketplace/errors";
import { DEMO_RESTAURANTS } from "@/lib/marketplace/demo-catalog";
import type { QuadSupabaseClient } from "@/lib/supabase/server";
import { METRIC_DEFINITIONS } from "./definitions";
import {
  ANALYTICS_SUPPRESS_BELOW,
  type AnalyticsRange,
  type AnalyticsResponse,
  type Metric,
  type MetricKey,
} from "./types";

const KEYS = Object.keys(METRIC_DEFINITIONS) as MetricKey[];
/** Metrics computed by public.operations_analytics (issue #18); the rest come from public.campus_analytics. */
export const OPERATIONS_METRIC_KEYS = [
  "scheduledWindows",
  "scheduledPunctualityRate",
  "reservationsCreated",
  "reservationCancellationRate",
  "routineParticipants",
  "socialEventJoins",
  "operationalIssues",
  "safetyReports",
  "vendorDelayedWindows",
  "checkoutFailures",
] as const satisfies readonly MetricKey[];
const OPERATIONS_KEYS = new Set<MetricKey>(OPERATIONS_METRIC_KEYS);
const CAMPUS_KEYS = KEYS.filter((key) => !OPERATIONS_KEYS.has(key));
const numberOrNull = z.union([z.number(), z.string().transform(Number)]).nullable();

const operationsSchema = z.object(Object.fromEntries(OPERATIONS_METRIC_KEYS.map((key) => [key, numberOrNull])));

const observedSchema = z.object({
  ...Object.fromEntries(CAMPUS_KEYS.map((key) => [key, numberOrNull])),
  series: z.array(
    z.object({ date: z.string(), completedOrders: z.number(), guideSearches: z.number(), pools: z.number() }),
  ),
  restaurants: z.array(z.object({ restaurantId: z.string(), name: z.string(), orders: z.number() })),
  hubs: z.array(z.object({ hubId: z.string(), name: z.string(), orders: z.number() })),
});

function metrics(values: Record<MetricKey, number | null>): Record<MetricKey, Metric> {
  return Object.fromEntries(
    KEYS.map((key) => [key, { value: values[key], ...METRIC_DEFINITIONS[key] }]),
  ) as Record<MetricKey, Metric>;
}

/** Calls one administrator-only analytics function and maps its errors. */
async function analyticsRpc(
  supabase: QuadSupabaseClient,
  fn: "campus_analytics" | "operations_analytics",
  range: AnalyticsRange,
): Promise<unknown> {
  // operations_analytics is newer than the generated client types.
  const rpc = supabase.rpc as unknown as (
    name: string,
    params: Record<string, unknown>,
  ) => PromiseLike<{ data: unknown; error: { code: string } | null }>;
  const { data, error } = await rpc.call(supabase, fn, { p_range: range });
  if (error) {
    if (error.code === "QA403") throw new MarketplaceError("forbidden", "Only campus administrators can see these analytics.");
    if (error.code === "QA401") throw new MarketplaceError("unauthenticated", "Sign in to continue.");
    console.error(`[analytics] ${fn}`, error.code);
    throw new MarketplaceError("internal_error", "Something went wrong. Please try again.");
  }
  return data;
}

/** Observed analytics. Administrator-only, enforced by the database function. */
export async function observedAnalytics(
  supabase: QuadSupabaseClient,
  range: AnalyticsRange,
  now = new Date(),
): Promise<AnalyticsResponse> {
  const [campus, operations] = await Promise.all([
    analyticsRpc(supabase, "campus_analytics", range),
    analyticsRpc(supabase, "operations_analytics", range),
  ]);
  const parsed = observedSchema.parse(campus) as unknown as Record<MetricKey, number | null> &
    Pick<AnalyticsResponse, "series" | "restaurants" | "hubs">;
  const operational = operationsSchema.parse(operations) as Record<MetricKey, number | null>;
  return {
    dataset: "observed",
    range,
    generatedAt: now.toISOString(),
    metrics: metrics({ ...parsed, ...operational }),
    series: parsed.series,
    restaurants: parsed.restaurants,
    hubs: parsed.hubs,
    suppressedBelow: ANALYTICS_SUPPRESS_BELOW,
  };
}

/**
 * Labelled synthetic competition dataset for demo mode. Deterministic for a
 * given day so screenshots and tests are stable. Not measured data.
 */
export function syntheticAnalytics(range: AnalyticsRange, now = new Date()): AnalyticsResponse {
  const days = range === "7d" ? 7 : 30;
  const scale = range === "7d" ? 1 : range === "30d" ? 4.1 : 5.3;
  const today = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  const series = Array.from({ length: days }, (_, index) => {
    const day = new Date(today - (days - 1 - index) * 86_400_000);
    const wave = [0.6, 0.9, 1, 1.1, 1.3, 0.8, 0.7][day.getUTCDay()];
    return {
      date: day.toISOString().slice(0, 10),
      completedOrders: Math.round(7 * wave),
      guideSearches: Math.round(38 * wave),
      pools: Math.round(10 * wave),
    };
  });
  const orders = Math.round(48 * scale);
  const campus = DEMO_CAMPUSES[0];
  const hubs = campus.hubs;
  return {
    dataset: "synthetic",
    range,
    generatedAt: now.toISOString(),
    metrics: metrics({
      completedPooledOrders: orders,
      consolidatedDeliveries: orders + Math.round(2 * scale),
      averagePoolSize: 3.2,
      poolCompletionRate: 71.4,
      // Pools averaging 3.2 students: 3.2 × (₹40 − ₹10) per order, illustrative only.
      estimatedSavingsPaise: Math.round(orders * 3.2 * 3000),
      participatingStudents: Math.round(96 * Math.sqrt(scale)),
      averageFillSeconds: 312,
      foodGuideSearches: Math.round(266 * scale),
      recommendationActions: Math.round(141 * scale),
      foodGuideActionRate: 42.9,
      checkoutCompletionRate: 88.2,
      cancellationRate: 11.8,
      // Operations (issue #18): synthetic fixture values, not measured.
      scheduledWindows: Math.round(36 * scale),
      scheduledPunctualityRate: 91.7,
      reservationsCreated: Math.round(118 * scale),
      reservationCancellationRate: 6.8,
      routineParticipants: 41,
      socialEventJoins: Math.round(23 * scale),
      operationalIssues: Math.round(4 * scale),
      safetyReports: Math.round(1 * scale),
      vendorDelayedWindows: Math.round(3 * scale),
      checkoutFailures: Math.round(6 * scale),
    }),
    series,
    restaurants: DEMO_RESTAURANTS.slice(0, 5).map((restaurant, index) => ({
      restaurantId: restaurant.id,
      name: restaurant.name,
      orders: Math.round(orders * [0.31, 0.22, 0.18, 0.12, 0.09][index]),
    })),
    hubs: [{ hubId: hubs[0].id, name: campus.shortName ? `${campus.shortName} · ${hubs[0].name}` : hubs[0].name, orders }],
    suppressedBelow: ANALYTICS_SUPPRESS_BELOW,
  };
}
