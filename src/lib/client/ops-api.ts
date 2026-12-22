/**
 * One interface for campus operations in both modes.
 * - `http` calls the proposed REST routes through `request`.
 * - `demo` is a labelled browser simulation in localStorage, scoped by mode,
 *   with role checks, optimistic versions, idempotent request IDs, latency
 *   and opt-in failures. Pickup codes live in a separate map and are never
 *   part of a returned bag.
 * Account mode uses http and falls back to the simulation only when the
 * server can't serve accounts (503 accounts_unavailable) or the route is
 * missing, so callers can show a "Simulated" label.
 */
import { DEMO_ITEMS } from "@/lib/marketplace/demo-catalog";
import { ApiError, request } from "./api";
import {
  MAX_ATTEMPTS,
  ROLE_LABELS,
  SUPPRESS_BELOW,
  type AdminEntity,
  type AdminPatch,
  type AdminRowMap,
  type AmbassadorMetrics,
  type AuditRow,
  type Bag,
  type BagCollect,
  type BagRecover,
  type BagVerify,
  type BatchStatus,
  type BatchStatusUpdate,
  type BatchUnavailable,
  type CapacityDelay,
  type CapacityRow,
  type EscalationCreate,
  type FeeRuleCreate,
  type FeeRuleRow,
  type FeedbackCreate,
  type IncidentCreate,
  type IncidentRow,
  type ListQuery,
  type MenuAvailability,
  type Onboarding,
  type OnboardingTask,
  type OpsRole,
  type Page,
  type StaffHub,
  type TaskUpdate,
  type UnavailableResult,
  type VendorBatch,
  type VendorDemand,
  type VendorMenuItem,
  type VendorOverview,
  type VerifyResult,
} from "./ops-types";

/** Selects one of a vendor's restaurants; null means the server default (the first). */
type Rid = string | null;

export type OpsAdapter = {
  kind: "http" | "demo";
  admin: {
    list: <E extends AdminEntity>(entity: E, query: ListQuery) => Promise<Page<AdminRowMap[E]>>;
    update: <E extends AdminEntity>(entity: E, id: string, patch: AdminPatch[E]) => Promise<AdminRowMap[E]>;
    createFeeRule: (body: FeeRuleCreate) => Promise<FeeRuleRow>;
    createIncident: (body: IncidentCreate) => Promise<IncidentRow>;
    delay: (id: string, body: CapacityDelay) => Promise<CapacityRow>;
    audit: (query: ListQuery) => Promise<Page<AuditRow>>;
  };
  ambassador: {
    onboarding: () => Promise<Onboarding>;
    setTask: (id: string, body: TaskUpdate) => Promise<OnboardingTask>;
    feedback: (body: FeedbackCreate) => Promise<{ id: string }>;
    escalate: (body: EscalationCreate) => Promise<IncidentRow>;
    metrics: () => Promise<AmbassadorMetrics>;
  };
  staff: {
    hubs: () => Promise<{ hubs: StaffHub[] }>;
    bags: (hubId: string) => Promise<{ items: Bag[]; serverTime: string }>;
    /** 200 for every outcome. */
    verify: (bagId: string, body: BagVerify) => Promise<VerifyResult>;
    recover: (bagId: string, body: BagRecover) => Promise<Bag>;
    collect: (bagId: string, body: BagCollect) => Promise<Bag>;
  };
  vendor: {
    overview: (rid: Rid) => Promise<VendorOverview>;
    menu: (rid: Rid) => Promise<{ items: VendorMenuItem[] }>;
    setAvailability: (rid: Rid, itemId: string, body: MenuAvailability) => Promise<VendorMenuItem>;
    orders: (rid: Rid) => Promise<{ batches: VendorBatch[]; serverTime: string }>;
    setStatus: (rid: Rid, id: string, body: BatchStatusUpdate) => Promise<VendorBatch>;
    demand: (rid: Rid) => Promise<VendorDemand>;
    unavailable: (rid: Rid, orderId: string, body: BatchUnavailable) => Promise<UnavailableResult>;
  };
  /** Demo only: the code a simulated student would read out. Never available over http. */
  demoHandoffCode?: (bagId: string) => string | null;
};

// ── HTTP ─────────────────────────────────────────────────────────────────────

const enc = encodeURIComponent;

function qs(query: ListQuery) {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query)) {
    if (value !== undefined && value !== "") params.set(key, String(value));
  }
  const s = params.toString();
  return s ? `?${s}` : "";
}

export const httpOpsAdapter: OpsAdapter = {
  kind: "http",
  admin: {
    list: (entity, query) => request(`/api/admin/${entity}${qs(query)}`),
    update: (entity, id, patch) => request(`/api/admin/${entity}/${enc(id)}`, { method: "PATCH", json: patch }),
    createFeeRule: (body) => request("/api/admin/fee-rules", { method: "POST", json: body }),
    createIncident: (body) => request("/api/admin/incidents", { method: "POST", json: body }),
    delay: (id, body) => request(`/api/admin/capacity/${enc(id)}/delay`, { method: "POST", json: body }),
    audit: (query) => request(`/api/admin/audit${qs(query)}`),
  },
  ambassador: {
    onboarding: () => request("/api/ambassador/onboarding"),
    setTask: (id, body) => request(`/api/ambassador/onboarding/${enc(id)}`, { method: "PATCH", json: body }),
    feedback: (body) => request("/api/ambassador/feedback", { method: "POST", json: body }),
    escalate: (body) => request("/api/ambassador/escalations", { method: "POST", json: body }),
    metrics: () => request("/api/ambassador/metrics"),
  },
  staff: {
    hubs: () => request("/api/staff/hubs"),
    bags: (hubId) => request(`/api/staff/hubs/${enc(hubId)}/bags`),
    verify: (bagId, body) => request(`/api/staff/bags/${enc(bagId)}/verify`, { method: "POST", json: body }),
    recover: (bagId, body) => request(`/api/staff/bags/${enc(bagId)}/recover`, { method: "POST", json: body }),
    collect: (bagId, body) => request(`/api/staff/bags/${enc(bagId)}/collect`, { method: "POST", json: body }),
  },
  vendor: {
    overview: (rid) => request(`/api/vendor/overview${forRestaurant(rid)}`),
    menu: (rid) => request(`/api/vendor/menu${forRestaurant(rid)}`),
    setAvailability: (rid, itemId, body) =>
      request(`/api/vendor/menu/${enc(itemId)}${forRestaurant(rid)}`, { method: "PATCH", json: body }),
    orders: (rid) => request(`/api/vendor/orders${forRestaurant(rid)}`),
    setStatus: (rid, id, body) => request(`/api/vendor/orders/${enc(id)}${forRestaurant(rid)}`, { method: "PATCH", json: body }),
    demand: (rid) => request(`/api/vendor/demand${forRestaurant(rid)}`),
    unavailable: (rid, orderId, body) =>
      request(`/api/vendor/orders/${enc(orderId)}/unavailable${forRestaurant(rid)}`, { method: "POST", json: body }),
  },
};

