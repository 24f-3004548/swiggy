/**
 * Social safety and DineTogether shared contract (issues #10 and #11).
 * Worker B owns these definitions.
 *
 * Errors use `{ error: { code, message } }`. Every mutation carries a client
 * `requestId` (uuid) that is reused on retry. Account mode only. Social routes
 * return 403 `social_disabled` when the campus feature flag `social_discovery`
 * is off; ordering never depends on any social route.
 *
 * People are identified to other students only by an opaque public `socialId`
 * (never the account id) and a "First L." display name. No room numbers,
 * precise locations or inferred sensitive attributes are ever returned.
 *
 * Routes:
 *   GET   /api/social/settings                   → SocialSettings
 *   PATCH /api/social/settings  SocialSettingsPatch → SocialSettings
 *   GET   /api/social/blocks                     → BlockList
 *   POST  /api/social/blocks    BlockCreate      → BlockList (idempotent)
 *   DELETE /api/social/blocks/:socialId          → BlockList
 *   POST  /api/social/reports   ReportCreate     → ReportReceipt (201; idempotent by requestId)
 *   GET   /api/dine-together/events?hubId        → DineEventList
 *   GET   /api/dine-together/events/:id          → DineEventResult
 *   POST  /api/dine-together/events/:id/join  DineChange → DineEventResult. 409 `event_full`.
 *   POST  /api/dine-together/events/:id/leave DineChange → DineEventResult
 * Moderation routes live in src/lib/moderation/types.ts.
 */

/* ----------------------------- Settings ----------------------------- */

/** Everything except `enabled` is opt-in and off by default. */
export type SocialSettings = {
  /** Personal switch. Off hides DineTogether and Circles for me; ordering never depends on it. */
  enabled: boolean;
  /** Others may see me at all (Open Seat, circle counts). Off withdraws every listing at once. */
  discoverable: boolean;
  /** List me as "First L." on Open Seat for meals I join. Effective only while `discoverable`. */
  openSeatVisible: boolean;
  /** Count me in circle member totals. Effective only while `discoverable`. */
  showInCircles: boolean;
  version: number;
};

export type SocialSettingsPatch = Partial<Omit<SocialSettings, "version">> & {
  version: number;
  requestId: string;
};

export const DEFAULT_SOCIAL_SETTINGS: SocialSettings = {
  enabled: true,
  discoverable: false,
  openSeatVisible: false,
  showInCircles: false,
  version: 1,
};

/* ------------------------------ Blocks ------------------------------ */

/** `socialId` is the opaque id shown on Open Seat attendees, never an account id. */
export type BlockedUser = { socialId: string; displayName: string; blockedAt: string };
export type BlockList = { blocks: BlockedUser[] };
export type BlockCreate = { socialId: string; requestId: string };

/* ------------------------------ Reports ----------------------------- */

export type ReportTargetType = "user" | "event" | "circle";
export type ReportCategory = "harassment" | "unsafe" | "spam" | "impersonation" | "other";
export type ReportStatus = "open" | "reviewing" | "resolved";

/** For `user`, targetId is a socialId. The reporter only gets a receipt back. */
export type ReportCreate = {
  targetType: ReportTargetType;
  targetId: string;
  category: ReportCategory;
  details: string;
  requestId: string;
};
export type ReportReceipt = { id: string; status: ReportStatus; createdAt: string };

export const REPORT_DETAILS_MAX = 1000;

/* --------------------------- DineTogether --------------------------- */

/** Only college and club hosts in this release; student hosting stays disabled. */
export type HostKind = "college" | "club" | "student";
export type VenueKind = "cafe" | "dining_hall" | "restaurant" | "outdoor";
export type DineEventStatus = "upcoming" | "full" | "cancelled" | "ended";

/** Only people who opted into Open Seat, as "First L.". Blocked people are omitted both ways. */
export type OpenSeatAttendee = { socialId: string; displayName: string };

export type DineEvent = {
  id: string;
  hubId: string;
  title: string;
  description: string;
  host: { displayName: string; kind: HostKind };
  /** Public venues only. Never room numbers or precise locations. */
  venue: { name: string; kind: VenueKind; area: string; publicVenue: true };
  startsAt: string;
  endsAt: string;
  capacity: number;
  seatsLeft: number;
  status: DineEventStatus;
  joined: boolean;
  /** Null when the event has no Open Seat list. */
  openSeat: { enabled: boolean; attendees: OpenSeatAttendee[] } | null;
  version: number;
};

export type DineEventList = { events: DineEvent[]; serverTime: string };
export type DineEventResult = { event: DineEvent };
export type DineChange = { requestId: string };

/* ------------------------------ Labels ------------------------------ */

/** Counts below this are returned as null. */
export const MIN_VISIBLE_COUNT = 3;

export const HOST_KIND_LABEL: Record<HostKind, string> = {
  college: "College host",
  club: "Club host",
  student: "Student host",
};

export const VENUE_KIND_LABEL: Record<VenueKind, string> = {
  cafe: "Café",
  dining_hall: "Dining hall",
  restaurant: "Restaurant",
  outdoor: "Open-air venue",
};

export const REPORT_CATEGORY_LABEL: Record<ReportCategory, { label: string; hint: string }> = {
  harassment: { label: "Harassment or bullying", hint: "Unwanted contact, threats or insults" },
  unsafe: { label: "Feels unsafe", hint: "A venue, plan or behaviour that worries you" },
  spam: { label: "Spam or scam", hint: "Ads, fake events or requests for money" },
  impersonation: { label: "Impersonation", hint: "Pretending to be a college, club or student" },
  other: { label: "Something else", hint: "Tell us what happened" },
};

export const REPORT_STATUS_LABEL: Record<ReportStatus, string> = {
  open: "Open",
  reviewing: "Reviewing",
  resolved: "Resolved",
};

export const REPORT_TARGET_LABEL: Record<ReportTargetType, string> = {
  user: "Person",
  event: "Meal",
  circle: "Circle",
};

export type SocialErrorCode =
  | "social_disabled"
  /** A moderator restricted this account from joining. */
  | "forbidden"
  | "unknown_event"
  | "event_full"
  | "event_closed"
  | "unknown_person"
  | "cannot_block_self"
  | "unknown_report_target"
  | "stale_version";
