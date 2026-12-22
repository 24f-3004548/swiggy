/**
 * One interface for social safety, DineTogether and Food Circles.
 * - `http` calls the proposed REST routes through `request`.
 * - `demo` is a browser-only fixture store in localStorage, scoped by owner
 *   (demo or account id) and hub. It returns the same shapes and simulates
 *   latency, seat races, stale versions and (on demand) failures.
 * Account mode uses http and falls back to demo when accounts are unavailable
 * (503 accounts_unavailable) or a route is missing; the UI then shows a
 * "Simulated" label. 403 social_disabled is a real answer, never a fallback.
 */
import { ApiError, request } from "./api";
import {
  DEFAULT_SOCIAL_SETTINGS,
  MIN_VISIBLE_COUNT,
  MODERATION_PAGE_SIZE,
  REPORT_DETAILS_MAX,
  type BlockCreate,
  type BlockList,
  type BlockedUser,
  type Circle,
  type CircleChange,
  type CircleDetail,
  type CircleHide,
  type CircleList,
  type DineChange,
  type DineEvent,
  type DineEventList,
  type DineEventResult,
  type HostKind,
  type ModerationAction,
  type ModerationReport,
  type ModerationReportList,
  type ModerationUpdate,
  type RelatedLink,
  type ReportCreate,
  type ReportReceipt,
  type ReportStatus,
  type SocialSettings,
  type SocialSettingsPatch,
  type VenueKind,
} from "./social-types";

export type ReportQuery = { status: ReportStatus | "all"; page: number };

export type SocialAdapter = {
  kind: "http" | "demo";
  getSettings: () => Promise<SocialSettings>;
  patchSettings: (patch: SocialSettingsPatch) => Promise<SocialSettings>;
  listBlocks: () => Promise<BlockList>;
  block: (body: BlockCreate) => Promise<BlockList>;
  unblock: (socialId: string) => Promise<BlockList>;
  report: (body: ReportCreate) => Promise<ReportReceipt>;
  listReports: (query: ReportQuery) => Promise<ModerationReportList>;
  getReport: (id: string) => Promise<ModerationReport>;
  updateReport: (id: string, body: ModerationUpdate) => Promise<ModerationReport>;
  /** 204 on success. Re-read the report afterwards for the audit entry. */
  takeAction: (body: ModerationAction) => Promise<null>;
  listEvents: () => Promise<DineEventList>;
  getEvent: (id: string) => Promise<DineEventResult>;
  joinEvent: (id: string, body: DineChange) => Promise<DineEventResult>;
  leaveEvent: (id: string, body: DineChange) => Promise<DineEventResult>;
  listCircles: () => Promise<CircleList>;
  getCircle: (id: string) => Promise<CircleDetail>;
  joinCircle: (id: string, body: CircleChange) => Promise<CircleDetail>;
  leaveCircle: (id: string, body: CircleChange) => Promise<CircleDetail>;
  hideCircle: (id: string, body: CircleHide) => Promise<CircleDetail>;
};

export { MODERATION_PAGE_SIZE };

export function newRequestId(): string {
  return typeof crypto !== "undefined" && "randomUUID" in crypto
    ? crypto.randomUUID()
    : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
}

/* -------------------------------- HTTP -------------------------------- */

const enc = encodeURIComponent;