function forRestaurant(rid: Rid) {
  return rid ? `?restaurantId=${enc(rid)}` : "";
}

// ── Demo store ───────────────────────────────────────────────────────────────

export const OPS_DEMO_PREFIX = "quad:ops-demo:";
/** Optional test hook: `{ "fail": n, "conflict": n }` makes the next n calls fail or conflict. */
export const OPS_DEMO_CHAOS_KEY = "quad:ops-demo-chaos";
export const OPS_DEMO_EVENT = "quad:ops-demo-change";

type AdminTables = { [E in AdminEntity]: AdminRowMap[E][] };

type DemoState = {
  v: 3;
  seededAt: string;
  admin: AdminTables;
  audit: AuditRow[];
  onboarding: OnboardingTask[];
  feedbackCount: number;
  bags: Record<string, Bag[]>;
  /** bagId → code. Kept apart from bags so a bag object never carries it. */
  codes: Record<string, string>;
  /** Bags whose code has passed its expiry and needs staff recovery. */
  expired: string[];
  menus: Record<string, VendorMenuItem[]>;
  batches: Record<string, VendorBatch[]>;
  /** requestId → serialized result, so a retry replays instead of repeating. */
  requests: Record<string, unknown>;
};

const CAMPUS = { id: "quad-demo-campus", name: "Quad Demo Campus" };
const HUBS = [
  { id: "gate-2", name: "Gate 2" },
  { id: "hostel-b", name: "Hostel B Lobby" },
];
export const DEMO_VENDOR_RESTAURANTS = [
  { id: "midnight-biryani", name: "Midnight Biryani" },
  { id: "campus-dosa-co", name: "Campus Dosa Co." },
];

