import type { Metric, MetricKey } from "./types";

/** Precise definitions shown with every metric. Computed in public.campus_analytics. */
export const METRIC_DEFINITIONS: Record<MetricKey, Omit<Metric, "value">> = {
  completedPooledOrders: {
    kind: "observed",
    unit: "count",
    definition: "Pooled orders whose last bag was collected in the period. Each pool has at most one order.",
  },
  consolidatedDeliveries: {
    kind: "observed",
    unit: "count",
    definition: "Orders that reached their hub in the period (simulated schedule). One delivery per order, however many bags.",
  },
  averagePoolSize: {
    kind: "observed",
    unit: "participants",
    definition: "Average number of paid participants (bags) per order placed in the period.",
  },
  poolCompletionRate: {
    kind: "observed",
    unit: "percent",
    definition: "Pools created in the period that locked with two or more members, as a share of pools that ended (locked, expired or cancelled).",
  },
  estimatedSavingsPaise: {
    kind: "estimate",
    unit: "paise",
    definition:
      "For orders placed in the period: participants × ₹40 solo delivery minus the pooled delivery charged, from the illustrative fee schedule. Not an operational saving.",
  },
  participatingStudents: {
    kind: "observed",
    unit: "students",
    definition: "Distinct students with a paid bag in an order placed in the period.",
  },
  averageFillSeconds: {
    kind: "observed",
    unit: "seconds",
    definition: "For pools created in the period that locked: average time from creation to the last member joining.",
  },
  foodGuideSearches: {
    kind: "observed",
    unit: "count",
    definition: "Food Guide searches by signed-in students in the period. Retries with the same request ID count once.",
  },
  recommendationActions: {
    kind: "observed",
    unit: "count",
    definition: "Distinct actions on Food Guide results (view, add to cart, review or join a pool), once per search, action and dish.",
  },
  foodGuideActionRate: {
    kind: "observed",
    unit: "percent",
    definition: "Searches in the period followed by at least one recorded action, as a share of all searches.",
  },
  checkoutCompletionRate: {
    kind: "observed",
    unit: "percent",
    definition: "Checkouts opened in the period that became orders, as a share of checkouts that finished (ordered or cancelled).",
  },
  cancellationRate: {
    kind: "observed",
    unit: "percent",
    definition: "Checkouts opened in the period that were cancelled (deadline or everyone withdrew), as a share of finished checkouts.",
  },
};
