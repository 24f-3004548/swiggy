/**
 * Food Circles shared contract (issue #12). Worker B owns these definitions.
 *
 * Circles are optional discovery contexts. No ordering route requires
 * membership. Membership is private: no member lists are returned, and counts
 * include only members who chose `showInCircles`, are null below
 * MIN_VISIBLE_COUNT and are rounded down to the nearest 5 above 20.
 *
 * Routes (account mode; 403 `social_disabled` when the campus flag is off):
 *   GET  /api/circles?hubId               → CircleList (hidden circles last, flagged)
 *   GET  /api/circles/:id?hubId           → CircleDetail
 *   POST /api/circles/:id/join  CircleChange → CircleDetail (idempotent)
 *   POST /api/circles/:id/leave CircleChange → CircleDetail (idempotent)
 *   POST /api/circles/:id/hide  CircleHide   → CircleDetail
 */

export type Circle = {
  id: string;
  name: string;
  description: string;
  /** Privacy-safe; null below 3 visible members. */
  memberCount: number | null;
  joined: boolean;
  hidden: boolean;
};

export type RelatedLink = {
  id: string;
  title: string;
  /** Short context such as "Weeknights after 10 pm". */
  detail: string | null;
  /** ISO time when the item has one (events, pools). */
  startsAt: string | null;
  href: string;
};

export type CircleList = { circles: Circle[] };

/** Related items are public listings at the hub that match the circle's tags. */
export type CircleDetail = {
  circle: Circle;
  related: { pools: RelatedLink[]; routines: RelatedLink[]; events: RelatedLink[] };
};

export type CircleChange = { requestId: string };
/** `hidden: false` shows the circle again. */
export type CircleHide = { hidden: boolean; requestId: string };

export type CircleErrorCode = "unknown_circle" | "social_disabled";
