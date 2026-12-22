/**
 * Hub staff pickup verification shared contract (issue #14). Worker B owns
 * these definitions.
 *
 * Staff see only bags for hubs they are assigned to, including bags whose
 * student chose that hub as an alternate. Staff never see a pickup code or a
 * student identity: the student shows the code and staff type it in.
 * Verification outcomes are returned with 200 (not raised) so attempt counts
 * persist. Codes are not stored in plain text; see docs/backend-operations.md.
 *
 * Routes (role `staff` or `admin` with the hub in scope; 403 otherwise):
 *   GET  /api/staff/hubs                          → { hubs: StaffHub[] }
 *   GET  /api/staff/hubs/:hubId/bags              → { items: Bag[]; serverTime }
 *   POST /api/staff/bags/:id/verify   BagVerify   → VerifyResult (200 in every outcome)
 *   POST /api/staff/bags/:id/recover  BagRecover  → Bag. Unlocks and issues the student a new code.
 *   POST /api/staff/bags/:id/collect  Mutation    → Bag. 409 `not_verified` unless verified first.
 *
 * Bag ids are opaque. Reservation bags (Zero-Wait) and pooled-order bags share this queue.
 */

export type StaffHub = { id: string; name: string; campusName: string };

export type BagStatus = "incoming" | "ready" | "collected" | "locked";

/** Never includes the pickup code or the student's identity. */
export type Bag = {
  id: string;
  /** Short and non-identifying, e.g. "Q-104". */
  orderRef: string;
  restaurant: string;
  status: BagStatus;
  attemptsLeft: number;
  /** Set once a code is verified; collection is allowed only then. */
  verified: boolean;
  /** Original hub name when the student chose this hub as an alternate. */
  alternateFrom?: string;
  /** "step_free" or "staff_handoff" when the student asked for help. */
  assistance?: "step_free" | "staff_handoff";
  itemCount: number;
  /** Estimated arrival label for incoming bags. */
  eta?: string;
  kind: "pool" | "reservation";
  version: number;
};

export const MAX_ATTEMPTS = 3;

export type BagVerify = { code: string; requestId: string };
export type BagRecover = { reason: string; requestId: string };
export type BagCollect = { requestId: string };

export type VerifyResult =
  | { ok: true; bag: Bag }
  | { ok: false; code: "wrong_code"; attemptsLeft: number; bag: Bag }
  | { ok: false; code: "locked"; bag: Bag }
  | { ok: false; code: "expired"; bag: Bag };

/** Codes are valid from arrival until this many hours later, then need staff recovery. */
export const PICKUP_CODE_TTL_HOURS = 12;

export type PickupErrorCode = "unknown_bag" | "not_verified" | "pickup_not_ready" | "already_collected" | "forbidden";
