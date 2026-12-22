/**
 * Demo pools: a browser-only simulation of Worker B's pool API with the same
 * shapes and rules. Every demo pool is simulated; nothing reaches a server or
 * an account. Other students are anonymous counts that never change on their
 * own, so the demo shows no invented activity beyond the labeled seed.
 */
import { z } from "zod";
import { getDemoCatalog } from "@/lib/marketplace/demo-catalog";
import { buildTissDemoScenario } from "@/lib/demo/tiss-scenario";
import { CHECKOUT_WINDOW_MINUTES } from "@/lib/checkout/types";
import { canJoin, settleStatus, withFees, type PoolState } from "@/lib/pools/rules";
import { ApiError } from "./api";
import { demoCartKey, parseDemoCart } from "./cart";
import {
  POOL_CAPACITY_MAX,
  POOL_CAPACITY_MIN,
  POOL_DURATIONS_MINUTES,
  PULSE_MIN_PARTICIPANTS,
  type Pool,
  type PoolChange,
  type PoolCreate,
  type PoolList,
  type PoolResult,
  type PoolStatus,
  type PulseEvent,
  type PulseFeed,
} from "./pool-types";

export const DEMO_POOLS_KEY = "quad:demo-pools";
export const DEMO_POOLS_EVENT = "quad:demo-pools-change";

const MINUTE = 60_000;
/** Seeds return only after a quiet spell, so the demo never manufactures a stream of activity. */
const RESEED_AFTER_MS = 30 * MINUTE;
const KEEP_CLOSED_MS = 2 * 60 * MINUTE;

const record = z.object({
  id: z.string().min(1),
  restaurantId: z.string().min(1),
  hubId: z.string().min(1),
  capacity: z.number().int().min(POOL_CAPACITY_MIN).max(POOL_CAPACITY_MAX),
  closesAt: z.number().int(),
  /** Anonymous simulated students other than the viewer. */
  others: z.number().int().min(0),
  joined: z.boolean(),
  cancelled: z.boolean(),
  version: z.number().int().min(1),
});
type DemoPoolRecord = z.infer<typeof record>;

const store = z.object({
  v: z.literal(1),
  pools: z.array(record),
  /** requestId → pool id, so retries and double taps replay instead of repeating. */
  requests: z.record(z.string(), z.string()),
  events: z.array(
    z.object({
      id: z.string(),
      restaurantId: z.string(),
      hubId: z.string(),
      participants: z.number().int(),
      occurredAt: z.string(),
    }),
  ),
  seededAt: z.record(z.string(), z.number()),
});
type DemoStore = z.infer<typeof store>;

const EMPTY: DemoStore = { v: 1, pools: [], requests: {}, events: [], seededAt: {} };

function read(): DemoStore {
  try {
    const raw = window.localStorage.getItem(DEMO_POOLS_KEY);
    if (!raw) return structuredClone(EMPTY);
    const parsed = store.safeParse(JSON.parse(raw));
    return parsed.success ? parsed.data : structuredClone(EMPTY);
  } catch {
    return structuredClone(EMPTY);
  }
}

function write(next: DemoStore) {
  try {
    window.localStorage.setItem(DEMO_POOLS_KEY, JSON.stringify(next));
  } catch {
    throw new ApiError(0, "storage_unavailable", "Couldn't save in this browser. Try again.");
  }
  window.dispatchEvent(new Event(DEMO_POOLS_EVENT));
}

function newId() {
  return typeof crypto !== "undefined" && "randomUUID" in crypto
    ? crypto.randomUUID()
    : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
}

function participants(r: DemoPoolRecord) {
  return r.others + (r.joined ? 1 : 0);
}