function seed(now: number): DemoState {
  const at = (minutesAgo: number) => new Date(now - minutesAgo * 60_000).toISOString();
  const row = <T,>(r: T, minutesAgo = 600) => ({ ...r, version: 1, updatedAt: at(minutesAgo) });
  const menuFor = (rid: string) =>
    DEMO_ITEMS.filter((i) => i.restaurantId === rid).map((i) => ({
      id: i.id,
      name: i.name,
      pricePaise: i.pricePaise,
      available: true,
      version: 1,
    }));
  const menus = Object.fromEntries(DEMO_VENDOR_RESTAURANTS.map((r) => [r.id, menuFor(r.id)]));
  const line = (rid: string, index: number, quantity: number) => {
    const m = menus[rid][index] ?? menus[rid][0];
    return { itemId: m.id, name: m.name, quantity };
  };
  const startsAt = (minutesAhead: number) => new Date(now + minutesAhead * 60_000).toISOString();
  const bag = (b: Omit<Bag, "version" | "kind"> & { kind?: Bag["kind"] }): Bag => ({ kind: "pool", version: 1, ...b });
  return {
    v: 3,
    seededAt: at(0),
    admin: {
      campuses: [
        row({ id: CAMPUS.id, name: CAMPUS.name, city: "Bengaluru", status: "active" as const, hubCount: 2 }),
        row({ id: "north-campus", name: "North Campus Annex", city: "Bengaluru", status: "onboarding" as const, hubCount: 0 }),
      ],
      hubs: [
        row({ id: "gate-2", campusId: CAMPUS.id, campusName: CAMPUS.name, name: "Gate 2", status: "open" as const, accessible: true, bagCapacity: 60 }),
        row({ id: "hostel-b", campusId: CAMPUS.id, campusName: CAMPUS.name, name: "Hostel B Lobby", status: "open" as const, accessible: false, bagCapacity: 30 }),
        row({ id: "library-steps", campusId: CAMPUS.id, campusName: CAMPUS.name, name: "Library Steps", status: "paused" as const, accessible: true, bagCapacity: 20 }),
      ],
      restaurants: [
        row({ id: `${CAMPUS.id}:midnight-biryani`, restaurantId: "midnight-biryani", campusId: CAMPUS.id, homeCampus: true, name: "Midnight Biryani", campusName: CAMPUS.name, status: "live" as const, prepMinutes: 22 }),
        row({ id: `${CAMPUS.id}:campus-dosa-co`, restaurantId: "campus-dosa-co", campusId: CAMPUS.id, homeCampus: true, name: "Campus Dosa Co.", campusName: CAMPUS.name, status: "live" as const, prepMinutes: 14 }),
        row({ id: `${CAMPUS.id}:night-owl-rolls`, restaurantId: "night-owl-rolls", campusId: CAMPUS.id, homeCampus: true, name: "Night Owl Rolls", campusName: CAMPUS.name, status: "live" as const, prepMinutes: 12 }),
        row({ id: `${CAMPUS.id}:green-tiffin`, restaurantId: "green-tiffin", campusId: CAMPUS.id, homeCampus: true, name: "Green Tiffin", campusName: CAMPUS.name, status: "paused" as const, prepMinutes: 10 }),
        row({ id: `${CAMPUS.id}:momo-junction`, restaurantId: "momo-junction", campusId: CAMPUS.id, homeCampus: true, name: "Momo Junction", campusName: CAMPUS.name, status: "live" as const, prepMinutes: 16 }),
        row({ id: `${CAMPUS.id}:tapri-chai-corner`, restaurantId: "tapri-chai-corner", campusId: CAMPUS.id, homeCampus: true, name: "Tapri Chai Corner", campusName: CAMPUS.name, status: "live" as const, prepMinutes: 6 }),
        row({ id: `${CAMPUS.id}:sweet-tooth`, restaurantId: "sweet-tooth", campusId: CAMPUS.id, homeCampus: true, name: "Sweet Tooth", campusName: CAMPUS.name, status: "live" as const, prepMinutes: 5 }),
        row({ id: `${CAMPUS.id}:desi-thali-house`, restaurantId: "desi-thali-house", campusId: CAMPUS.id, homeCampus: true, name: "Desi Thali House", campusName: CAMPUS.name, status: "offboarded" as const, prepMinutes: 20 }),
      ],
      "fee-rules": [
        row({ id: `${CAMPUS.id}:fee-default`, restaurantId: "fee-default", campusId: CAMPUS.id, homeCampus: true, name: "Default pooled ladder", campusName: CAMPUS.name, status: "active" as const, schedulePaise: [4000, 2000, 1000, 0] as [number, number, number, number], effectiveFrom: at(60 * 24 * 30) }),
        row({ id: `${CAMPUS.id}:fee-exam-week`, restaurantId: "fee-exam-week", campusId: CAMPUS.id, homeCampus: true, name: "Exam week trial", campusName: CAMPUS.name, status: "draft" as const, schedulePaise: [3000, 1500, 500, 0] as [number, number, number, number], effectiveFrom: at(-60 * 24 * 7) }),
      ],
      flags: [
        row({ id: "food-guide", key: "food_guide", description: "Food Guide search and suggestions", status: "on" as const, rolloutPercent: 100, campusName: CAMPUS.name }),
        row({ id: "zero-wait", key: "zero_wait", description: "Scheduled Zero-Wait windows", status: "on" as const, rolloutPercent: 50, campusName: CAMPUS.name }),
        row({ id: "dine-together", key: "dine_together", description: "DineTogether meetups", status: "off" as const, rolloutPercent: 0, campusName: CAMPUS.name }),
        row({ id: "open-seat", key: "open_seat", description: "Open Seat signals", status: "off" as const, rolloutPercent: 0, campusName: CAMPUS.name }),
        row({ id: "pulse", key: "pulse", description: "Anonymous hub activity feed", status: "on" as const, rolloutPercent: 100, campusName: CAMPUS.name }),
      ],
      capacity: [
        row({ id: "cap-1", hubName: "Gate 2", restaurantName: "Midnight Biryani", window: "12:30–12:45", startsAt: startsAt(45), status: "open" as const, prepCapacity: 24, riderCapacity: 3, reserved: 14, delayMinutes: 0 }),
        row({ id: "cap-2", hubName: "Gate 2", restaurantName: "Midnight Biryani", window: "13:15–13:30", startsAt: startsAt(90), status: "full" as const, prepCapacity: 18, riderCapacity: 2, reserved: 18, delayMinutes: 0 }),
        row({ id: "cap-3", hubName: "Gate 2", restaurantName: "Campus Dosa Co.", window: "08:30–08:45", startsAt: startsAt(-210), status: "open" as const, prepCapacity: 30, riderCapacity: 2, reserved: 9, delayMinutes: 0 }),
        row({ id: "cap-4", hubName: "Hostel B Lobby", restaurantName: "Night Owl Rolls", window: "22:00–22:15", startsAt: startsAt(600), status: "paused" as const, prepCapacity: 16, riderCapacity: 1, reserved: 0, delayMinutes: 0 }),
      ],
      incidents: [
        row({ id: "inc-1", title: "Hub shelf overflow at lunch", hubName: "Gate 2", severity: "medium" as const, status: "investigating" as const, source: "staff" as const, createdAt: at(90) }, 60),
        row({ id: "inc-2", title: "Signage missing at hostel entrance", hubName: "Hostel B Lobby", severity: "low" as const, status: "open" as const, source: "ambassador" as const, createdAt: at(300) }, 300),
      ],
    },
    audit: [],
    onboarding: [
      { id: "task-hubs", label: "Walk each pickup hub", detail: "Check shelving, lighting and step-free access.", done: true, version: 1 },
      { id: "task-signage", label: "Place hub signage", detail: "Put up the printed hub sign and QR card.", done: false, version: 1 },
      { id: "task-staff", label: "Meet hub staff", detail: "Confirm shift timings and the escalation contact.", done: false, version: 1 },
      { id: "task-session", label: "Run a student info session", detail: "Explain pools, pickup codes and privacy.", done: false, version: 1 },
    ],
    feedbackCount: 0,
    bags: {
      "gate-2": [
        bag({ id: "bag-101", orderRef: "Q-101", restaurant: "Midnight Biryani", status: "ready", attemptsLeft: 3, verified: false, itemCount: 2 }),
        bag({ id: "bag-102", orderRef: "Q-102", restaurant: "Campus Dosa Co.", status: "ready", attemptsLeft: 3, verified: false, itemCount: 1, alternateFrom: "Hostel B Lobby" }),
        bag({ id: "bag-103", orderRef: "Q-103", restaurant: "Night Owl Rolls", status: "ready", attemptsLeft: 1, verified: false, itemCount: 3 }),
        bag({ id: "bag-104", orderRef: "Q-104", restaurant: "Momo Junction", status: "locked", attemptsLeft: 0, verified: false, itemCount: 2 }),
        bag({ id: "bag-105", orderRef: "Q-105", restaurant: "Green Tiffin", status: "incoming", attemptsLeft: 3, verified: false, itemCount: 1, eta: "about 10 min" }),
        bag({ id: "bag-106", orderRef: "Q-106", restaurant: "Tapri Chai Corner", status: "incoming", attemptsLeft: 3, verified: false, itemCount: 4, eta: "about 20 min" }),
        bag({ id: "bag-107", orderRef: "Q-107", restaurant: "Midnight Biryani", status: "ready", attemptsLeft: 3, verified: false, itemCount: 2, kind: "reservation", assistance: "step_free" }),
        bag({ id: "bag-099", orderRef: "Q-099", restaurant: "Sweet Tooth", status: "collected", attemptsLeft: 3, verified: true, itemCount: 1 }),
      ],
      "hostel-b": [
        bag({ id: "bag-201", orderRef: "Q-201", restaurant: "Sweet Tooth", status: "ready", attemptsLeft: 3, verified: false, itemCount: 2 }),
        bag({ id: "bag-202", orderRef: "Q-202", restaurant: "Night Owl Rolls", status: "incoming", attemptsLeft: 3, verified: false, itemCount: 1, eta: "about 15 min" }),
      ],
    },
    codes: { "bag-101": "4821", "bag-102": "7350", "bag-103": "1946", "bag-104": "5512", "bag-105": "3307", "bag-106": "8164", "bag-099": "2290", "bag-201": "6024", "bag-202": "9418", "bag-107": "6631" },
    expired: ["bag-107"],
    menus,
    batches: {
      "midnight-biryani": [
        { id: "batch-1", ref: "B-12", kind: "pool", hubName: "Gate 2", dispatchWindow: "12:30–12:45", status: "new", bagCount: 6, items: [line("midnight-biryani", 0, 5), line("midnight-biryani", 1, 3)], requotePending: false, version: 1 },
        { id: "batch-2", ref: "B-13", kind: "reservation", hubName: "Hostel B Lobby", dispatchWindow: "13:00–13:15", status: "accepted", bagCount: 4, items: [line("midnight-biryani", 1, 4)], requotePending: false, version: 1 },
        { id: "batch-3", ref: "B-11", kind: "pool", hubName: "Gate 2", dispatchWindow: "12:00–12:15", status: "preparing", bagCount: 3, items: [line("midnight-biryani", 0, 3)], requotePending: false, version: 1 },
      ],
      "campus-dosa-co": [
        { id: "batch-21", ref: "D-04", kind: "reservation", hubName: "Gate 2", dispatchWindow: "08:30–08:45", status: "new", bagCount: 5, items: [line("campus-dosa-co", 0, 4), line("campus-dosa-co", 1, 2)], requotePending: false, version: 1 },
      ],
    },
    requests: {},
  };
}

