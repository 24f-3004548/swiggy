/**
 * Zero-Wait client adapter. `http` calls Worker B's routes (see
 * `@/lib/scheduling/types`); `demo` is a
 * labeled browser simulation with the same shapes, scoped to one owner (demo
 * visitor or account) in localStorage. Account mode falls back to the demo
 * only when the endpoints don't exist yet, and the UI then says "Simulated".
 *
 * Also exports the campus clock (Asia/Kolkata) and the fallback helper that
 * the routines adapter reuses.
 */
import { z } from "zod";
import { DEMO_RESTAURANTS, findDemoHub, getDemoCatalog } from "@/lib/marketplace/demo-catalog";
import { ApiError, request } from "./api";
import { MAX_LINE_QUANTITY, quoteEntries } from "./cart";
import type { CartLine } from "./types";
import type {
  Reservation,
  ReservationChange,
  ReservationCreate,
  ReservationList,
  ReservationResponse,
  ReservationStatus,
  ReserveConflict,
  ReserveConflictCode,
  Slot,
  SlotList,
  SlotStatus,
} from "./zero-wait-types";

// ---- Campus clock ---------------------------------------------------------

export const CAMPUS_TIME_ZONE = "Asia/Kolkata";
export const CAMPUS_TIME_LABEL = "IST";
const MINUTE = 60_000;
/** India has no daylight saving time, so a fixed offset is exact. */
const IST_OFFSET_MS = 330 * MINUTE;

/** YYYY-MM-DD on the campus calendar. */
export function campusDate(ms: number): string {
  return new Date(ms + IST_OFFSET_MS).toISOString().slice(0, 10);
}

/** Minutes since campus midnight. */
export function campusMinutes(ms: number): number {
  const d = new Date(ms + IST_OFFSET_MS);
  return d.getUTCHours() * 60 + d.getUTCMinutes();
}

/** Epoch ms for a campus date and minutes after midnight. */
export function campusInstant(date: string, minutes: number): number {
  return Date.parse(`${date}T00:00:00Z`) - IST_OFFSET_MS + minutes * MINUTE;
}

/** 0 = Sunday … 6 = Saturday, for a campus date. */
export function campusWeekday(date: string): number {
  return new Date(`${date}T00:00:00Z`).getUTCDay();
}

export function addDays(date: string, days: number): string {
  return new Date(Date.parse(`${date}T00:00:00Z`) + days * 24 * 60 * MINUTE).toISOString().slice(0, 10);
}

export function parseHHmm(value: string | null | undefined): number | null {
  const match = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(value ?? "");
  return match ? Number(match[1]) * 60 + Number(match[2]) : null;
}

