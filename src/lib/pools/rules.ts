/**
 * Pure pool rules shared by the account API and A's browser demo simulation.
 * The database enforces the same rules transactionally for accounts.
 */
import { getDeliveryFeePerStudent, type FeeSchedule } from "@/lib/pricing";
import type { Pool, PoolStatus } from "./types";

export type PoolState = Omit<Pool, "deliveryFeePaise" | "projectedFeePaise">;

/** Status after applying the deadline: two or more lock, smaller pools expire. */
export function settleStatus(
  pool: Pick<PoolState, "status" | "closesAt" | "participants">,
  now: Date,
): PoolStatus {
  if (pool.status !== "OPEN" || Date.parse(pool.closesAt) > now.getTime()) return pool.status;
  return pool.participants >= 2 ? "LOCKED" : "EXPIRED";
}

export type ViewerContext = {
  /** Another OPEN pool at the same hub the viewer belongs to, if any. */
  otherActivePoolId: string | null;
  /** Restaurant of the viewer's private cart at this hub, or null when empty. */
  cartRestaurantId: string | null;
};

/** Whether the viewer could join this pool right now, ignoring version freshness. */
export function canJoin(pool: PoolState, viewer: ViewerContext, now: Date): boolean {
  return (
    settleStatus(pool, now) === "OPEN" &&
    !pool.joined &&
    pool.participants < pool.capacity &&
    viewer.otherActivePoolId === null &&
    (viewer.cartRestaurantId === null || viewer.cartRestaurantId === pool.restaurantId)
  );
}

/**
 * Adds fee estimates. The current fee applies only to live pools with members.
 * The projection is shown only when the viewer can actually join.
 */
export function withFees(pool: PoolState, joinable: boolean, schedule?: FeeSchedule): Pool {
  const live = pool.status === "OPEN" || pool.status === "LOCKED";
  return {
    ...pool,
    deliveryFeePaise:
      live && pool.participants > 0 ? getDeliveryFeePerStudent(pool.participants, schedule) : null,
    projectedFeePaise: joinable ? getDeliveryFeePerStudent(pool.participants + 1, schedule) : null,
  };
}