export function createHttpSocialAdapter(hubId: string | null): SocialAdapter {
  const hub = () => {
    if (!hubId) throw new ApiError(400, "unknown_hub", "Choose a pickup hub first.");
    return `hubId=${enc(hubId)}`;
  };
  return {
    kind: "http",
    getSettings: () => request<SocialSettings>("/api/social/settings"),
    patchSettings: (patch) => request<SocialSettings>("/api/social/settings", { method: "PATCH", json: patch }),
    listBlocks: () => request<BlockList>("/api/social/blocks"),
    block: (body) => request<BlockList>("/api/social/blocks", { method: "POST", json: body }),
    unblock: (socialId) => request<BlockList>(`/api/social/blocks/${enc(socialId)}`, { method: "DELETE" }),
    report: (body) => request<ReportReceipt>("/api/social/reports", { method: "POST", json: body }),
    listReports: ({ status, page }) =>
      request<ModerationReportList>(
        `/api/moderation/reports?page=${page}${status === "all" ? "" : `&status=${status}`}`,
      ),
    getReport: (id) => request<ModerationReport>(`/api/moderation/reports/${enc(id)}`),
    updateReport: (id, body) =>
      request<ModerationReport>(`/api/moderation/reports/${enc(id)}`, { method: "PATCH", json: body }),
    takeAction: (body) => request<null>("/api/moderation/actions", { method: "POST", json: body }),
    listEvents: () => request<DineEventList>(`/api/dine-together/events?${hub()}`),
    getEvent: (id) => request<DineEventResult>(`/api/dine-together/events/${enc(id)}?${hub()}`),
    joinEvent: (id, body) =>
      request<DineEventResult>(`/api/dine-together/events/${enc(id)}/join`, { method: "POST", json: body }),
    leaveEvent: (id, body) =>
      request<DineEventResult>(`/api/dine-together/events/${enc(id)}/leave`, { method: "POST", json: body }),
    listCircles: () => request<CircleList>(`/api/circles?${hub()}`),
    getCircle: (id) => request<CircleDetail>(`/api/circles/${enc(id)}?${hub()}`),
    joinCircle: (id, body) => request<CircleDetail>(`/api/circles/${enc(id)}/join?${hub()}`, { method: "POST", json: body }),
    leaveCircle: (id, body) =>
      request<CircleDetail>(`/api/circles/${enc(id)}/leave?${hub()}`, { method: "POST", json: body }),
    hideCircle: (id, body) => request<CircleDetail>(`/api/circles/${enc(id)}/hide?${hub()}`, { method: "POST", json: body }),
  };
}

/**
 * Accounts aren't configured (503 accounts_unavailable, or any 501/503), or the
 * route doesn't exist yet (a non-JSON 404). A JSON 404 such as unknown_event is
 * a real answer, and network failures stay errors.
 */
function routeUnavailable(error: unknown) {
  if (!(error instanceof ApiError)) return false;
  if (error.status === 501 || error.status === 503) return true;
  return error.status === 404 && error.code === "http_404";
}

/**
 * Uses `primary` until a route is unavailable, then the demo store for the rest
 * of this adapter's life. `onFallback` lets the UI show a "Simulated" label.
 */
export function withDemoFallback(primary: SocialAdapter, demo: SocialAdapter, onFallback: () => void): SocialAdapter {
  let fellBack = false;
  const wrap = <A extends unknown[], R>(p: (...a: A) => Promise<R>, d: (...a: A) => Promise<R>) =>
    async (...args: A): Promise<R> => {
      if (fellBack) return d(...args);
      try {
        return await p(...args);
      } catch (error) {
        if (!routeUnavailable(error)) throw error;
        fellBack = true;
        onFallback();
        return d(...args);
      }
    };
  const out = { kind: "http" } as SocialAdapter;
  for (const key of Object.keys(demo) as (keyof SocialAdapter)[]) {
    if (key === "kind") continue;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (out as any)[key] = wrap((primary as any)[key], (demo as any)[key]);
  }
  return out;
}

/* -------------------------------- Demo -------------------------------- */

export const DEMO_SOCIAL_PREFIX = "quad:demo-social";
export const DEMO_SOCIAL_EVENT = "quad:demo-social-change";
/** Set to "once" to make the next demo call fail, for testing retry states. */
export const DEMO_SOCIAL_FAIL_KEY = "quad:demo-social:fail";

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const RESEED_AFTER_MS = 12 * HOUR;

/** Simulated students. Only ever shown as "First L." and only via Open Seat. */
const PEOPLE: Record<string, string> = {
  "demo-aarav": "Aarav S.",
  "demo-meera": "Meera K.",
  "demo-rohan": "Rohan P.",
  "demo-isha": "Isha N.",
  "demo-kabir": "Kabir D.",
  "demo-zoya": "Zoya A.",
};

type DemoReport = Omit<ModerationReport, never>;

type SafetyStore = {
  v: 1;
  settings: SocialSettings;
  blocks: BlockedUser[];
  reports: DemoReport[];
  moderationSeeded: boolean;
  requests: Record<string, string>;
};

type EventRecord = {
  id: string;
  title: string;
  description: string;
  host: { displayName: string; kind: HostKind };
  venue: { name: string; kind: VenueKind; area: string };
  startsAt: number;
  endsAt: number;
  capacity: number;
  /** Anonymous simulated attendees other than the viewer. */
  others: number;
  /** Simulated attendees who opted into Open Seat (subset of `others`). */
  openSeatIds: string[];
  openSeatEnabled: boolean;
  joined: boolean;
  cancelled: boolean;
  /** The next join loses a simulated race for the last seat. */
  raceOnJoin: boolean;
  version: number;
};

