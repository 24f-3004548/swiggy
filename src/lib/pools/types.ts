import type { CheckoutStatus } from "@/lib/checkout/types";

/**
 * Round 3 shared pool contract. All timestamps are UTC ISO strings. Money is
 * integer paise. Summaries carry only aggregate counts and the viewer's own
 * membership; no student identities or carts.
 */

export type PoolStatus = "OPEN" | "LOCKED" | "EXPIRED" | "CANCELLED";

export type Pool = {
  id: string;
  restaurantId: string;
  hubId: string;
  status: PoolStatus;
  closesAt: string;
  capacity: number;
  participants: number;
  /** Whether the viewer is currently a member. */
  joined: boolean;
  version: number;
  /** Current per-student delivery estimate. Null when nobody is in the pool or it has ended. */
  deliveryFeePaise: number | null;
  /** Checkout progress once the pool locks. Absent or null before lock. */
  checkoutStatus?: CheckoutStatus | null;
  /** Per-student estimate if the viewer joins. Null unless the viewer can join now. */
  projectedFeePaise: number | null;
  /** True for seeded demo pools whose participants are simulated. Label these as demo, never live. */
  simulated?: boolean;
};

export type PoolCreate = {
  restaurantId: string;
  hubId: string;
  capacity: number;
  durationMinutes: number;
  /** UUID chosen by the client. Reuse it when retrying the same action. */
  requestId: string;
};

export type PoolChange = {
  version: number;
  /** UUID chosen by the client. Reuse it when retrying the same action. */
  requestId: string;
};

export type PulseEvent = {
  id: string;
  restaurantId: string;
  hubId: string;
  participants: number;
  occurredAt: string;
};

export type PoolListResponse = { pools: Pool[]; serverTime: string };
export type PoolResponse = { pool: Pool; serverTime: string };
export type PulseResponse = { events: PulseEvent[] };

export const POOL_MIN_CAPACITY = 2;
export const POOL_MAX_CAPACITY = 8;
export const POOL_DURATIONS_MINUTES = [5, 10, 15] as const;
/** Pulse only reports pools with at least this many participants. */
export const PULSE_MIN_PARTICIPANTS = 3;