// Status, joinability and fees come from Worker B's shared rules, as on the server.
function stateOf(r: DemoPoolRecord, now: number): PoolState {
  const base = {
    id: r.id,
    restaurantId: r.restaurantId,
    hubId: r.hubId,
    status: (r.cancelled ? "CANCELLED" : "OPEN") as PoolStatus,
    closesAt: new Date(r.closesAt).toISOString(),
    capacity: r.capacity,
    participants: participants(r),
    joined: r.joined,
    version: r.version,
  };
  return { ...base, status: settleStatus(base, new Date(now)) };
}

function statusOf(r: DemoPoolRecord, now: number): PoolStatus {
  return stateOf(r, now).status;
}

function toPool(s: DemoStore, r: DemoPoolRecord, now: number): Pool {
  const state = stateOf(r, now);
  const viewer = {
    otherActivePoolId: otherOpenMembership(s, r.hubId, r.id, now)?.id ?? null,
    cartRestaurantId: cartRestaurant(r.hubId),
  };
  const pool = withFees(state, canJoin(state, viewer, new Date(now)));
  return { ...pool, checkoutStatus: state.status === "LOCKED" && r.joined ? demoCheckoutStatus(r.id, r.closesAt, now) : null };
}

/**
 * Checkout status from the demo checkout store, read directly to avoid an
 * import cycle with demo-orders. A locked pool's checkout opens on lock.
 */
function demoCheckoutStatus(poolId: string, lockedAt: number, now: number): Pool["checkoutStatus"] {
  const windowMs = CHECKOUT_WINDOW_MINUTES * 60_000;
  try {
    const raw = JSON.parse(window.localStorage.getItem("quad:demo-orders") ?? "null") as {
      checkouts?: Record<string, { status: NonNullable<Pool["checkoutStatus"]> }>;
    } | null;
    const status = raw?.checkouts?.[poolId]?.status;
    if (status === "CONFIRMED" || status === "CANCELLED") return status;
    if (status && now < lockedAt + windowMs) return status;
  } catch {
    // Treat unreadable storage as a fresh checkout.
  }
  return now >= lockedAt + windowMs ? "CANCELLED" : "AWAITING_CONFIRMATION";
}

/** The viewer's other OPEN pool at this hub. Locked pools no longer block joining. */
function otherOpenMembership(s: DemoStore, hubId: string, poolId: string | null, now: number) {
  return s.pools.find((p) => p.hubId === hubId && p.id !== poolId && p.joined && statusOf(p, now) === "OPEN");
}

function cartRestaurant(hubId: string): string | null {
  try {
    const { cart } = parseDemoCart(window.localStorage.getItem(demoCartKey(hubId)));
    return cart.lines.length > 0 ? cart.restaurantId : null;
  } catch {
    return null;
  }
}

function restaurantName(restaurantId: string, hubId: string) {
  return getDemoCatalog(hubId)?.restaurants.find((r) => r.id === restaurantId)?.name ?? "another restaurant";
}

function assertCompatibleCart(hubId: string, restaurantId: string) {
  const current = cartRestaurant(hubId);
  if (current !== null && current !== restaurantId) {
    throw new ApiError(
      409,
      "cart_conflict",
      `Your cart has items from ${restaurantName(current, hubId)}. Change your cart or pick a matching pool.`,
    );
  }
}

function assertNoOtherMembership(s: DemoStore, hubId: string, poolId: string | null, now: number) {
  if (otherOpenMembership(s, hubId, poolId, now)) {
    throw new ApiError(409, "membership_conflict", "You're already in an open pool at this hub. Leave it first.");
  }
}

function recordEvent(s: DemoStore, r: DemoPoolRecord, now: number) {
  const count = participants(r);
  if (count < PULSE_MIN_PARTICIPANTS) return;
  s.events.unshift({
    id: newId(),
    restaurantId: r.restaurantId,
    hubId: r.hubId,
    participants: count,
    occurredAt: new Date(now).toISOString(),
  });
  s.events = s.events.slice(0, 50);
}