type CircleRecord = {
  id: string;
  name: string;
  description: string;
  members: number;
  joined: boolean;
  hidden: boolean;
  related: CircleDetail["related"];
};

type HubStore = {
  v: 1;
  seededAt: number;
  events: EventRecord[];
  circles: CircleRecord[];
  requests: Record<string, string>;
};

function safetyKey(owner: string) {
  return `${DEMO_SOCIAL_PREFIX}:${owner}`;
}
function hubKey(owner: string, hubId: string) {
  return `${DEMO_SOCIAL_PREFIX}:${owner}:hub:${hubId}`;
}

function readJson<T extends { v: 1 }>(key: string): T | null {
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as T;
    return parsed && parsed.v === 1 ? parsed : null;
  } catch {
    return null;
  }
}

function writeJson(key: string, value: unknown) {
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    throw new ApiError(507, "storage_full", "Couldn't save on this device. Try again.");
  }
  window.dispatchEvent(new Event(DEMO_SOCIAL_EVENT));
}

async function simulate() {
  await new Promise((resolve) => setTimeout(resolve, 180 + Math.random() * 160));
  let fail = false;
  try {
    fail = window.localStorage.getItem(DEMO_SOCIAL_FAIL_KEY) === "once";
    if (fail) window.localStorage.removeItem(DEMO_SOCIAL_FAIL_KEY);
  } catch {
    // Storage blocked: no injected failure.
  }
  // 500, not 503: an injected failure must surface as an error, never as a fallback.
  if (fail) throw new ApiError(500, "simulated_failure", "Couldn't reach the simulated service. Try again.");
}

function remember(requests: Record<string, string>, requestId: string, value: string) {
  requests[requestId] = value;
  const keys = Object.keys(requests);
  if (keys.length > 200) for (const k of keys.slice(0, keys.length - 200)) delete requests[k];
}

function at(base: number, dayOffset: number, hour: number, minute = 0) {
  const d = new Date(base);
  d.setDate(d.getDate() + dayOffset);
  d.setHours(hour, minute, 0, 0);
  return d.getTime();
}

function seedEvents(hubId: string, now: number): EventRecord[] {
  const e = (r: Omit<EventRecord, "id" | "version" | "joined" | "raceOnJoin"> & { slug: string; raceOnJoin?: boolean }) => {
    const { slug, raceOnJoin, ...rest } = r;
    return { ...rest, id: `${hubId}--${slug}`, joined: false, raceOnJoin: raceOnJoin ?? false, version: 1 };
  };
  return [
    e({
      slug: "welcome-lunch",
      title: "Welcome week lunch",
      description: "New to campus? Share a relaxed lunch with other first-years. Hosts from Student Affairs will be at the long tables near the entrance.",
      host: { displayName: "Student Affairs Office", kind: "college" },
      venue: { name: "Central Dining Hall", kind: "dining_hall", area: "North campus" },
      startsAt: at(now, 1, 12, 30),
      endsAt: at(now, 1, 13, 30),
      capacity: 12,
      others: 5,
      openSeatIds: ["demo-aarav", "demo-meera"],
      openSeatEnabled: true,
      cancelled: false,
    }),
    e({
      slug: "filter-coffee",
      title: "Filter coffee between classes",
      description: "A quick coffee and chat hosted by the Coffee Club. Drop in, stay ten minutes or an hour.",
      host: { displayName: "Coffee Club", kind: "club" },
      venue: { name: "Tapri Chai Corner", kind: "cafe", area: "Library walkway" },
      startsAt: at(now, 1, 16, 0),
      endsAt: at(now, 1, 17, 0),
      capacity: 6,
      others: 5,
      openSeatIds: ["demo-isha"],
      openSeatEnabled: true,
      cancelled: false,
      raceOnJoin: true,
    }),
    e({
      slug: "dosa-study-break",
      title: "Dosa study break",
      description: "The Maths Society takes a break from problem sets. Everyone pays for their own plate.",
      host: { displayName: "Maths Society", kind: "club" },
      venue: { name: "Campus Dosa Co.", kind: "restaurant", area: "Gate 2 market" },
      startsAt: at(now, 2, 19, 0),
      endsAt: at(now, 2, 20, 0),
      capacity: 4,
      others: 2,
      openSeatIds: ["demo-rohan"],
      openSeatEnabled: true,
      cancelled: false,
    }),
    e({
      slug: "board-games",
      title: "Board games and snacks",
      description: "The Board Games Society brings the games; you bring an appetite.",
      host: { displayName: "Board Games Society", kind: "club" },
      venue: { name: "Campus Café", kind: "cafe", area: "Student centre" },
      startsAt: at(now, 3, 18, 0),
      endsAt: at(now, 3, 20, 0),
      capacity: 8,
      others: 8,
      openSeatIds: ["demo-kabir", "demo-zoya"],
      openSeatEnabled: true,
      cancelled: false,
    }),
    e({
      slug: "thali-tasting",
      title: "Regional thali tasting",
      description: "Hostel Council's tasting of thalis from around India.",
      host: { displayName: "Hostel Council", kind: "college" },
      venue: { name: "Desi Thali House", kind: "restaurant", area: "Gate 2 market" },
      startsAt: at(now, 4, 13, 0),
      endsAt: at(now, 4, 14, 0),
      capacity: 10,
      others: 3,
      openSeatIds: [],
      openSeatEnabled: false,
      cancelled: true,
    }),
  ];
}

