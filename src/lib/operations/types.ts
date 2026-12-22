/**
 * Campus operations shared contract: roles, admin and ambassador tools
 * (issue #13). Worker B owns these definitions.
 *
 * Roles come only from server-controlled assignments (quad_private.role_assignments),
 * never from user-editable metadata. Each assignment is scoped to a campus, a
 * hub or a restaurant. Money is integer paise; every mutable row has an
 * optimistic `version`; every mutation carries a `requestId` reused on retry.
 * Shared views never include pickup codes, payment references or student
 * identities. Every change appends an audit row in the same transaction.
 *
 * Routes (403 `forbidden` outside the caller's role and scope):
 *   GET   /api/admin/:entity?q&status&sort&dir&page&pageSize → Page<AdminRowMap[entity]>     (admin)
 *   PATCH /api/admin/:entity/:id   AdminPatch[entity]       → AdminRowMap[entity]           (admin)
 *   POST  /api/admin/fee-rules     FeeRuleCreate            → FeeRuleRow (201)              (admin)
 *   POST  /api/admin/incidents     IncidentCreate           → IncidentRow (201)             (admin)
 *   POST  /api/admin/capacity/:id/delay CapacityDelay       → CapacityRow                   (admin, vendor of that restaurant)
 *   GET   /api/admin/audit?entityId&page                    → Page<AuditRow>                (admin)
 *   GET   /api/ambassador/onboarding                        → Onboarding                    (ambassador)
 *   PATCH /api/ambassador/onboarding/:id  TaskUpdate        → OnboardingTask                (ambassador)
 *   POST  /api/ambassador/feedback  FeedbackCreate          → { id } (201)                  (ambassador)
 *   POST  /api/ambassador/escalations EscalationCreate      → IncidentRow (201)             (ambassador)
 *   GET   /api/ambassador/metrics                           → AmbassadorMetrics             (ambassador)
 * `GET /api/session` returns `roles` and `scope` for signed-in accounts.
 */

export type OpsRole = "student" | "admin" | "ambassador" | "staff" | "vendor" | "moderator";

/** What a signed-in operator may touch. The server is the authority. */
export type OpsScope = {
  campusIds: string[];
  hubIds: string[];
  restaurantIds: string[];
};

export const ROLE_LABELS: Record<OpsRole, string> = {
  student: "Student",
  admin: "Campus admin",
  ambassador: "Campus ambassador",
  staff: "Hub staff",
  vendor: "Restaurant vendor",
  moderator: "Moderator",
};

/** Aggregates below this are returned as null. */
export const SUPPRESS_BELOW = 3;

export type Mutation = { requestId: string };
export type Versioned = Mutation & { version: number };

// ── Admin lists ──────────────────────────────────────────────────────────────

export type ListQuery = {
  q?: string;
  status?: string;
  sort?: string;
  dir?: "asc" | "desc";
  page?: number;
  /** 1–100, default 20. */
  pageSize?: number;
  /** Audit only: one entity's history. */
  entityId?: string;
};

export type Page<T> = { items: T[]; total: number; page: number; pageSize: number };

type RowBase = { id: string; version: number; updatedAt: string };

export type CampusRow = RowBase & {
  name: string;
  city: string;
  status: "active" | "onboarding" | "paused";
  hubCount: number;
};

export type HubRow = RowBase & {
  campusId: string;
  campusName: string;
  name: string;
  status: "open" | "paused" | "closed";
  /** Step-free access and seating for collection. */
  accessible: boolean;
  /** Bags the hub can hold per pickup window. */
  bagCapacity: number;
};

/**
 * A restaurant's service area on one campus. `id` is "<campusId>:<restaurantId>".
 * Admins edit status and prep time only for their own campuses; the menu
 * belongs to the vendor (or the home campus admin).
 */
export type RestaurantRow = RowBase & {
  restaurantId: string;
  campusId: string;
  name: string;
  campusName: string;
  status: "live" | "paused" | "offboarded";
  /** Typical preparation minutes on this campus, used for estimates only. */
  prepMinutes: number;
  /** True on the restaurant's home campus (where its menu identity lives). */
  homeCampus: boolean;
};

/** One entry per participant count: 1, 2, 3 and 4+. */
export type FeeSchedulePaise = [number, number, number, number];

/**
 * Fee rules are versioned configuration. Activating a rule never changes a
 * quote a student already confirmed; it applies to new quotes only.
 */