export function toHHmm(minutes: number): string {
  const m = ((minutes % 1440) + 1440) % 1440;
  return `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
}

const clockFormat = new Intl.DateTimeFormat("en-IN", { timeZone: CAMPUS_TIME_ZONE, hour: "numeric", minute: "2-digit" });
const dayFormat = new Intl.DateTimeFormat("en-IN", { timeZone: "UTC", weekday: "short", day: "numeric", month: "short" });

/** "1:05 pm" in campus time. */
export function formatCampusClock(at: string | number): string {
  return clockFormat.format(typeof at === "number" ? at : Date.parse(at));
}

export function formatCampusRange(from: string, to: string): string {
  return `${formatCampusClock(from)}–${formatCampusClock(to)}`;
}

/** "Tue, 22 Dec" for a campus date. */
export function formatCampusDay(date: string): string {
  return dayFormat.format(new Date(`${date}T00:00:00Z`));
}

/** "1:05 pm" for minutes after campus midnight. */
export function formatMinutes(minutes: number): string {
  return formatCampusClock(campusInstant("2026-01-01", minutes));
}

// ---- Fallback while Worker B's routes don't exist -------------------------

/** A missing route (HTML 404) or an unconfigured service, not a domain 404. */
export function isMissingEndpoint(error: unknown): boolean {
  if (!(error instanceof ApiError)) return false;
  return error.status === 501 || error.status === 503 || (error.status === 404 && error.code === "http_404");
}

const fallenBack = new Set<string>();
const fallbackListeners = new Set<() => void>();

export function subscribeFallback(onChange: () => void) {
  fallbackListeners.add(onChange);
  return () => {
    fallbackListeners.delete(onChange);
  };
}

export function hasFallenBack(key: string): boolean {
  return fallenBack.has(key);
}

type AnyFn = (...args: never[]) => Promise<unknown>;

/**
 * Wraps an http adapter so a missing endpoint switches this owner to the demo
 * simulation for the rest of the page session. The switch is announced so the
 * UI can label everything "Simulated".
 */
export function withDemoFallback<A extends { kind: "http" | "demo" }>(key: string, http: A, demo: A): A {
  const wrapped: Record<string, unknown> = { kind: "http" };
  for (const name of Object.keys(http) as (keyof A & string)[]) {
    const h = http[name];
    if (typeof h !== "function") continue;
    const d = demo[name] as unknown as AnyFn;
    wrapped[name] = async (...args: never[]) => {
      if (fallenBack.has(key)) return d(...args);
      try {
        return await (h as unknown as AnyFn)(...args);
      } catch (error) {
        if (!isMissingEndpoint(error)) throw error;
        fallenBack.add(key);
        fallbackListeners.forEach((listener) => listener());
        return d(...args);
      }
    };
  }
  return wrapped as A;
}

export function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** Simulated network latency, so loading states are real. */
export function demoLatency() {
  return sleep(180 + Math.floor(Math.random() * 220));
}

export function newDemoId(prefix: string) {
  const random =
    typeof crypto !== "undefined" && "randomUUID" in crypto
      ? crypto.randomUUID().slice(0, 8)
      : Math.random().toString(36).slice(2, 10);
  return `${prefix}-${random}`;
}

// ---- Adapter interface ----------------------------------------------------

export type SlotQuery = { hubId: string; restaurantId: string; date: string };

export type ZeroWaitAdapter = {
  kind: "http" | "demo";
  listSlots: (query: SlotQuery) => Promise<SlotList>;
  reserve: (body: ReservationCreate) => Promise<Reservation>;
  list: () => Promise<ReservationList>;
  get: (id: string) => Promise<Reservation>;
  cancel: (id: string, body: ReservationChange) => Promise<Reservation>;
  respond: (id: string, body: ReservationResponse) => Promise<Reservation>;
};

const path = (id: string) => `/api/zero-wait/reservations/${encodeURIComponent(id)}`;

export const httpZeroWaitAdapter: ZeroWaitAdapter = {
  kind: "http",
  listSlots: ({ hubId, restaurantId, date }) =>
    request<SlotList>(
      `/api/zero-wait/slots?hubId=${encodeURIComponent(hubId)}&restaurantId=${encodeURIComponent(restaurantId)}&date=${encodeURIComponent(date)}`,
    ),
  reserve: (body) => request<Reservation>("/api/zero-wait/reservations", { method: "POST", json: body }),
  list: () => request<ReservationList>("/api/zero-wait/reservations"),
  get: (id) => request<Reservation>(path(id)),
  cancel: (id, body) => request<Reservation>(`${path(id)}/cancel`, { method: "POST", json: body }),
  respond: (id, body) => request<Reservation>(`${path(id)}/respond`, { method: "POST", json: body }),
};

// ---- Demo simulation ------------------------------------------------------

export const DEMO_ZERO_WAIT_PREFIX = "quad:demo-zero-wait:";
export const DEMO_ZERO_WAIT_EVENT = "quad:demo-zero-wait-change";

/** Slots run every ten minutes through the campus day. */
export const SLOT_MINUTES = 10;
const FIRST_SLOT = 7 * 60 + 30;
const LAST_SLOT = 23 * 60 + 50;
/** A slot closes this long before it starts, so the kitchen has time to cook. */
export const LEAD_MINUTES = 20;
/** Arrival estimate around the start of the pickup window. */
const ARRIVAL_BEFORE = 4;
const ARRIVAL_AFTER = 6;
const BOOKABLE_DAYS = 7;

/** Restaurants that aren't taking scheduled orders in the simulation. */
const UNAVAILABLE_RESTAURANTS = new Set(["sweet-tooth"]);

/**
 * Seeded lunch-hour cases so every state can be seen and tested:
 * 13:00 nearly full, 13:10 full, 13:20 one left but taken by another student
 * on the first attempt, and 13:30 delayed after booking.
 */
const NEARLY_FULL = 13 * 60;
const FULL = 13 * 60 + 10;
const CONTENDED = 13 * 60 + 20;
const DELAYED = 13 * 60 + 30;
const DELAY_MINUTES = 15;

const lineShape = z.object({ itemId: z.string().min(1), quantity: z.number().int().min(1).max(MAX_LINE_QUANTITY) });

const recordShape = z.object({
  id: z.string(),
  slotId: z.string(),
  /** The slot booked originally, when the student accepted a delayed move. */
  originalSlotId: z.string().nullable(),
  hubId: z.string(),
  restaurantId: z.string(),
  lines: z.array(lineShape).min(1),
  cancelled: z.boolean(),
  delayDecision: z.enum(["pending", "accepted", "declined"]).nullable(),
  createdAt: z.number().int(),
  cancelledAt: z.number().int().nullable(),
  version: z.number().int().min(1),
});
type DemoRecord = z.infer<typeof recordShape>;

const storeShape = z.object({
  v: z.literal(1),
  /** Capacity taken by this owner's reservations, by slot ID. */
  booked: z.record(z.string(), z.number().int().min(0)),
  /** Slots whose last place another (simulated) student took. */
  contended: z.array(z.string()),
  reservations: z.array(recordShape),
  /** requestId → reservation ID, so retries replay instead of repeating. */
  requests: z.record(z.string(), z.string()),
  /** Test hook: the next reservation is saved but its response is "lost". */
  failNext: z.enum(["reserve"]).nullable().optional(),
});
type DemoStore = z.infer<typeof storeShape>;

const EMPTY_STORE: DemoStore = { v: 1, booked: {}, contended: [], reservations: [], requests: {}, failNext: null };

function hash(text: string): number {
  let h = 2166136261;
  for (let i = 0; i < text.length; i += 1) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

type SlotKey = { restaurantId: string; hubId: string; date: string; minutes: number };

function slotId(k: SlotKey) {
  return `${k.restaurantId}~${k.hubId}~${k.date}~${toHHmm(k.minutes)}`;
}

function parseSlotId(id: string): SlotKey | null {
  const [restaurantId, hubId, date, time] = id.split("~");
  const minutes = parseHHmm(time);
  if (!restaurantId || !hubId || !date || minutes === null || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return null;
  return { restaurantId, hubId, date, minutes };
}

/** Simulated base load from other students: deterministic, so the demo is stable. */
function baseLoad(k: SlotKey): { capacity: number; booked: number } {
  if (k.minutes === NEARLY_FULL) return { capacity: 8, booked: 6 };
  if (k.minutes === FULL) return { capacity: 8, booked: 8 };
  if (k.minutes === CONTENDED) return { capacity: 6, booked: 5 };
  if (k.minutes === DELAYED) return { capacity: 8, booked: 3 };
  const h = hash(`${k.restaurantId}|${k.hubId}|${k.date}|${k.minutes}`);
  const capacity = 4 + (h % 5);
  if (h % 13 === 0) return { capacity, booked: capacity };
  if (h % 7 === 0) return { capacity, booked: capacity - 1 - ((h >>> 4) % 2) };
  return { capacity, booked: (h >>> 3) % (capacity - 2) };
}

function buildSlot(store: DemoStore, k: SlotKey, now: number): Slot {
  const id = slotId(k);
  const base = baseLoad(k);
  const booked = base.booked + (store.booked[id] ?? 0) + (store.contended.includes(id) ? 1 : 0);
  const remaining = Math.max(0, base.capacity - booked);
  const start = campusInstant(k.date, k.minutes);
  let status: SlotStatus;
  if (start - LEAD_MINUTES * MINUTE <= now) status = "expired";
  else if (remaining === 0) status = "full";
  else if (remaining <= 2) status = "limited";
  else status = "open";
  return {
    id,
    startsAt: new Date(start).toISOString(),
    endsAt: new Date(start + SLOT_MINUTES * MINUTE).toISOString(),
    capacity: base.capacity,
    remaining,
    status,
    estimatedArrival: {
      from: new Date(start - ARRIVAL_BEFORE * MINUTE).toISOString(),
      to: new Date(start + ARRIVAL_AFTER * MINUTE).toISOString(),
    },
    simulated: true,
  };
}

function shiftWindow(w: { from: string; to: string }, minutes: number) {
  return {
    from: new Date(Date.parse(w.from) + minutes * MINUTE).toISOString(),
    to: new Date(Date.parse(w.to) + minutes * MINUTE).toISOString(),
  };
}

function bookable(slot: Slot) {
  return slot.status === "open" || slot.status === "limited";
}

/** The first bookable slot after `k`, used to propose a move after a delay. */
function nextOpenSlot(store: DemoStore, k: SlotKey, afterMinutes: number, now: number): Slot | null {
  for (let m = k.minutes + afterMinutes; m <= LAST_SLOT; m += SLOT_MINUTES) {
    const slot = buildSlot(store, { ...k, minutes: m }, now);
    if (bookable(slot)) return slot;
  }
  return null;
}

/** 409 with the nearest bookable windows, shaped like the server's ReserveConflict. */
function conflict(store: DemoStore, k: SlotKey, now: number, code: ReserveConflictCode, message: string) {
  const alternatives: Slot[] = [];
  for (let m = FIRST_SLOT; m <= LAST_SLOT; m += SLOT_MINUTES) {
    if (m === k.minutes) continue;
    const slot = buildSlot(store, { ...k, minutes: m }, now);
    if (bookable(slot)) alternatives.push(slot);
  }
  alternatives.sort((a, b) => Math.abs(campusMinutes(Date.parse(a.startsAt)) - k.minutes) - Math.abs(campusMinutes(Date.parse(b.startsAt)) - k.minutes));
  const body: ReserveConflict = { error: { code, message }, alternatives: alternatives.slice(0, 3) };
  return new ApiError(409, code, message, body);
}

function restaurantName(id: string) {
  return DEMO_RESTAURANTS.find((r) => r.id === id)?.name ?? "Restaurant";
}

function hubOf(hubId: string) {
  const hub = findDemoHub(hubId)?.hub;
  return hub
    ? { id: hub.id, name: hub.name, location: hub.location, access: hub.access }
    : { id: hubId, name: "Pickup hub", location: "", access: "" };
}

function priceLines(hubId: string, lines: CartLine[]) {
  const catalog = getDemoCatalog(hubId);
  const items = new Map(catalog?.items.map((item) => [item.id, item]) ?? []);
  const priced = lines.map((line) => ({ line, item: items.get(line.itemId) }));
  return priced;
}

function toReservation(store: DemoStore, r: DemoRecord, now: number): Reservation {
  const key = parseSlotId(r.slotId)!;
  const slot = buildSlot(store, key, now);
  const priced = priceLines(r.hubId, r.lines).flatMap(({ line, item }) => (item ? [{ line, item }] : []));
  const totals = quoteEntries(priced.map(({ line, item }) => ({ item, quantity: line.quantity })))!;
  const start = Date.parse(slot.startsAt);

  let status: ReservationStatus;
  let delay: Reservation["delay"] = null;
  let proposedChange: Reservation["proposedChange"] = null;
  const delayed = key.minutes === DELAYED && r.delayDecision !== "accepted" && !r.cancelled;
  if (r.cancelled) status = "cancelled";
  else if (delayed) {
    const revisedArrival = shiftWindow(slot.estimatedArrival, DELAY_MINUTES);
    delay = { minutes: DELAY_MINUTES, reason: "The kitchen is running behind on lunch orders.", revisedArrival };
    if (r.delayDecision === "pending") {
      const next = nextOpenSlot(store, key, DELAY_MINUTES + 5, now);
      proposedChange = next
        ? { slot: next, reason: "The restaurant can have your order ready for this later window instead." }
        : null;
    }
    status = now >= Date.parse(revisedArrival.from) ? "ready" : "delayed";
  } else if (now < start - LEAD_MINUTES * MINUTE) status = "reserved";
  else if (now < Date.parse(slot.estimatedArrival.from)) status = "preparing";
  else status = "ready";

  return {
    id: r.id,
    status,
    // A booked slot reports its own capacity; it is never "expired" to its owner.
    slot: slot.status === "expired" ? { ...slot, status: slot.remaining === 0 ? "full" : "open" } : slot,
    hub: hubOf(r.hubId),
    restaurant: { id: r.restaurantId, name: restaurantName(r.restaurantId) },
    lines: priced.map(({ line, item }) => ({ ...line, name: item.name, pricePaise: item.pricePaise })),
    totals,
    delay,
    proposedChange,
    // Owner only, from ready until collected. Derived per reservation so it is stable.
    pickupCode: status === "ready" ? String(1000 + (hash(`code|${r.id}`) % 9000)) : null,
    createdAt: new Date(r.createdAt).toISOString(),
    cancelledAt: r.cancelledAt === null ? null : new Date(r.cancelledAt).toISOString(),
    version: r.version,
    simulated: true,
  };
}

function checkRestaurant(restaurantId: string, hubId: string) {
  const restaurant = DEMO_RESTAURANTS.find((r) => r.id === restaurantId);
  const hub = findDemoHub(hubId)?.hub;
  if (!hub) throw new ApiError(404, "unknown_hub", "That pickup hub isn't available.");
  if (!restaurant) throw new ApiError(404, "unknown_restaurant", "That restaurant isn't available.");
  if (UNAVAILABLE_RESTAURANTS.has(restaurantId)) {
    throw new ApiError(409, "restaurant_unavailable", `${restaurant.name} isn't taking scheduled orders today.`);
  }
  if (!restaurant.hubIds.includes(hubId)) {
    throw new ApiError(409, "hub_not_served", `${restaurant.name} doesn't deliver to ${hub.name} yet.`);
  }
}