function seedCircles(hubId: string): CircleRecord[] {
  const ev = (slug: string, title: string, detail: string): RelatedLink => ({
    id: `${hubId}--${slug}`,
    title,
    detail,
    startsAt: null,
    href: `/dine-together/${enc(`${hubId}--${slug}`)}`,
  });
  const pools = (title: string, detail: string): RelatedLink => ({ id: `pools-${title}`, title, detail, startsAt: null, href: "/pools" });
  const routine = (id: string, title: string, detail: string, href: string): RelatedLink => ({
    id,
    title,
    detail,
    startsAt: null,
    href,
  });
  const c = (r: Omit<CircleRecord, "joined" | "hidden">): CircleRecord => ({ ...r, joined: false, hidden: false });
  return [
    c({
      id: "night-owls",
      name: "Night Owls",
      description: "Late-night food after labs and long study sessions.",
      members: 42,
      related: {
        pools: [pools("Late-night pools at your hub", "Share one delivery after 10 pm")],
        routines: [routine("night-owl-rolls", "Night Owl Rolls", "Weeknights after 10 pm", "/restaurant/night-owl-rolls")],
        events: [ev("board-games", "Board games and snacks", "Board Games Society")],
      },
    }),
    c({
      id: "budget-eats",
      name: "Budget Eats",
      description: "Filling meals that don't stretch the monthly budget.",
      members: 67,
      related: {
        pools: [pools("Pools that lower delivery fees", "Fees drop as more students join")],
        routines: [
          routine("meals-under-150", "Meals under ₹150", "Browse at your hub", "/explore"),
          routine("desi-thali-house", "Desi Thali House", "Weekday lunch", "/restaurant/desi-thali-house"),
        ],
        events: [ev("dosa-study-break", "Dosa study break", "Maths Society")],
      },
    }),
    c({
      id: "vegetarian-club",
      name: "Vegetarian Club",
      description: "Vegetarian and Jain-friendly picks around campus.",
      members: 2,
      related: {
        pools: [],
        routines: [routine("green-tiffin", "Green Tiffin", "Weekday lunch", "/restaurant/green-tiffin")],
        events: [ev("thali-tasting", "Regional thali tasting", "Hostel Council")],
      },
    }),
    c({
      id: "gym-community",
      name: "Gym Community",
      description: "High-protein meals that fit around training.",
      members: 18,
      related: {
        pools: [],
        routines: [routine("green-tiffin-bowls", "Green Tiffin bowls", "After evening workouts", "/restaurant/green-tiffin")],
        events: [],
      },
    }),
    c({
      id: "exam-week-crew",
      name: "Exam Week Crew",
      description: "Chai, snacks and quick meals during exams.",
      members: 1,
      related: {
        pools: [pools("Study-break pools", "Join a pool instead of ordering alone")],
        routines: [routine("tapri-chai-corner", "Tapri Chai Corner", "Afternoon chai", "/restaurant/tapri-chai-corner")],
        events: [ev("filter-coffee", "Filter coffee between classes", "Coffee Club")],
      },
    }),
    c({
      id: "coding-club",
      name: "Coding Club",
      description: "Food for hackathons and late debugging sessions.",
      members: 25,
      related: {
        pools: [pools("Hackathon-night pools", "Group orders to your hub")],
        routines: [routine("momo-junction", "Momo Junction", "Friday evenings", "/restaurant/momo-junction")],
        events: [],
      },
    }),
  ];
}

