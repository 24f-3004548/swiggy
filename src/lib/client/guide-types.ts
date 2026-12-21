/** Round 5 Food Guide and analytics contracts. Worker B owns the canonical definitions. */
export type {
  DemoPoolHint,
  GuideAction,
  GuideEvent,
  GuideIntent,
  GuideRequest,
  GuideResponse,
  GuideResult,
  GuideSuggestion,
  LiveListing,
  PoolOption,
  SuggestionsResponse,
} from "@/lib/food-guide/types";
export { GUIDE_MAX_RESULTS, GUIDE_QUERY_MAX_LENGTH } from "@/lib/food-guide/types";
export type {
  AnalyticsDataset,
  AnalyticsRange,
  AnalyticsResponse,
  Metric,
  MetricKey,
  MetricUnit,
} from "@/lib/analytics/types";
export { ANALYTICS_SUPPRESS_BELOW } from "@/lib/analytics/types";
