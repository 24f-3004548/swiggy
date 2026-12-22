/**
 * Zero-Wait shared contract (issue #8). Worker B owns these definitions.
 *
 * Students reserve an estimated pickup window that fits a class break. Times
 * are ISO 8601 UTC strings; the campus calendar is Asia/Kolkata and `date`
 * query parameters are campus-local YYYY-MM-DD. Money is integer paise and is
 * always computed on the server from catalog prices. Capacity is simulated
 * until restaurant and rider feeds exist, and every slot says so.
 *
 * Routes (account mode only; demo mode stays in the browser fixtures):
 *   GET  /api/zero-wait/slots?hubId&restaurantId&date        → SlotList
 *   POST /api/zero-wait/reservations      ReservationCreate   → Reservation (201)
 *        409 slot_full | slot_expired with `alternatives` (see ReserveConflict)
 *   GET  /api/zero-wait/reservations                         → ReservationList (upcoming first)
 *   GET  /api/zero-wait/reservations/:id                     → Reservation
 *   POST /api/zero-wait/reservations/:id/cancel  ReservationChange → Reservation
 *   POST /api/zero-wait/reservations/:id/respond ReservationResponse → Reservation
 *
 * Status transitions (server-controlled; a student never moves to another
 * window or hub without accepting a proposed change):
 *   reserved → preparing → ready → collected
 *   reserved | preparing → delayed → preparing | ready
 *   reserved | delayed → cancelled (by the student, or on declining a change)
 * Cancelling releases capacity immediately. A reservation whose window ended
 * uncollected stays `ready`; it is never auto-cancelled with a charge.
 */
import type { Quote } from "@/lib/pricing";
import type { CartLine } from "@/lib/marketplace/types";

export const CAMPUS_TIME_ZONE = "Asia/Kolkata";

export type SlotStatus = "open" | "limited" | "full" | "expired";

export type EstimatedWindow = { from: string; to: string };

export type Slot = {
  id: string;
  startsAt: string;
  endsAt: string;
  /** Combined preparation and rider capacity for this restaurant, hub and window. */
  capacity: number;
  remaining: number;
  status: SlotStatus;
  /** An estimate, never a promise. */
  estimatedArrival: EstimatedWindow;
  simulated: true;
};

export type SlotList = { slots: Slot[]; serverTime: string };

export type ReservationStatus = "reserved" | "preparing" | "delayed" | "ready" | "collected" | "cancelled";

export type ReservationHub = { id: string; name: string; location: string; access: string };
export type ReservationRestaurant = { id: string; name: string };
export type ReservationLine = CartLine & { name: string; pricePaise: number };

export type Delay = { minutes: number; reason: string; revisedArrival: EstimatedWindow };

export type Reservation = {
  id: string;
  status: ReservationStatus;
  slot: Slot;
  hub: ReservationHub;
  restaurant: ReservationRestaurant;
  lines: ReservationLine[];
  /** Server-computed from catalog prices. The client never sends prices. */
  totals: Quote;
  delay: Delay | null;
  /** A window change the student must accept or decline. Never applied silently. */
  proposedChange: { slot: Slot; reason: string } | null;
  /** Shown only to the reserving student, from `ready` until collected. */
  pickupCode: string | null;
  createdAt: string;
  cancelledAt: string | null;
  version: number;
  simulated: true;
};

export type ReservationList = { reservations: Reservation[]; serverTime: string };

export type ReservationCreate = {
  slotId: string;
  hubId: string;
  restaurantId: string;
  lines: CartLine[];
  requestId: string;
};

export type ReservationChange = { version: number; requestId: string };
export type ReservationResponse = ReservationChange & { accept: boolean };

/** 409 body for POST /api/zero-wait/reservations when the window cannot be reserved. */
export type ReserveConflict = {
  error: { code: ReserveConflictCode; message: string };
  alternatives: Slot[];
};

export type ReserveConflictCode = "slot_full" | "slot_expired";

/** Error codes these routes return, beyond the shared ones. */
export type ZeroWaitErrorCode =
  | ReserveConflictCode
  | "already_reserved"
  | "restaurant_unavailable"
  | "hub_not_served"
  | "item_unavailable"
  | "unknown_reservation"
  | "not_cancellable"
  | "no_proposed_change"
  | "stale_version";

/** Limits enforced by the server. */
export const ZERO_WAIT_LIMITS = {
  /** A window closes for new reservations this many minutes before it starts. */
  leadMinutes: 20,
  /** Open reservations a student may hold at once. */
  maxActive: 3,
  /** Days ahead a student may reserve. */
  horizonDays: 7,
} as const;