/**
 * TISS hubs with labeled sample pools, from Worker B's TISS scenario
 * (buildTissDemoScenario): restaurant, capacity, simulated students and
 * closing offset. Other TISS hubs stay empty.
 */
function tissSeeds(hubId: string, now: number) {
  return buildTissDemoScenario(new Date(now)).pools.filter((pool) => pool.hubId === hubId);
}

/** Labeled sample pools so the demo has something to join. Gate 2 and six TISS hubs; Hostel B stays empty. */
function seed(s: DemoStore, hubId: string, now: number) {
  const tiss = tissSeeds(hubId, now);
  if (hubId !== "gate-2" && tiss.length === 0) return;
  const last = s.seededAt[hubId];
  const hasOpen = s.pools.some((p) => p.hubId === hubId && statusOf(p, now) === "OPEN");
  if (last !== undefined && (hasOpen || now - last < RESEED_AFTER_MS)) return;
  s.seededAt[hubId] = now;
  if (tiss.length > 0) {
    s.pools.push(
      ...tiss.map((t) => ({
        id: `demo-${newId()}`,
        restaurantId: t.restaurantId,
        hubId,
        capacity: t.capacity,
        closesAt: Date.parse(t.closesAt),
        others: t.participants,
        joined: false,
        cancelled: false,
        version: 1,
      })),
    );
    return;
  }
  const samples: DemoPoolRecord[] = [
    {
      id: `demo-${newId()}`,
      restaurantId: "midnight-biryani",
      hubId,
      capacity: 4,
      closesAt: now + 12 * MINUTE,
      others: 1,
      joined: false,
      cancelled: false,
      version: 1,
    },
    {
      id: `demo-${newId()}`,
      restaurantId: "night-owl-rolls",
      hubId,
      capacity: 6,
      closesAt: now + 9 * MINUTE,
      others: 2,
      joined: false,
      cancelled: false,
      version: 1,
    },
  ];
  s.pools.push(...samples);
  // One earlier, already closed pool, so Pulse has history without implying live activity.
  s.events.unshift({
    id: newId(),
    restaurantId: "campus-dosa-co",
    hubId,
    participants: 3,
    occurredAt: new Date(now - 25 * MINUTE).toISOString(),
  });
}

function prune(s: DemoStore, now: number) {
  const keep = new Set<string>();
  s.pools = s.pools.filter((p) => {
    const ok = p.joined || now - p.closesAt < KEEP_CLOSED_MS;
    if (ok) keep.add(p.id);
    return ok;
  });
  for (const [requestId, poolId] of Object.entries(s.requests)) {
    if (!keep.has(poolId)) delete s.requests[requestId];
  }
  s.events = s.events.filter((e) => now - Date.parse(e.occurredAt) < KEEP_CLOSED_MS);
}

function find(s: DemoStore, id: string) {
  const r = s.pools.find((p) => p.id === id);
  if (!r) throw new ApiError(404, "unknown_pool", "That pool does not exist.");
  return r;
}

function result(s: DemoStore, r: DemoPoolRecord, now: number): PoolResult {
  return { pool: toPool(s, r, now), serverTime: new Date(now).toISOString() };
}

function change(id: string, body: PoolChange, apply: (s: DemoStore, r: DemoPoolRecord, now: number) => void) {
  const now = Date.now();
  const s = read();
  const r = find(s, id);
  // Deduplicate before version checks: a replayed request returns the current state.
  const replay = s.requests[body.requestId];
  if (replay === id) return result(s, r, now);
  if (replay !== undefined) {
    throw new ApiError(409, "request_conflict", "That request was already used for a different action.");
  }
  if (body.version !== r.version) {
    throw new ApiError(409, "stale_version", "This pool changed. We loaded the latest version.");
  }
  apply(s, r, now);
  r.version += 1;
  s.requests[body.requestId] = id;
  write(s);
  return result(s, r, now);
}