function storageKey(scope: string) {
  return `${OPS_DEMO_PREFIX}${scope}`;
}

function readState(scope: string): DemoState {
  try {
    const raw = window.localStorage.getItem(storageKey(scope));
    if (raw) {
      const parsed = JSON.parse(raw) as DemoState;
      if (parsed && parsed.v === 3 && parsed.admin && parsed.bags) return parsed;
    }
  } catch {
    // Blocked or corrupt storage: start from the seed.
  }
  return seed(Date.now());
}

function writeState(scope: string, state: DemoState) {
  try {
    window.localStorage.setItem(storageKey(scope), JSON.stringify(state));
  } catch {
    // Storage full or blocked; the in-memory result still returns.
  }
  window.dispatchEvent(new Event(OPS_DEMO_EVENT));
}

function takeChaos(kind: "fail" | "conflict"): boolean {
  try {
    const raw = window.localStorage.getItem(OPS_DEMO_CHAOS_KEY);
    if (!raw) return false;
    const chaos = JSON.parse(raw) as Record<string, number>;
    if (!chaos[kind] || chaos[kind] <= 0) return false;
    chaos[kind] -= 1;
    window.localStorage.setItem(OPS_DEMO_CHAOS_KEY, JSON.stringify(chaos));
    return true;
  } catch {
    return false;
  }
}

const delay = () => new Promise((r) => setTimeout(r, 180 + Math.random() * 220));

const forbidden = () =>
  new ApiError(403, "forbidden", "Your role can't use this tool. Ask a campus admin if you need access.");
const stale = () => new ApiError(409, "stale_version", "This changed since you opened it. Review the latest.");
const notFound = () => new ApiError(404, "not_found", "That record no longer exists.");
const invalid = (message: string) => new ApiError(422, "invalid", message);

function suppress(n: number) {
  return n < SUPPRESS_BELOW ? null : n;
}

function matches(row: Record<string, unknown>, q: string) {
  const needle = q.trim().toLowerCase();
  if (!needle) return true;
  return Object.values(row).some((v) => typeof v === "string" && v.toLowerCase().includes(needle));
}

function paginate<T>(rows: T[], query: ListQuery): Page<T> {
  const pageSize = Math.min(Math.max(query.pageSize ?? 10, 1), 100);
  const total = rows.length;
  const lastPage = Math.max(1, Math.ceil(total / pageSize));
  const page = Math.min(Math.max(query.page ?? 1, 1), lastPage);
  return { items: rows.slice((page - 1) * pageSize, page * pageSize), total, page, pageSize };
}

function sortRows<T>(rows: T[], sort: string | undefined, dir: "asc" | "desc" = "asc") {
  if (!sort) return rows;
  const sign = dir === "desc" ? -1 : 1;
  return [...rows].sort((a, b) => {
    const x = (a as Record<string, unknown>)[sort];
    const y = (b as Record<string, unknown>)[sort];
    if (typeof x === "number" && typeof y === "number") return (x - y) * sign;
    if (typeof x === "boolean" && typeof y === "boolean") return (Number(x) - Number(y)) * sign;
    return String(x ?? "").localeCompare(String(y ?? "")) * sign;
  });
}

function strip<T extends object>(value: T): Record<string, unknown> {
  const { version: _v, updatedAt: _u, ...rest } = value as Record<string, unknown>;
  void _v;
  void _u;
  return rest;
}

/** Only the fields an operator may change, per entity. */
export const ADMIN_EDITABLE: Record<AdminEntity, string[]> = {
  campuses: ["name", "city", "status"],
  hubs: ["name", "status", "accessible", "bagCapacity"],
  restaurants: ["status", "prepMinutes"],
  "fee-rules": ["name", "status", "schedulePaise", "effectiveFrom"],
  flags: ["status", "rolloutPercent"],
  capacity: ["status", "prepCapacity", "riderCapacity"],
  incidents: ["status", "severity"],
};