function checkDate(date: string, now: number) {
  const today = campusDate(now);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || date < today || date > addDays(today, BOOKABLE_DAYS - 1)) {
    throw new ApiError(400, "invalid_request", "Choose a day in the next week.");
  }
}

/** One demo store per owner, so accounts and the demo visitor never share reservations. */
export function createDemoZeroWaitAdapter(scope: string): ZeroWaitAdapter {
  const key = `${DEMO_ZERO_WAIT_PREFIX}${scope}`;

  const read = (): DemoStore => {
    try {
      const parsed = storeShape.safeParse(JSON.parse(window.localStorage.getItem(key) ?? "null"));
      return parsed.success ? parsed.data : structuredClone(EMPTY_STORE);
    } catch {
      return structuredClone(EMPTY_STORE);
    }
  };
  const write = (next: DemoStore) => {
    try {
      window.localStorage.setItem(key, JSON.stringify(next));
    } catch {
      throw new ApiError(0, "storage_unavailable", "Couldn't save in this browser. Try again.");
    }
    window.dispatchEvent(new Event(DEMO_ZERO_WAIT_EVENT));
  };
  const find = (store: DemoStore, id: string) => {
    const record = store.reservations.find((r) => r.id === id);
    if (!record) throw new ApiError(404, "unknown_reservation", "This reservation isn't available.");
    return record;
  };
  const replay = (store: DemoStore, requestId: string) => {
    const id = store.requests[requestId];
    const record = id ? store.reservations.find((r) => r.id === id) : undefined;
    return record ? toReservation(store, record, Date.now()) : null;
  };
  const checkVersion = (record: DemoRecord, version: number) => {
    if (record.version !== version) {
      throw new ApiError(409, "stale_version", "This reservation changed. Review the latest details.");
    }
  };

  return {
    kind: "demo",

    async listSlots({ hubId, restaurantId, date }) {
      await demoLatency();
      const now = Date.now();
      checkRestaurant(restaurantId, hubId);
      checkDate(date, now);
      const store = read();
      const slots: Slot[] = [];
      for (let m = FIRST_SLOT; m <= LAST_SLOT; m += SLOT_MINUTES) {
        slots.push(buildSlot(store, { restaurantId, hubId, date, minutes: m }, now));
      }
      return { slots, serverTime: new Date(now).toISOString() };
    },

    async reserve(body) {
      await demoLatency();
      const now = Date.now();
      const store = read();
      const replayed = replay(store, body.requestId);
      if (replayed) return replayed;

      const k = parseSlotId(body.slotId);
      if (!k || k.hubId !== body.hubId || k.restaurantId !== body.restaurantId) {
        throw new ApiError(400, "invalid_request", "That pickup window doesn't match this restaurant and hub.");
      }
      checkRestaurant(body.restaurantId, body.hubId);
      checkDate(k.date, now);
      if (body.lines.length === 0 || body.lines.some((l) => !lineShape.safeParse(l).success)) {
        throw new ApiError(400, "invalid_request", "Add at least one item.");
      }
      const priced = priceLines(body.hubId, body.lines);
      if (priced.some(({ item }) => !item || item.restaurantId !== body.restaurantId)) {
        throw new ApiError(400, "unknown_item", "Some items aren't on this restaurant's menu.");
      }
      if (priced.some(({ item }) => !item!.available)) {
        throw new ApiError(409, "item_unavailable", "Some items are no longer available.");
      }

      // Recheck capacity at reservation time; the list the student saw may be stale.
      const slot = buildSlot(store, k, now);
      if (slot.status === "expired") throw conflict(store, k, now, "slot_expired", "That window has closed for new orders.");
      if (slot.status === "full") throw conflict(store, k, now, "slot_full", "That window just filled up.");
      if (k.minutes === CONTENDED && !store.contended.includes(body.slotId)) {
        // Another student took the last place a moment earlier.
        store.contended.push(body.slotId);
        write(store);
        throw conflict(store, k, now, "slot_full", "Another student took the last place in that window.");
      }
      const clash = store.reservations.find((r) => {
        if (r.cancelled) return false;
        const other = parseSlotId(r.slotId);
        return other && other.date === k.date && other.minutes === k.minutes;
      });
      if (clash) {
        throw new ApiError(409, "already_reserved", "You already have a pickup reserved in that window.");
      }

      const record: DemoRecord = {
        id: newDemoId("zw"),
        slotId: body.slotId,
        originalSlotId: null,
        hubId: body.hubId,
        restaurantId: body.restaurantId,
        lines: body.lines.map((l) => ({ itemId: l.itemId, quantity: l.quantity })),
        cancelled: false,
        delayDecision: k.minutes === DELAYED ? "pending" : null,
        createdAt: now,
        cancelledAt: null,
        version: 1,
      };
      store.reservations.push(record);
      store.booked[body.slotId] = (store.booked[body.slotId] ?? 0) + 1;
      store.requests[body.requestId] = record.id;
      const lose = store.failNext === "reserve";
      store.failNext = null;
      write(store);
      if (lose) throw new ApiError(0, "network", "Couldn't reach Quad. Check your connection and try again.");
      return toReservation(store, record, now);
    },

    async list() {
      await demoLatency();
      const store = read();
      const now = Date.now();
      return {
        serverTime: new Date(now).toISOString(),
        reservations: store.reservations
          .map((r) => toReservation(store, r, now))
          .sort((a, b) => a.slot.startsAt.localeCompare(b.slot.startsAt)),
      };
    },

    async get(id) {
      await demoLatency();
      const store = read();
      return toReservation(store, find(store, id), Date.now());
    },

    async cancel(id, body) {
      await demoLatency();
      const store = read();
      const replayed = replay(store, body.requestId);
      if (replayed) return replayed;
      const record = find(store, id);
      checkVersion(record, body.version);
      const now = Date.now();
      const current = toReservation(store, record, now);
      if (current.status !== "reserved" && current.status !== "delayed") {
        throw new ApiError(409, "not_cancellable", "The restaurant has started on this order, so it can't be cancelled here.");
      }
      record.cancelled = true;
      record.cancelledAt = now;
      record.version += 1;
      // Release capacity so another student can take the window.
      store.booked[record.slotId] = Math.max(0, (store.booked[record.slotId] ?? 1) - 1);
      store.requests[body.requestId] = record.id;
      write(store);
      return toReservation(store, record, now);
    },

    async respond(id, body) {
      await demoLatency();
      const store = read();
      const replayed = replay(store, body.requestId);
      if (replayed) return replayed;
      const record = find(store, id);
      checkVersion(record, body.version);
      const now = Date.now();
      const current = toReservation(store, record, now);
      if (!current.proposedChange) {
        throw new ApiError(409, "no_proposed_change", "There's no change waiting for your answer.");
      }
      if (body.accept) {
        const proposed = current.proposedChange.slot;
        const fresh = buildSlot(store, parseSlotId(proposed.id)!, now);
        if (!bookable(fresh)) {
          throw new ApiError(409, "slot_full", "That window just filled up. Your original window is unchanged.");
        }
        store.booked[record.slotId] = Math.max(0, (store.booked[record.slotId] ?? 1) - 1);
        store.booked[proposed.id] = (store.booked[proposed.id] ?? 0) + 1;
        record.originalSlotId = record.slotId;
        record.slotId = proposed.id;
        record.delayDecision = "accepted";
      } else {
        record.delayDecision = "declined";
      }
      record.version += 1;
      store.requests[body.requestId] = record.id;
      write(store);
      return toReservation(store, record, now);
    },
  };
}

