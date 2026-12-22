/**
 * Realtime invalidation contract (issue #5). Worker B owns these definitions.
 *
 * The database broadcasts small "something changed" signals on private
 * Supabase Realtime channels. A signal carries no data: clients refetch through
 * the authorized API. Polling stays the baseline whenever the socket is down.
 *
 * Topics (private channels; authorized by RLS on realtime.messages):
 *   hub:<hubId>   any signed-in student. Kinds: pools, slots, events.
 *   user:<userId> only that account.     Kinds: checkout, order, reservation, notification.
 *   staff:<hubId> staff/admin with the hub in scope. Kinds: bags.
 *   vendor:<restaurantId> vendors of that restaurant. Kinds: batches, menu.
 *
 * Signals may repeat or arrive out of order; handlers must be idempotent
 * refetches. After (re)subscribing, clients refetch once to recover anything
 * missed while disconnected.
 */

export type InvalidationKind =
  | "pools"
  | "slots"
  | "events"
  | "checkout"
  | "order"
  | "reservation"
  | "notification"
  | "bags"
  | "batches"
  | "menu";

/** The broadcast event name is always "invalidate". */
export const INVALIDATION_EVENT = "invalidate";

export type InvalidationSignal = {
  kind: InvalidationKind;
  /** Optional id of the changed resource (pool, checkout, order, reservation). Never personal data. */
  id: string | null;
  /** Server time of the change, ISO. */
  at: string;
};

export type InvalidationTopic = `hub:${string}` | `user:${string}` | `staff:${string}` | `vendor:${string}`;
