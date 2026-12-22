/**
 * Vendor operations shared contract (issue #15). Worker B owns these definitions.
 *
 * A vendor account is associated with one or more restaurants through a
 * server-controlled role assignment. Vendors see only their restaurants'
 * consolidated batches: item quantities per hub and dispatch window. Never
 * student names, pickup codes, payment references or per-student totals.
 *
 * Routes (role `vendor` with the restaurant in scope; `?restaurantId` selects
 * one when a vendor has several, default the first):
 *   GET   /api/vendor/overview                         → VendorOverview
 *   GET   /api/vendor/menu                             → { items: VendorMenuItem[] }
 *   PATCH /api/vendor/menu/:itemId  MenuAvailability   → VendorMenuItem. Open checkouts re-quote; confirmed amounts never rise.
 *   GET   /api/vendor/orders                           → { batches: VendorBatch[]; serverTime }
 *   PATCH /api/vendor/orders/:id    BatchStatusUpdate  → VendorBatch. Forward-only transitions.
 *   POST  /api/vendor/orders/:id/unavailable  BatchUnavailable → UnavailableResult
 *   GET   /api/vendor/demand                           → VendorDemand
 *
 * Batch transitions: new → accepted → preparing → ready_for_dispatch.
 * Marking an item unavailable on a batch removes it from affected bags and
 * records a simulated refund for each; totals can only decrease. Affected
 * students must acknowledge the change on their order before collection.
 */

export type VendorAlert = { id: string; tone: "info" | "warning"; message: string };

export type VendorOverview = {
  restaurant: { id: string; name: string };
  restaurants: { id: string; name: string }[];
  openBatches: number;
  itemsToPrepare: number;
  nextDispatch: string | null;
  alerts: VendorAlert[];
};

export type VendorMenuItem = { id: string; name: string; pricePaise: number; available: boolean; version: number };
export type MenuAvailability = { available: boolean; version: number; requestId: string };

export type BatchStatus = "new" | "accepted" | "preparing" | "ready_for_dispatch";

/** A consolidated batch for one hub and dispatch window. No student names, codes or payments. */
export type VendorBatch = {
  id: string;
  ref: string;
  kind: "pool" | "reservation";
  hubName: string;
  dispatchWindow: string;
  status: BatchStatus;
  bagCount: number;
  items: { itemId: string; name: string; quantity: number }[];
  /** True while affected students have not yet acknowledged a removed item. */
  requotePending: boolean;
  version: number;
};

export type BatchStatusUpdate = { status: BatchStatus; version: number; requestId: string };
export type BatchUnavailable = { itemId: string; version: number; requestId: string };

export type VendorDemand = {
  generatedAt: string;
  suppressedBelow: number;
  /**
   * Windows starting in the next 3 hours, plus any reserved window in the next 24 hours.
   * Report a delay with POST /api/admin/capacity/:capacityRowId/delay {minutes, reason, version, requestId}.
   */
  windows: {
    id: string;
    /** The capacity row (service window) id for delay reports. */
    capacityRowId: string;
    /** Optimistic version to send with a delay report. */
    version: number;
    delayMinutes: number;
    window: string;
    hubName: string;
    reservedOrders: number | null;
    estimatedPrepMinutes: number;
  }[];
  pooled: { hubName: string; openPools: number | null; pooledItems: number | null }[];
  /** An estimate from typical prep times, not a commitment. */
  workload: { estimatedMinutes: number; basis: string };
};

export type UnavailableResult = { batch: VendorBatch; item: VendorMenuItem; studentsToReconfirm: number | null };

export type VendorErrorCode = "forbidden" | "unknown_batch" | "unknown_item" | "invalid_transition" | "stale_version";