// ---- Food Guide: demo window suggestions ------------------------------------

export type DemoWindowState = "open" | "limited" | "full";

export type DemoWindowSuggestion = {
  slotId: string;
  hubId: string;
  restaurantId: string;
  restaurantName: string;
  /** Campus date (YYYY-MM-DD) and "HH:mm", for the /zero-wait prefill. */
  date: string;
  time: string;
  startsAt: string;
  endsAt: string;
  estimatedArrival: { from: string; to: string };
  state: DemoWindowState;
  remaining: number;
  simulated: true;
};

export type DemoWindowPlan = {
  /** Up to `limit` bookable windows, nearest the desired time first. */
  windows: DemoWindowSuggestion[];
  /** The window at exactly the desired time, when it is full. */
  full: DemoWindowSuggestion | null;
  /** Restaurants not taking scheduled orders. */
  unavailable: { restaurantId: string; restaurantName: string }[];
  /** The viewer's own reservations at this hub that are running late. */
  delayed: { reservationId: string; restaurantName: string; revisedFrom: string; revisedTo: string }[];
  /** The campus "HH:mm" the windows were matched against. */
  desiredTime: string;
};

function suggestion(store: DemoStore, k: SlotKey, now: number): DemoWindowSuggestion {
  const slot = buildSlot(store, k, now);
  return {
    slotId: slot.id,
    hubId: k.hubId,
    restaurantId: k.restaurantId,
    restaurantName: restaurantName(k.restaurantId),
    date: k.date,
    time: toHHmm(k.minutes),
    startsAt: slot.startsAt,
    endsAt: slot.endsAt,
    estimatedArrival: slot.estimatedArrival,
    state: slot.status === "limited" ? "limited" : slot.status === "full" || slot.status === "expired" ? "full" : "open",
    remaining: slot.remaining,
    simulated: true,
  };
}