function validatePatch(entity: AdminEntity, patch: Record<string, unknown>) {
  for (const key of ["bagCapacity", "prepMinutes", "prepCapacity", "riderCapacity"]) {
    if (key in patch) {
      const n = patch[key];
      if (typeof n !== "number" || !Number.isSafeInteger(n) || n < 0 || n > 1000) {
        throw invalid("Enter a whole number between 0 and 1000.");
      }
    }
  }
  if ("rolloutPercent" in patch) {
    const n = patch.rolloutPercent;
    if (typeof n !== "number" || !Number.isInteger(n) || n < 0 || n > 100) throw invalid("Rollout must be 0–100%.");
  }
  if ("name" in patch && (typeof patch.name !== "string" || !patch.name.trim())) throw invalid("Enter a name.");
  if (entity === "fee-rules" && "schedulePaise" in patch) validateSchedule(patch.schedulePaise);
}

function validateSchedule(schedule: unknown) {
  if (
    !Array.isArray(schedule) ||
    schedule.length !== 4 ||
    schedule.some((n) => typeof n !== "number" || !Number.isSafeInteger(n) || n < 0 || n > 100_000)
  ) {
    throw invalid("Enter four fees in whole rupees.");
  }
  for (let i = 1; i < 4; i++) {
    if (schedule[i] > schedule[i - 1]) throw invalid("Fees can't rise as more students join.");
  }
}

export type DemoOpsOptions = {
  /** Mode-scoped storage key suffix, e.g. "demo" or "sim:<userId>". */
  scope: string;
  /** Roles the simulated caller holds: the demo role, or the account's roles. */
  roles: () => OpsRole[];
};

