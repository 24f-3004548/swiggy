/**
 * Round 5 campus analytics contract. Aggregate only: no student identities,
 * carts, raw queries or pickup codes. Observed values come from the database;
 * estimates are calculated from the illustrative fee schedule; the synthetic
 * dataset is a labelled competition fixture.
 */

export type MetricKind = "observed" | "estimate";
export type MetricUnit = "count" | "percent" | "paise" | "seconds" | "students" | "participants";

export type Metric = {
  /** Null when the denominator is zero. Percent values are 0–100 with one decimal, e.g. 62.5. */
  value: number | null;
  kind: MetricKind;
  unit: MetricUnit;
  definition: string;
};

export type MetricKey =
  | "completedPooledOrders"
  | "consolidatedDeliveries"
  | "averagePoolSize"
  | "poolCompletionRate"
  | "estimatedSavingsPaise"
  | "participatingStudents"
  | "averageFillSeconds"
  | "foodGuideSearches"
  | "recommendationActions"
  | "foodGuideActionRate"
  | "checkoutCompletionRate"
  | "cancellationRate"
  // Operations (issue #18), computed in public.operations_analytics.
  | "scheduledWindows"
  | "scheduledPunctualityRate"
  | "reservationsCreated"
  | "reservationCancellationRate"
  | "routineParticipants"
  | "socialEventJoins"
  | "operationalIssues"
  | "safetyReports"
  | "vendorDelayedWindows"
  | "checkoutFailures";

export type AnalyticsRange = "7d" | "30d" | "all";
export type AnalyticsDataset = "observed" | "synthetic";

export type AnalyticsResponse = {
  dataset: AnalyticsDataset;
  range: AnalyticsRange;
  generatedAt: string;
  metrics: Record<MetricKey, Metric>;
  series: { date: string; completedOrders: number; guideSearches: number; pools: number }[];
  restaurants: { restaurantId: string; name: string; orders: number }[];
  hubs: { hubId: string; name: string; orders: number }[];
  /** Groups with fewer orders than this are left out for privacy. */
  suppressedBelow: number;
};

export const ANALYTICS_SUPPRESS_BELOW = 3;