/**
 * Read-only Zero-Wait windows for Food Guide in the browser demo, computed from
 * the same simulation the /zero-wait page uses. Never reserves anything.
 * `desiredTime` is a campus "HH:mm"; without one the next half hour is used.
 */
export function suggestDemoWindows({
  scope,
  hubId,
  restaurantIds,
  desiredTime,
  now = Date.now(),
  limit = 3,
}: {
  scope: string;
  hubId: string;
  restaurantIds: string[];
  desiredTime: string | null;
  now?: number;
  limit?: number;
}): DemoWindowPlan {
  let store: DemoStore;
  try {
    const parsed = storeShape.safeParse(JSON.parse(window.localStorage.getItem(`${DEMO_ZERO_WAIT_PREFIX}${scope}`) ?? "null"));
    store = parsed.success ? parsed.data : structuredClone(EMPTY_STORE);
  } catch {
    store = structuredClone(EMPTY_STORE);
  }
  const hub = findDemoHub(hubId)?.hub;
  const nowMinutes = campusMinutes(now);
  const fallback = Math.ceil((nowMinutes + 30) / SLOT_MINUTES) * SLOT_MINUTES;
  const desired = parseHHmm(desiredTime) ?? Math.min(LAST_SLOT, Math.max(FIRST_SLOT, fallback));
  // Round to the slot grid.
  const target = Math.round(desired / SLOT_MINUTES) * SLOT_MINUTES;
  const today = campusDate(now);
  const leadCutoff = nowMinutes + LEAD_MINUTES;
  const date = target > leadCutoff ? today : addDays(today, 1);

  const plan: DemoWindowPlan = { windows: [], full: null, unavailable: [], delayed: [], desiredTime: toHHmm(target) };
  if (!hub) return plan;

  const unique = [...new Set(restaurantIds)];
  const candidates: { s: DemoWindowSuggestion; distance: number }[] = [];
  for (const restaurantId of unique) {
    const restaurant = DEMO_RESTAURANTS.find((r) => r.id === restaurantId);
    if (!restaurant || !restaurant.hubIds.includes(hubId)) continue;
    if (UNAVAILABLE_RESTAURANTS.has(restaurantId)) {
      plan.unavailable.push({ restaurantId, restaurantName: restaurant.name });
      continue;
    }
    const exact = suggestion(store, { restaurantId, hubId, date, minutes: target }, now);
    if (exact.state === "full" && !plan.full && target >= FIRST_SLOT && target <= LAST_SLOT) plan.full = exact;
    let best: { s: DemoWindowSuggestion; distance: number } | null = null;
    for (let m = FIRST_SLOT; m <= LAST_SLOT; m += SLOT_MINUTES) {
      const s = suggestion(store, { restaurantId, hubId, date, minutes: m }, now);
      const slot = buildSlot(store, { restaurantId, hubId, date, minutes: m }, now);
      if (!bookable(slot)) continue;
      // Prefer open windows over "few left" at the same distance.
      const distance = Math.abs(m - target) * 2 + (s.state === "limited" ? 1 : 0);
      if (!best || distance < best.distance) best = { s, distance };
    }
    if (best) candidates.push(best);
  }
  candidates.sort((a, b) => a.distance - b.distance);
  plan.windows = candidates.slice(0, limit).map((c) => c.s);

  for (const record of store.reservations) {
    if (record.hubId !== hubId || record.cancelled) continue;
    const reservation = toReservation(store, record, now);
    if (reservation.status === "delayed" && reservation.delay) {
      plan.delayed.push({
        reservationId: record.id,
        restaurantName: reservation.restaurant.name,
        revisedFrom: reservation.delay.revisedArrival.from,
        revisedTo: reservation.delay.revisedArrival.to,
      });
    }
  }
  return plan;
}