export function createDemoOpsAdapter({ scope, roles: held }: DemoOpsOptions): OpsAdapter {
  let acting: OpsRole = "student";
  const allow = (...roles: OpsRole[]) => {
    const match = roles.find((r) => held().includes(r));
    if (!match) throw forbidden();
    acting = match;
  };
  const actor = () => ROLE_LABELS[acting];

  /** Wraps a call: latency, role check, opt-in failure, then the body against a fresh state. */
  async function run<T>(roles: OpsRole[], body: (state: DemoState) => T, write = false, requestId?: string): Promise<T> {
    await delay();
    allow(...roles);
    if (takeChaos("fail")) throw new ApiError(500, "server_error", "Couldn't reach operations. Try again.");
    const state = readState(scope);
    if (requestId && requestId in state.requests) return structuredClone(state.requests[requestId]) as T;
    const result = body(state);
    if (write) {
      if (requestId) state.requests[requestId] = structuredClone(result);
      writeState(scope, state);
    }
    return structuredClone(result);
  }

  function checkVersion(state: DemoState, current: { version: number }, version: number) {
    if (takeChaos("conflict")) {
      // Simulate another operator saving first.
      current.version += 1;
      writeState(scope, state);
      throw stale();
    }
    if (current.version !== version) throw stale();
  }

  function audit(state: DemoState, entry: Omit<AuditRow, "id" | "at" | "actor">) {
    state.audit.unshift({ ...entry, id: `audit-${crypto.randomUUID()}`, actor: actor(), at: new Date().toISOString() });
    state.audit = state.audit.slice(0, 500);
  }

  function findBag(state: DemoState, bagId: string) {
    for (const [hubId, bags] of Object.entries(state.bags)) {
      const bag = bags.find((b) => b.id === bagId);
      if (bag) {
        if (!STAFF_HUBS.includes(hubId)) throw forbidden();
        return bag;
      }
    }
    throw new ApiError(404, "unknown_bag", "That bag isn't at your hubs.");
  }

  function vendorRid(rid: Rid) {
    const id = rid ?? DEMO_VENDOR_RESTAURANTS[0].id;
    if (!DEMO_VENDOR_RESTAURANTS.some((r) => r.id === id)) throw forbidden();
    return id;
  }

  function newIncident(state: DemoState, input: { title: string; hubName: string; severity: IncidentRow["severity"]; source: IncidentRow["source"] }) {
    const now = new Date().toISOString();
    const created: IncidentRow = { id: `inc-${crypto.randomUUID().slice(0, 8)}`, ...input, status: "open", createdAt: now, version: 1, updatedAt: now };
    state.admin.incidents.unshift(created);
    return created;
  }

  const STAFF_HUBS = ["gate-2", "hostel-b"];
  const STAFF: OpsRole[] = ["staff", "admin"];

  const adapter: OpsAdapter = {
    kind: "demo",
    admin: {
      list: (entity, query) =>
        run(["admin"], (state) => {
          const rows = (state.admin[entity] as AdminRowMap[typeof entity][]).filter(
            (r) => (!query.status || (r as { status?: string }).status === query.status) && matches(r, query.q ?? ""),
          );
          return paginate(sortRows(rows, query.sort, query.dir), query);
        }),
      update: (entity, id, patch) =>
        run(
          ["admin"],
          (state) => {
            const table = state.admin[entity] as AdminRowMap[typeof entity][];
            const index = table.findIndex((r) => r.id === id);
            if (index < 0) throw notFound();
            const current = table[index];
            const changes: Record<string, unknown> = {};
            for (const [key, value] of Object.entries(patch)) {
              if (key === "version" || key === "requestId") continue;
              if (!ADMIN_EDITABLE[entity].includes(key)) throw new ApiError(400, "invalid_request", "That field can't be changed.");
              changes[key] = value;
            }
            checkVersion(state, current, patch.version);
            validatePatch(entity, changes);
            const before: Record<string, unknown> = {};
            for (const key of Object.keys(changes)) before[key] = (current as Record<string, unknown>)[key];
            const next = { ...current, ...changes, version: current.version + 1, updatedAt: new Date().toISOString() };
            table[index] = next;
            audit(state, { action: "update", entity, entityId: id, before, after: changes });
            return next;
          },
          true,
          patch.requestId,
        ),
      createFeeRule: (body) =>
        run(
          ["admin"],
          (state) => {
            if (!body.name.trim()) throw invalid("Enter a name.");
            validateSchedule(body.schedulePaise);
            const created: FeeRuleRow = {
              id: `fee-${crypto.randomUUID().slice(0, 8)}`,
              name: body.name.trim(),
              campusName: CAMPUS.name,
              status: "draft",
              schedulePaise: body.schedulePaise,
              effectiveFrom: body.effectiveFrom,
              version: 1,
              updatedAt: new Date().toISOString(),
            };
            state.admin["fee-rules"].unshift(created);
            audit(state, { action: "create", entity: "fee-rules", entityId: created.id, before: null, after: strip(created) });
            return created;
          },
          true,
          body.requestId,
        ),
      createIncident: (body) =>
        run(
          ["admin"],
          (state) => {
            if (!body.title.trim()) throw invalid("Describe the incident.");
            const hub = state.admin.hubs.find((h) => h.id === body.hubId);
            if (!hub) throw invalid("Choose a hub.");
            const created = newIncident(state, { title: body.title.trim(), hubName: hub.name, severity: body.severity, source: "admin" });
            audit(state, { action: "create", entity: "incidents", entityId: created.id, before: null, after: strip(created) });
            return created;
          },
          true,
          body.requestId,
        ),
      delay: (id, body) =>
        run(
          ["admin", "vendor"],
          (state) => {
            const row = state.admin.capacity.find((r) => r.id === id);
            if (!row) throw notFound();
            if (acting === "vendor" && !DEMO_VENDOR_RESTAURANTS.some((r) => r.name === row.restaurantName)) throw forbidden();
            checkVersion(state, row, body.version);
            if (!Number.isInteger(body.minutes) || body.minutes < 5 || body.minutes > 120) throw invalid("Enter a delay of 5 to 120 minutes.");
            if (body.reason.trim().length < 5) throw invalid("Give a short reason students will see.");
            const before = { status: row.status, delayMinutes: row.delayMinutes };
            row.status = "delayed";
            row.delayMinutes = body.minutes;
            row.version += 1;
            row.updatedAt = new Date().toISOString();
            audit(state, { action: "delay", entity: "capacity", entityId: id, before, after: { status: "delayed", delayMinutes: body.minutes } });
            return row;
          },
          true,
          body.requestId,
        ),
      audit: (query) =>
        run(["admin"], (state) => {
          const rows = state.audit.filter(
            (r) =>
              (!query.status || r.entity === query.status) &&
              (!query.entityId || r.entityId === query.entityId) &&
              matches({ action: r.action, entity: r.entity, entityId: r.entityId, actor: r.actor }, query.q ?? ""),
          );
          return paginate(sortRows(rows, query.sort ?? "at", query.sort ? query.dir : "desc"), query);
        }),
    },
    ambassador: {
      onboarding: () => run(["ambassador"], (state) => ({ campus: CAMPUS, hubs: HUBS, tasks: state.onboarding })),
      setTask: (id, body) =>
        run(
          ["ambassador"],
          (state) => {
            const task = state.onboarding.find((t) => t.id === id);
            if (!task) throw notFound();
            checkVersion(state, task, body.version);
            const before = { done: task.done };
            task.done = body.done;
            task.version += 1;
            audit(state, { action: "update", entity: "onboarding", entityId: id, before, after: { done: body.done } });
            return task;
          },
          true,
          body.requestId,
        ),
      feedback: (body) =>
        run(
          ["ambassador"],
          (state) => {
            if (!HUBS.some((h) => h.id === body.hubId)) throw forbidden();
            if (body.note.length > 500) throw invalid("Keep feedback under 500 characters.");
            state.feedbackCount += 1;
            return { id: `fb-${crypto.randomUUID().slice(0, 8)}` };
          },
          true,
          body.requestId,
        ),
      escalate: (body) =>
        run(
          ["ambassador"],
          (state) => {
            const hub = HUBS.find((h) => h.id === body.hubId);
            if (!hub) throw forbidden();
            if (body.summary.trim().length < 10) throw invalid("Describe the issue in at least 10 characters.");
            const incident = newIncident(state, { title: body.summary.trim().slice(0, 120), hubName: hub.name, severity: body.severity, source: "ambassador" });
            audit(state, { action: "escalate", entity: "incidents", entityId: incident.id, before: null, after: strip(incident) });
            return incident;
          },
          true,
          body.requestId,
        ),
      metrics: () =>
        run(["ambassador"], (state) => {
          const collected = Object.values(state.bags).flat().filter((b) => b.status === "collected").length;
          return {
            campusName: CAMPUS.name,
            generatedAt: new Date().toISOString(),
            suppressedBelow: SUPPRESS_BELOW,
            metrics: [
              { key: "activeHubs", label: "Open pickup hubs", value: suppress(state.admin.hubs.filter((h) => h.status === "open").length) },
              { key: "pooledOrders", label: "Pooled orders this week", value: suppress(42) },
              { key: "collected", label: "Bags collected today", value: suppress(collected) },
              { key: "feedback", label: "Hub feedback you sent", value: suppress(state.feedbackCount) },
              {
                key: "openEscalations",
                label: "Open escalations",
                value: suppress(state.admin.incidents.filter((i) => i.status !== "resolved" && i.source === "ambassador").length),
              },
            ],
          };
        }),
    },
    staff: {
      hubs: () =>
        run(STAFF, () => ({
          hubs: HUBS.filter((h) => STAFF_HUBS.includes(h.id)).map((h) => ({ ...h, campusName: CAMPUS.name })),
        })),
      bags: (hubId) =>
        run(STAFF, (state) => {
          if (!STAFF_HUBS.includes(hubId)) throw forbidden();
          return { items: state.bags[hubId] ?? [], serverTime: new Date().toISOString() };
        }),
      verify: (bagId, body) =>
        run(
          STAFF,
          (state): VerifyResult => {
            const bag = findBag(state, bagId);
            if (bag.status === "collected") throw new ApiError(409, "already_collected", "This bag was already collected.");
            if (bag.status === "incoming") throw new ApiError(409, "pickup_not_ready", "This bag hasn't reached the hub yet.");
            if (bag.status === "locked") return { ok: false, code: "locked", bag };
            if (!/^\d{4}$/.test(body.code)) throw invalid("Enter the 4-digit code.");
            if (state.expired.includes(bagId)) return { ok: false, code: "expired", bag };
            if (state.codes[bagId] !== body.code) {
              bag.attemptsLeft = Math.max(0, bag.attemptsLeft - 1);
              if (bag.attemptsLeft === 0) bag.status = "locked";
              bag.version += 1;
              audit(state, { action: "wrong_code", entity: "bag", entityId: bagId, before: null, after: { attemptsLeft: bag.attemptsLeft } });
              return bag.status === "locked"
                ? { ok: false, code: "locked", bag }
                : { ok: false, code: "wrong_code", attemptsLeft: bag.attemptsLeft, bag };
            }
            bag.verified = true;
            bag.version += 1;
            return { ok: true, bag };
          },
          true,
          body.requestId,
        ),
      recover: (bagId, body) =>
        run(
          STAFF,
          (state) => {
            const bag = findBag(state, bagId);
            if (bag.status !== "locked" && !state.expired.includes(bagId)) throw new ApiError(409, "conflict", "This bag doesn't need recovery.");
            if (body.reason.trim().length < 10) throw invalid("Give a reason of at least 10 characters.");
            bag.status = "ready";
            bag.attemptsLeft = MAX_ATTEMPTS;
            bag.verified = false;
            bag.version += 1;
            state.expired = state.expired.filter((id) => id !== bagId);
            // The student is issued a new code in their order.
            state.codes[bagId] = String(1000 + Math.floor(Math.random() * 9000));
            audit(state, { action: "recover", entity: "bag", entityId: bagId, before: null, after: { status: "ready", attemptsLeft: MAX_ATTEMPTS } });
            return bag;
          },
          true,
          body.requestId,
        ),
      collect: (bagId, body) =>
        run(
          STAFF,
          (state) => {
            const bag = findBag(state, bagId);
            if (bag.status === "collected") throw new ApiError(409, "already_collected", "This bag was already collected.");
            if (bag.status !== "ready" || !bag.verified) throw new ApiError(409, "not_verified", "Verify the student's code first.");
            bag.status = "collected";
            bag.version += 1;
            audit(state, { action: "collect", entity: "bag", entityId: bagId, before: { status: "ready" }, after: { status: "collected" } });
            return bag;
          },
          true,
          body.requestId,
        ),
    },
    vendor: {
      overview: (rid) =>
        run(["vendor"], (state) => {
          const id = vendorRid(rid);
          const batches = state.batches[id] ?? [];
          const menu = state.menus[id] ?? [];
          const open = batches.filter((b) => b.status !== "ready_for_dispatch");
          const alerts: VendorOverview["alerts"] = [];
          const off = menu.filter((m) => !m.available);
          if (off.length) alerts.push({ id: "off", tone: "warning", message: `${off.length} menu ${off.length === 1 ? "item is" : "items are"} marked unavailable.` });
          if (batches.some((b) => b.requotePending)) alerts.push({ id: "requote", tone: "info", message: "Students are re-confirming a changed batch. Hold it until they respond." });
          if (batches.some((b) => b.status === "new")) alerts.push({ id: "new", tone: "info", message: "A new consolidated batch is waiting for you to accept it." });
          return {
            restaurant: DEMO_VENDOR_RESTAURANTS.find((r) => r.id === id)!,
            restaurants: DEMO_VENDOR_RESTAURANTS,
            openBatches: open.length,
            itemsToPrepare: open.reduce((sum, b) => sum + b.items.reduce((s, i) => s + i.quantity, 0), 0),
            nextDispatch: [...open].sort((a, b) => a.dispatchWindow.localeCompare(b.dispatchWindow))[0]?.dispatchWindow ?? null,
            alerts,
          };
        }),
      menu: (rid) => run(["vendor"], (state) => ({ items: state.menus[vendorRid(rid)] ?? [] })),
      setAvailability: (rid, itemId, body) =>
        run(
          ["vendor"],
          (state) => {
            const item = (state.menus[vendorRid(rid)] ?? []).find((m) => m.id === itemId);
            if (!item) throw new ApiError(404, "unknown_item", "That item isn't on your menu.");
            checkVersion(state, item, body.version);
            const before = { available: item.available };
            item.available = body.available;
            item.version += 1;
            audit(state, { action: "update", entity: "vendor_menu", entityId: itemId, before, after: { available: body.available } });
            return item;
          },
          true,
          body.requestId,
        ),
      orders: (rid) => run(["vendor"], (state) => ({ batches: state.batches[vendorRid(rid)] ?? [], serverTime: new Date().toISOString() })),
      setStatus: (rid, id, body) =>
        run(
          ["vendor"],
          (state) => {
            const batch = (state.batches[vendorRid(rid)] ?? []).find((b) => b.id === id);
            if (!batch) throw new ApiError(404, "unknown_batch", "That batch no longer exists.");
            checkVersion(state, batch, body.version);
            const order: BatchStatus[] = ["new", "accepted", "preparing", "ready_for_dispatch"];
            if (order.indexOf(body.status) !== order.indexOf(batch.status) + 1) {
              throw new ApiError(409, "invalid_transition", "That step isn't next for this batch.");
            }
            if (batch.requotePending && body.status === "ready_for_dispatch") {
              throw new ApiError(409, "invalid_transition", "Wait for students to re-confirm before dispatch.");
            }
            const before = { status: batch.status };
            batch.status = body.status;
            batch.version += 1;
            audit(state, { action: "status", entity: "vendor_order", entityId: id, before, after: { status: body.status } });
            return batch;
          },
          true,
          body.requestId,
        ),
      demand: (rid) =>
        run(["vendor"], (state) => {
          const id = vendorRid(rid);
          const name = DEMO_VENDOR_RESTAURANTS.find((r) => r.id === id)!.name;
          const queued = (state.batches[id] ?? [])
            .filter((b) => b.status !== "ready_for_dispatch")
            .reduce((sum, b) => sum + b.items.reduce((s, i) => s + i.quantity, 0), 0);
          const windows = state.admin.capacity
            .filter((c) => c.restaurantName === name)
            .map((c) => ({
              id: c.id,
              capacityRowId: c.id,
              version: c.version,
              delayMinutes: c.delayMinutes,
              window: c.window,
              hubName: c.hubName,
              reservedOrders: suppress(c.reserved),
              estimatedPrepMinutes: Math.max(5, Math.round(c.reserved * 2.2)),
            }));
          return {
            generatedAt: new Date().toISOString(),
            suppressedBelow: SUPPRESS_BELOW,
            // Every window maps to a capacity row so the vendor can report a delay on it.
            windows,
            pooled: [
              { hubName: "Gate 2", openPools: suppress(4), pooledItems: suppress(11) },
              { hubName: "Hostel B Lobby", openPools: suppress(1), pooledItems: suppress(2) },
            ],
            workload: { estimatedMinutes: Math.round(queued * 4.5), basis: `${queued} queued items at about 4.5 min each across two cooks` },
          };
        }),
      unavailable: (rid, orderId, body) =>
        run(
          ["vendor"],
          (state) => {
            const id = vendorRid(rid);
            const batch = (state.batches[id] ?? []).find((b) => b.id === orderId);
            const item = (state.menus[id] ?? []).find((m) => m.id === body.itemId);
            if (!batch) throw new ApiError(404, "unknown_batch", "That batch no longer exists.");
            if (!item) throw new ApiError(404, "unknown_item", "That item isn't on your menu.");
            checkVersion(state, batch, body.version);
            if (batch.status === "ready_for_dispatch") throw new ApiError(409, "invalid_transition", "This batch has already been dispatched.");
            const line = batch.items.find((i) => i.itemId === body.itemId);
            if (!line) throw invalid("That item isn't in this batch.");
            item.available = false;
            item.version += 1;
            batch.items = batch.items.filter((i) => i.itemId !== body.itemId);
            batch.requotePending = true;
            batch.version += 1;
            audit(state, {
              action: "unavailable",
              entity: "vendor_order",
              entityId: orderId,
              before: { itemId: body.itemId, quantity: line.quantity },
              after: { requotePending: true },
            });
            return { batch, item, studentsToReconfirm: suppress(Math.min(batch.bagCount, line.quantity)) };
          },
          true,
          body.requestId,
        ),
    },
    demoHandoffCode: (bagId) => readState(scope).codes[bagId] ?? null,
  };
  return adapter;
}