const MOD_SEED: { targetType: DemoReport["targetType"]; targetLabel: string; category: DemoReport["category"]; status: ReportStatus; details: string }[] = [
  { targetType: "event", targetLabel: "Late study group", category: "spam", status: "open", details: "Event asked attendees to pay a deposit by UPI." },
  { targetType: "user", targetLabel: "Kabir D.", category: "harassment", status: "open", details: "Kept messaging me after I left the meal." },
  { targetType: "circle", targetLabel: "Free Food Finders", category: "impersonation", status: "reviewing", details: "Circle claims to be run by the canteen committee." },
  { targetType: "event", targetLabel: "Rooftop dinner", category: "unsafe", status: "open", details: "Venue is not a public place." },
  { targetType: "user", targetLabel: "Zoya A.", category: "other", status: "resolved", details: "Accidental report, please ignore." },
  { targetType: "event", targetLabel: "Mess feedback lunch", category: "spam", status: "resolved", details: "Duplicate listing." },
  { targetType: "user", targetLabel: "Rohan P.", category: "unsafe", status: "reviewing", details: "Asked for my hostel room number." },
  { targetType: "circle", targetLabel: "Night Owls", category: "other", status: "open", details: "Some posts link to a paid group." },
  { targetType: "event", targetLabel: "Biryani crawl", category: "unsafe", status: "open", details: "Starts at a private flat, not a café." },
  { targetType: "user", targetLabel: "Aarav S.", category: "impersonation", status: "open", details: "Profile name copies a club officer." },
  { targetType: "event", targetLabel: "Chai and code", category: "spam", status: "resolved", details: "Advertising a paid course." },
  { targetType: "user", targetLabel: "Meera K.", category: "harassment", status: "open", details: "Rude comments during the meal." },
];

const ACTION_LABEL: Record<ModerationAction["action"], string> = {
  hide_event: "Meal hidden",
  hide_circle: "Circle hidden",
  restrict_person: "Discovery restricted",
};