export type FeeRuleRow = RowBase & {
  name: string;
  campusName: string;
  status: "draft" | "active" | "retired";
  schedulePaise: FeeSchedulePaise;
  effectiveFrom: string;
};

export type FlagRow = RowBase & {
  key: string;
  description: string;
  status: "on" | "off";
  /** 0–100, applied per campus. */
  rolloutPercent: number;
  campusName: string;
};

export type CapacityRow = RowBase & {
  hubName: string;
  restaurantName: string;
  /** Local time label such as "12:30–12:45". */
  window: string;
  /** ISO start of the window, for sorting. */
  startsAt: string;
  status: "open" | "full" | "paused" | "delayed";
  prepCapacity: number;
  /** Simulated in the prototype. */
  riderCapacity: number;
  reserved: number;
  delayMinutes: number;
};

export type IncidentRow = RowBase & {
  title: string;
  hubName: string;
  severity: "low" | "medium" | "high";
  status: "open" | "investigating" | "resolved";
  source: "admin" | "ambassador" | "staff" | "vendor";
  createdAt: string;
};

export type AuditEntity =
  | AdminEntity
  | "bag"
  | "vendor_menu"
  | "vendor_order"
  | "onboarding"
  | "report"
  | "role";

export type AuditRow = {
  id: string;
  /** Role label only, never a name or email. */
  actor: string;
  action: string;
  entity: AuditEntity;
  entityId: string;
  before: Record<string, unknown> | null;
  after: Record<string, unknown> | null;
  at: string;
};

export type AdminEntity = "campuses" | "hubs" | "restaurants" | "fee-rules" | "flags" | "capacity" | "incidents";

export type AdminRowMap = {
  campuses: CampusRow;
  hubs: HubRow;
  restaurants: RestaurantRow;
  "fee-rules": FeeRuleRow;
  flags: FlagRow;
  capacity: CapacityRow;
  incidents: IncidentRow;
};

/** Editable fields per entity. Anything else in a PATCH body is rejected. */
export type AdminPatch = {
  campuses: Versioned & Partial<Pick<CampusRow, "name" | "city" | "status">>;
  hubs: Versioned & Partial<Pick<HubRow, "name" | "status" | "accessible" | "bagCapacity">>;
  restaurants: Versioned & Partial<Pick<RestaurantRow, "status" | "prepMinutes">>;
  "fee-rules": Versioned & Partial<Pick<FeeRuleRow, "name" | "status" | "schedulePaise" | "effectiveFrom">>;
  flags: Versioned & Partial<Pick<FlagRow, "status" | "rolloutPercent">>;
  capacity: Versioned & Partial<Pick<CapacityRow, "status" | "prepCapacity" | "riderCapacity">>;
  incidents: Versioned & Partial<Pick<IncidentRow, "status" | "severity">>;
};

export type FeeRuleCreate = Mutation & {
  name: string;
  schedulePaise: FeeSchedulePaise;
  effectiveFrom: string;
  /** Required only when the admin manages several campuses; defaults to their first. */
  campusId?: string;
};
export type IncidentCreate = Mutation & { title: string; hubId: string; severity: IncidentRow["severity"] };
/** Delays every reservation in the window and proposes alternatives where the delay misses the window. */
export type CapacityDelay = Versioned & { minutes: number; reason: string };

/** Known feature flag keys. */
export type FeatureFlagKey = "social_discovery" | "zero_wait" | "routines" | "food_guide_live" | "staff_pickup";

// ── Ambassador ───────────────────────────────────────────────────────────────

export type OnboardingTask = { id: string; label: string; detail: string; done: boolean; version: number };
export type TaskUpdate = Versioned & { done: boolean };

export type Onboarding = {
  campus: { id: string; name: string };
  hubs: { id: string; name: string }[];
  tasks: OnboardingTask[];
};

export type FeedbackCreate = Mutation & {
  hubId: string;
  category: "signage" | "wait" | "accessibility" | "cleanliness" | "other";
  rating: 1 | 2 | 3 | 4 | 5;
  note: string;
};

export type EscalationCreate = Mutation & {
  hubId: string;
  severity: IncidentRow["severity"];
  summary: string;
};

export type AmbassadorMetrics = {
  campusName: string;
  generatedAt: string;
  suppressedBelow: number;
  /** Null when below the suppression threshold. */
  metrics: { key: string; label: string; value: number | null }[];
};

export type OperationsErrorCode = "forbidden" | "unknown_entity" | "stale_version" | "invalid_request";