// ── Account mode with fallback ───────────────────────────────────────────────

/** 503 accounts_unavailable, or a route that doesn't exist yet (non-JSON 404/501). Business 404s never fall back. */
function isMissingEndpoint(error: unknown) {
  if (!(error instanceof ApiError)) return false;
  if (error.status === 503 && error.code === "accounts_unavailable") return true;
  return error.code === "http_404" || error.code === "http_501";
}

/**
 * Calls http first. If an endpoint isn't built or the server can't serve it,
 * reads switch to the simulation and `onSimulated` fires; from then on every
 * call (including mutations) uses the simulation so data stays consistent.
 * Mutations never switch on their own: a failed write is reported, not faked.
 */
export function createFallbackOpsAdapter(demo: OpsAdapter, onSimulated: () => void, startSimulated = false): OpsAdapter {
  let simulated = startSimulated;
  const read = <A extends unknown[], R>(h: (...a: A) => Promise<R>, d: (...a: A) => Promise<R>) =>
    async (...args: A): Promise<R> => {
      if (simulated) return d(...args);
      try {
        return await h(...args);
      } catch (error) {
        if (!isMissingEndpoint(error)) throw error;
        simulated = true;
        onSimulated();
        return d(...args);
      }
    };
  const write = <A extends unknown[], R>(h: (...a: A) => Promise<R>, d: (...a: A) => Promise<R>) =>
    (...args: A): Promise<R> => (simulated ? d(...args) : h(...args));
  const h = httpOpsAdapter;
  return {
    kind: "http",
    admin: {
      list: read(h.admin.list, demo.admin.list) as OpsAdapter["admin"]["list"],
      update: write(h.admin.update, demo.admin.update) as OpsAdapter["admin"]["update"],
      createFeeRule: write(h.admin.createFeeRule, demo.admin.createFeeRule),
      createIncident: write(h.admin.createIncident, demo.admin.createIncident),
      delay: write(h.admin.delay, demo.admin.delay),
      audit: read(h.admin.audit, demo.admin.audit),
    },
    ambassador: {
      onboarding: read(h.ambassador.onboarding, demo.ambassador.onboarding),
      setTask: write(h.ambassador.setTask, demo.ambassador.setTask),
      feedback: write(h.ambassador.feedback, demo.ambassador.feedback),
      escalate: write(h.ambassador.escalate, demo.ambassador.escalate),
      metrics: read(h.ambassador.metrics, demo.ambassador.metrics),
    },
    staff: {
      hubs: read(h.staff.hubs, demo.staff.hubs),
      bags: read(h.staff.bags, demo.staff.bags),
      verify: write(h.staff.verify, demo.staff.verify),
      recover: write(h.staff.recover, demo.staff.recover),
      collect: write(h.staff.collect, demo.staff.collect),
    },
    vendor: {
      overview: read(h.vendor.overview, demo.vendor.overview),
      menu: read(h.vendor.menu, demo.vendor.menu),
      setAvailability: write(h.vendor.setAvailability, demo.vendor.setAvailability),
      orders: read(h.vendor.orders, demo.vendor.orders),
      setStatus: write(h.vendor.setStatus, demo.vendor.setStatus),
      demand: read(h.vendor.demand, demo.vendor.demand),
      unavailable: write(h.vendor.unavailable, demo.vendor.unavailable),
    },
    get demoHandoffCode() {
      return simulated ? demo.demoHandoffCode : undefined;
    },
  };
}

/** Clears every simulated operations store, e.g. on account switch. */
export function clearOpsDemoStores() {
  try {
    for (let i = window.localStorage.length - 1; i >= 0; i--) {
      const key = window.localStorage.key(i);
      if (key?.startsWith(OPS_DEMO_PREFIX)) window.localStorage.removeItem(key);
    }
  } catch {
    // Nothing to clear.
  }
}