export function createDemoSocialAdapter(owner: string, hubId: string | null): SocialAdapter {
  const readSafety = (): SafetyStore =>
    readJson<SafetyStore>(safetyKey(owner)) ?? {
      v: 1,
      settings: { ...DEFAULT_SOCIAL_SETTINGS },
      blocks: [],
      reports: [],
      moderationSeeded: false,
      requests: {},
    };
  const writeSafety = (s: SafetyStore) => writeJson(safetyKey(owner), s);

  const readHub = (): HubStore => {
    if (!hubId) throw new ApiError(400, "unknown_hub", "Choose a pickup hub first.");
    const now = Date.now();
    const stored = readJson<HubStore>(hubKey(owner, hubId));
    if (stored && Array.isArray(stored.events) && now - stored.seededAt < RESEED_AFTER_MS) return stored;
    const fresh: HubStore = { v: 1, seededAt: now, events: seedEvents(hubId, now), circles: seedCircles(hubId), requests: {} };
    writeJson(hubKey(owner, hubId), fresh);
    return fresh;
  };
  const writeHub = (s: HubStore) => writeJson(hubKey(owner, hubId ?? ""), s);

  const toEvent = (r: EventRecord, safety: SafetyStore): DineEvent => {
    const blocked = new Set(safety.blocks.map((b) => b.socialId));
    const seatsLeft = Math.max(0, r.capacity - r.others - (r.joined ? 1 : 0));
    return {
      id: r.id,
      hubId: hubId ?? "",
      title: r.title,
      description: r.description,
      host: r.host,
      venue: { ...r.venue, publicVenue: true },
      startsAt: new Date(r.startsAt).toISOString(),
      endsAt: new Date(r.endsAt).toISOString(),
      capacity: r.capacity,
      seatsLeft,
      status: r.cancelled
        ? "cancelled"
        : r.endsAt <= Date.now()
          ? "ended"
          : seatsLeft === 0
            ? "full"
            : "upcoming",
      joined: r.joined,
      openSeat: r.openSeatEnabled
        ? {
            enabled: true,
            attendees: r.openSeatIds
              .filter((id) => !blocked.has(id) && PEOPLE[id])
              .map((id) => ({ socialId: id, displayName: PEOPLE[id] })),
          }
        : null,
      version: r.version,
    };
  };

  const countsMe = (s: SocialSettings) => s.enabled && s.discoverable && s.showInCircles;
  const toCircle = (r: CircleRecord, safety: SafetyStore): Circle => {
    const count = r.members + (r.joined && countsMe(safety.settings) ? 1 : 0);
    return {
      id: r.id,
      name: r.name,
      description: r.description,
      memberCount: count < MIN_VISIBLE_COUNT ? null : count,
      joined: r.joined,
      hidden: r.hidden,
    };
  };
  const toDetail = (r: CircleRecord, safety: SafetyStore): CircleDetail => ({ circle: toCircle(r, safety), related: r.related });

  const findEvent = (s: HubStore, id: string) => {
    const found = s.events.find((e) => e.id === id);
    if (!found) throw new ApiError(404, "unknown_event", "This meal isn't available at your hub.");
    return found;
  };
  const findCircle = (s: HubStore, id: string) => {
    const found = s.circles.find((c) => c.id === id);
    if (!found) throw new ApiError(404, "unknown_circle", "This circle isn't available at your hub.");
    return found;
  };

  const seedModeration = (s: SafetyStore) => {
    if (s.moderationSeeded) return;
    const now = Date.now();
    // Two rounds of the seed, so the review table has more than one page.
    [...MOD_SEED, ...MOD_SEED].forEach((m, i) => {
      const createdAt = new Date(now - (i + 1) * 3 * HOUR).toISOString();
      const audit: ModerationReport["audit"] = [
        { id: `seed-${i}-a`, at: createdAt, actorLabel: "System", action: "created", fromStatus: null, toStatus: "open", note: null },
      ];
      if (m.status !== "open") {
        audit.push({
          id: `seed-${i}-b`,
          at: new Date(now - (i + 1) * 3 * HOUR + HOUR).toISOString(),
          actorLabel: "Moderator 1",
          action: "status_changed",
          fromStatus: "open",
          toStatus: m.status,
          note: m.status === "resolved" ? "Reviewed and closed." : null,
        });
      }
      s.reports.push({
        id: `demo-report-seed-${i + 1}`,
        targetType: m.targetType,
        targetId: `seed-target-${i + 1}`,
        targetLabel: m.targetLabel,
        category: m.category,
        status: m.status,
        createdAt,
        updatedAt: audit[audit.length - 1].at,
        details: m.details,
        reporterLabel: "Simulated student",
        resolutionNote: m.status === "resolved" ? "Reviewed and closed." : null,
        version: audit.length,
        audit,
      });
    });
    s.moderationSeeded = true;
  };

  const targetLabel = (type: ReportCreate["targetType"], id: string) => {
    if (type === "user") return PEOPLE[id] ?? "Student";
    if (!hubId) return id;
    const hub = readJson<HubStore>(hubKey(owner, hubId));
    if (type === "event") return hub?.events.find((e) => e.id === id)?.title ?? "Meal";
    return hub?.circles.find((c) => c.id === id)?.name ?? "Circle";
  };

  const summary = (r: DemoReport) => ({
    id: r.id,
    targetType: r.targetType,
    targetId: r.targetId,
    targetLabel: r.targetLabel,
    category: r.category,
    status: r.status,
    createdAt: r.createdAt,
    updatedAt: r.updatedAt,
  });

  return {
    kind: "demo",
    async getSettings() {
      await simulate();
      return readSafety().settings;
    },
    async patchSettings(patch) {
      await simulate();
      const s = readSafety();
      if (s.requests[patch.requestId]) return s.settings;
      if (patch.version !== s.settings.version) {
        throw new ApiError(409, "stale_version", "Your settings changed elsewhere. We've loaded the latest.");
      }
      const { version: _v, requestId, ...changes } = patch;
      void _v;
      const next = { ...s.settings, ...changes, version: s.settings.version + 1 };
      // Withdrawing discoverability withdraws every listing.
      if (!next.discoverable) {
        next.openSeatVisible = false;
        next.showInCircles = false;
      }
      s.settings = next;
      remember(s.requests, requestId, "settings");
      writeSafety(s);
      return next;
    },
    async listBlocks() {
      await simulate();
      return { blocks: readSafety().blocks };
    },
    async block({ socialId, requestId }) {
      await simulate();
      const s = readSafety();
      if (!PEOPLE[socialId]) throw new ApiError(404, "unknown_person", "That person isn't available.");
      if (!s.requests[requestId] && !s.blocks.some((b) => b.socialId === socialId)) {
        s.blocks.push({ socialId, displayName: PEOPLE[socialId], blockedAt: new Date().toISOString() });
        remember(s.requests, requestId, socialId);
        writeSafety(s);
      }
      return { blocks: s.blocks };
    },
    async unblock(socialId) {
      await simulate();
      const s = readSafety();
      s.blocks = s.blocks.filter((b) => b.socialId !== socialId);
      writeSafety(s);
      return { blocks: s.blocks };
    },
    async report(body) {
      await simulate();
      const s = readSafety();
      const existing = s.requests[body.requestId] && s.reports.find((r) => r.id === s.requests[body.requestId]);
      if (existing) return { id: existing.id, status: existing.status, createdAt: existing.createdAt };
      const details = body.details.trim();
      if (details.length > REPORT_DETAILS_MAX) {
        throw new ApiError(400, "invalid_request", `Keep the explanation under ${REPORT_DETAILS_MAX} characters.`);
      }
      const now = new Date().toISOString();
      const id = `demo-report-${newRequestId().slice(0, 8)}`;
      s.reports.push({
        id,
        targetType: body.targetType,
        targetId: body.targetId,
        targetLabel: targetLabel(body.targetType, body.targetId),
        category: body.category,
        status: "open",
        createdAt: now,
        updatedAt: now,
        details,
        reporterLabel: "Demo student",
        resolutionNote: null,
        version: 1,
        audit: [{ id: `${id}-a`, at: now, actorLabel: "System", action: "created", fromStatus: null, toStatus: "open", note: null }],
      });
      remember(s.requests, body.requestId, id);
      writeSafety(s);
      return { id, status: "open", createdAt: now };
    },
    async listReports({ status, page }) {
      await simulate();
      const s = readSafety();
      if (!s.moderationSeeded) {
        seedModeration(s);
        writeSafety(s);
      }
      const all = s.reports
        .filter((r) => status === "all" || r.status === status)
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
      const safePage = Math.max(1, Math.floor(page) || 1);
      const start = (safePage - 1) * MODERATION_PAGE_SIZE;
      return {
        reports: all.slice(start, start + MODERATION_PAGE_SIZE).map(summary),
        page: safePage,
        pageSize: MODERATION_PAGE_SIZE,
        total: all.length,
      };
    },
    async getReport(id) {
      await simulate();
      const found = readSafety().reports.find((r) => r.id === id);
      if (!found) throw new ApiError(404, "not_found", "This report doesn't exist.");
      return found;
    },
    async updateReport(id, body) {
      await simulate();
      const s = readSafety();
      const found = s.reports.find((r) => r.id === id);
      if (!found) throw new ApiError(404, "not_found", "This report doesn't exist.");
      if (s.requests[body.requestId] === id) return found;
      if (body.version !== found.version) {
        throw new ApiError(409, "stale_version", "Another moderator updated this report. Review the latest before saving.");
      }
      const now = new Date().toISOString();
      const note = body.resolutionNote?.trim() || null;
      if (body.status !== found.status) {
        found.audit.push({
          id: `${id}-${found.audit.length}`,
          at: now,
          actorLabel: "You (moderator)",
          action: "status_changed",
          fromStatus: found.status,
          toStatus: body.status,
          note,
        });
        found.status = body.status;
      } else if (note !== found.resolutionNote) {
        found.audit.push({
          id: `${id}-${found.audit.length}`,
          at: now,
          actorLabel: "You (moderator)",
          action: "note_updated",
          fromStatus: null,
          toStatus: null,
          note,
        });
      } else {
        return found;
      }
      found.resolutionNote = note;
      found.updatedAt = now;
      found.version += 1;
      remember(s.requests, body.requestId, id);
      writeSafety(s);
      return found;
    },
    async takeAction({ reportId, action, note, requestId }) {
      await simulate();
      const s = readSafety();
      const found = s.reports.find((r) => r.id === reportId);
      if (!found) throw new ApiError(404, "not_found", "This report doesn't exist.");
      if (s.requests[requestId] === reportId) return null;
      const expected = found.targetType === "event" ? "hide_event" : found.targetType === "circle" ? "hide_circle" : "restrict_person";
      if (action !== expected) throw new ApiError(400, "invalid_request", "That action doesn't fit this report.");
      // Apply to this browser's simulated listings when the target is one of them.
      if (hubId && action !== "restrict_person") {
        const hub = readJson<HubStore>(hubKey(owner, hubId));
        if (hub) {
          if (action === "hide_event") hub.events = hub.events.filter((e) => e.id !== found.targetId);
          else hub.circles = hub.circles.filter((c) => c.id !== found.targetId);
          writeJson(hubKey(owner, hubId), hub);
        }
      }
      const now = new Date().toISOString();
      found.audit.push({
        id: `${reportId}-${found.audit.length}`,
        at: now,
        actorLabel: "You (moderator)",
        action: "action_taken",
        fromStatus: null,
        toStatus: null,
        note: `${ACTION_LABEL[action]}: ${note.trim()}`,
      });
      found.updatedAt = now;
      found.version += 1;
      remember(s.requests, requestId, reportId);
      writeSafety(s);
      return null;
    },
    async listEvents() {
      await simulate();
      const h = readHub();
      const safety = readSafety();
      return {
        events: [...h.events].sort((a, b) => a.startsAt - b.startsAt).map((e) => toEvent(e, safety)),
        serverTime: new Date().toISOString(),
      };
    },
    async getEvent(id) {
      await simulate();
      return { event: toEvent(findEvent(readHub(), id), readSafety()) };
    },
    async joinEvent(id, { requestId }) {
      await simulate();
      const h = readHub();
      const r = findEvent(h, id);
      if (r.joined || h.requests[requestId]) return { event: toEvent(r, readSafety()) };
      if (r.cancelled || r.endsAt <= Date.now()) {
        throw new ApiError(409, "event_closed", "This meal is no longer taking seats.");
      }
      const left = r.capacity - r.others;
      if (r.raceOnJoin && left > 0) {
        // Another student took the last seat a moment earlier.
        r.others = r.capacity;
        r.raceOnJoin = false;
        r.version += 1;
        writeHub(h);
        throw new ApiError(409, "event_full", "Someone took the last seat just before you. This meal is now full.");
      }
      if (left <= 0) throw new ApiError(409, "event_full", "This meal is full.");
      r.joined = true;
      r.version += 1;
      remember(h.requests, requestId, id);
      writeHub(h);
      return { event: toEvent(r, readSafety()) };
    },
    async leaveEvent(id, { requestId }) {
      await simulate();
      const h = readHub();
      const r = findEvent(h, id);
      if (r.joined && !h.requests[requestId]) {
        r.joined = false;
        r.version += 1;
        remember(h.requests, requestId, id);
        writeHub(h);
      }
      return { event: toEvent(r, readSafety()) };
    },
    async listCircles() {
      await simulate();
      const h = readHub();
      const safety = readSafety();
      return { circles: h.circles.map((c) => toCircle(c, safety)) };
    },
    async getCircle(id) {
      await simulate();
      return toDetail(findCircle(readHub(), id), readSafety());
    },
    async joinCircle(id, { requestId }) {
      await simulate();
      const h = readHub();
      const r = findCircle(h, id);
      if (!r.joined && !h.requests[requestId]) {
        r.joined = true;
        r.hidden = false;
        remember(h.requests, requestId, id);
        writeHub(h);
      }
      return toDetail(r, readSafety());
    },
    async leaveCircle(id, { requestId }) {
      await simulate();
      const h = readHub();
      const r = findCircle(h, id);
      if (r.joined && !h.requests[requestId]) {
        r.joined = false;
        remember(h.requests, requestId, id);
        writeHub(h);
      }
      return toDetail(r, readSafety());
    },
    async hideCircle(id, { hidden, requestId }) {
      await simulate();
      const h = readHub();
      const r = findCircle(h, id);
      if (!h.requests[requestId] && r.hidden !== hidden) {
        r.hidden = hidden;
        // Hiding a circle also leaves it, so nothing from it keeps reaching you.
        if (hidden) r.joined = false;
        remember(h.requests, requestId, id);
        writeHub(h);
      }
      return toDetail(r, readSafety());
    },
  };
}