export const demoPools = {
  async list(hubId: string): Promise<PoolList> {
    const now = Date.now();
    const s = read();
    const before = JSON.stringify(s);
    seed(s, hubId, now);
    prune(s, now);
    if (JSON.stringify(s) !== before) write(s);
    const pools = s.pools
      .filter((p) => p.hubId === hubId)
      .map((p) => toPool(s, p, now))
      .filter((p) => p.status === "OPEN" || p.joined);
    return { pools, serverTime: new Date(now).toISOString() };
  },

  async get(id: string): Promise<PoolResult> {
    const now = Date.now();
    const s = read();
    return result(s, find(s, id), now);
  },

  async create(body: PoolCreate): Promise<PoolResult> {
    const now = Date.now();
    const s = read();
    const replay = s.requests[body.requestId];
    if (replay) return result(s, find(s, replay), now);

    const catalog = getDemoCatalog(body.hubId);
    if (!catalog) throw new ApiError(404, "unknown_hub", "Choose a pickup hub before creating this pool.");
    if (!catalog.restaurants.some((r) => r.id === body.restaurantId)) {
      throw new ApiError(422, "hub_not_served", "That restaurant doesn't deliver to this hub.");
    }
    if (
      !Number.isInteger(body.capacity) ||
      body.capacity < POOL_CAPACITY_MIN ||
      body.capacity > POOL_CAPACITY_MAX
    ) {
      throw new ApiError(400, "invalid_request", `Choose between ${POOL_CAPACITY_MIN} and ${POOL_CAPACITY_MAX} students.`);
    }
    if (!(POOL_DURATIONS_MINUTES as readonly number[]).includes(body.durationMinutes)) {
      throw new ApiError(400, "invalid_request", "Choose 5, 10 or 15 minutes.");
    }
    assertNoOtherMembership(s, body.hubId, null, now);
    assertCompatibleCart(body.hubId, body.restaurantId);

    const r: DemoPoolRecord = {
      id: `demo-${newId()}`,
      restaurantId: body.restaurantId,
      hubId: body.hubId,
      capacity: body.capacity,
      closesAt: now + body.durationMinutes * MINUTE,
      others: 0,
      joined: true,
      cancelled: false,
      version: 1,
    };
    s.pools.push(r);
    s.requests[body.requestId] = r.id;
    write(s);
    return result(s, r, now);
  },

  async join(id: string, body: PoolChange): Promise<PoolResult> {
    return change(id, body, (s, r, now) => {
      if (statusOf(r, now) !== "OPEN") throw new ApiError(409, "pool_closed", "Joining has closed for this pool.");
      if (r.joined) return;
      if (participants(r) >= r.capacity) throw new ApiError(409, "pool_full", "This pool just filled up.");
      assertNoOtherMembership(s, r.hubId, r.id, now);
      assertCompatibleCart(r.hubId, r.restaurantId);
      r.joined = true;
      recordEvent(s, r, now);
    });
  },

  async leave(id: string, body: PoolChange): Promise<PoolResult> {
    return change(id, body, (_s, r, now) => {
      if (statusOf(r, now) !== "OPEN") {
        throw new ApiError(409, "pool_closed", "This pool has closed, so membership can't change.");
      }
      if (!r.joined) throw new ApiError(409, "membership_conflict", "You're not in this pool.");
      r.joined = false;
      // The last departure cancels the pool. Your cart is kept.
      if (participants(r) === 0) r.cancelled = true;
    });
  },

  async pulse(hubId: string): Promise<PulseFeed> {
    const now = Date.now();
    const s = read();
    const before = JSON.stringify(s);
    seed(s, hubId, now);
    if (JSON.stringify(s) !== before) write(s);
    const events: PulseEvent[] = s.events.filter(
      (e) => e.hubId === hubId && e.participants >= PULSE_MIN_PARTICIPANTS && now - Date.parse(e.occurredAt) < KEEP_CLOSED_MS,
    );
    return { events };
  },
};
