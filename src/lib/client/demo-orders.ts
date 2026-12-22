/**
 * Demo checkout and orders: a browser-only simulation of Worker B's Round 4
 * API, using B's AutoSplit module so the math matches the server. The other
 * students are the pool's anonymous simulated members: they accept either
 * split, confirm and pay as soon as it's their turn, and collect their bags
 * when the delivery reaches the hub. Nothing is charged or sent.
 */
import { z } from "zod";
import { autoSplit, offerDiscount, type PricedLine } from "@/lib/checkout/autosplit";
import { getDemoCatalog } from "@/lib/marketplace/demo-catalog";
import { DEMO_CAMPUS } from "@/lib/demo/fixture";
import { getDeliveryFeePerStudent } from "@/lib/pricing";
import { ApiError } from "./api";
import { demoCartKey, parseDemoCart } from "./cart";
import { demoPools } from "./demo-pools";
import {
  CHECKOUT_WINDOW_MINUTES,
  MAX_PORTIONS,
  ORDER_SCHEDULE_MINUTES,
  PICKUP_MAX_ATTEMPTS,
  type Checkout,
  type CheckoutResult,
  type Order,
  type OrderList,
  type OrderResult,
  type OrderStatus,
  type ParticipantState,
  type PickupAssistance,
  type Share,
  type SplitMode,
} from "./order-types";
import type { CatalogItem } from "./types";

export const DEMO_ORDERS_KEY = "quad:demo-orders";
export const DEMO_ORDERS_EVENT = "quad:demo-orders-change";

const VIEWER = "student-you";
const MINUTE = 60_000;
/** Portions the simulated student keeps of the dish they share, and claims of one the viewer shares. */
const SIMULATED_OWNER_PORTIONS = 2;
const SIMULATED_CLAIM = 1;

const lineSchema = z.object({ itemId: z.string(), quantity: z.number().int().min(1) });
const checkoutRecord = z.object({
  poolId: z.string(),
  restaurantId: z.string(),
  hubId: z.string(),
  lockedAt: z.number(),
  ids: z.array(z.string()),
  lines: z.record(z.string(), z.array(lineSchema)),
  shared: z.array(
    z.object({
      itemId: z.string(),
      quantity: z.number().int(),
      owner: z.string(),
      portions: z.record(z.string(), z.number().int()),
    }),
  ),
  equalVotes: z.record(z.string(), z.boolean()),
  states: z.record(z.string(), z.enum(["PENDING", "CONFIRMED", "PAID", "WITHDRAWN"])),
  status: z.enum(["AWAITING_CONFIRMATION", "AWAITING_PAYMENT", "CONFIRMED", "CANCELLED"]),
  version: z.number().int(),
  quoteVersion: z.number().int(),
  previousShare: z.object({ quoteVersion: z.number().int(), totalPaise: z.number().int() }).nullable(),
  changeReason: z.string().nullable(),
  orderId: z.string().nullable(),
});
type CheckoutRecord = z.infer<typeof checkoutRecord>;

const orderRecord = z.object({
  id: z.string(),
  poolId: z.string(),
  restaurantId: z.string(),
  hubId: z.string(),
  createdAt: z.number(),
  participants: z.number().int(),
  quoteVersion: z.number().int(),
  share: z.unknown(),
  splitMode: z.enum(["ITEMIZED", "EQUAL"]),
  paymentReference: z.string(),
  bagTag: z.string(),
  pickupCode: z.string(),
  collectedAt: z.number().nullable(),
  attemptsRemaining: z.number().int(),
  assistance: z.enum(["NONE", "STEP_FREE", "STAFF_HANDOFF", "ALTERNATE_HUB"]),
  alternateHubId: z.string().nullable(),
  updatedAt: z.number(),
});
type OrderRecord = z.infer<typeof orderRecord>;

const store = z.object({
  v: z.literal(2),
  checkouts: z.record(z.string(), checkoutRecord),
  orders: z.record(z.string(), orderRecord),
  requests: z.record(z.string(), z.string()),
});
type Store = z.infer<typeof store>;

function read(): Store {
  try {
    const parsed = store.safeParse(JSON.parse(window.localStorage.getItem(DEMO_ORDERS_KEY) ?? "null"));
    if (parsed.success) return parsed.data;
  } catch {
    // Fall through to a fresh store.
  }
  return { v: 2, checkouts: {}, orders: {}, requests: {} };
}

function write(next: Store) {
  try {
    window.localStorage.setItem(DEMO_ORDERS_KEY, JSON.stringify(next));
  } catch {
    throw new ApiError(0, "storage_unavailable", "Couldn't save in this browser. Try again.");
  }
  window.dispatchEvent(new Event(DEMO_ORDERS_EVENT));
}

function randomInt(max: number) {
  const values = new Uint32Array(1);
  crypto.getRandomValues(values);
  return values[0] % max;
}

function menu(hubId: string, restaurantId: string): CatalogItem[] {
  return (getDemoCatalog(hubId)?.items ?? []).filter((i) => i.restaurantId === restaurantId && i.available);
}

function priced(items: Map<string, CatalogItem>, itemId: string, quantity: number): PricedLine | null {
  const item = items.get(itemId);
  return item
    ? {
        itemId,
        name: item.name,
        quantity,
        unitPricePaise: item.pricePaise,
        unitPackagingPaise: item.packagingPaise,
        unitTaxPaise: item.taxPaise,
      }
    : null;
}

function active(r: CheckoutRecord) {
  return r.ids.filter((id) => r.states[id] !== "WITHDRAWN");
}

function effectiveMode(r: CheckoutRecord): SplitMode {
  const ids = active(r);
  return ids.length > 0 && ids.every((id) => r.equalVotes[id]) ? "EQUAL" : "ITEMIZED";
}

function compute(r: CheckoutRecord) {
  const ids = active(r);
  const items = new Map(menu(r.hubId, r.restaurantId).map((i) => [i.id, i]));
  const participants = ids.map((id) => ({
    id,
    lines: (r.lines[id] ?? []).flatMap((l) => priced(items, l.itemId, l.quantity) ?? []),
  }));
  const sharedDishes = r.shared.flatMap((d) => {
    const line = priced(items, d.itemId, d.quantity);
    if (!line) return [];
    // Portions of students who withdrew drop; an unclaimed dish stays with its owner or the first student.
    const portions: Record<string, number> = {};
    for (const id of ids) if ((d.portions[id] ?? 0) > 0) portions[id] = d.portions[id];
    if (Object.keys(portions).length === 0) portions[ids.includes(d.owner) ? d.owner : ids[0]] = 1;
    return [{ ...line, portions }];
  });
  const food =
    participants.reduce((n, p) => n + p.lines.reduce((m, l) => m + l.unitPricePaise * l.quantity, 0), 0) +
    sharedDishes.reduce((n, d) => n + d.unitPricePaise * d.quantity, 0);
  const offer = offerDiscount(r.restaurantId, food);
  const split = autoSplit({
    mode: effectiveMode(r),
    participants,
    sharedDishes,
    discountPaise: offer?.discountPaise ?? 0,
    deliveryFeePerStudentPaise: getDeliveryFeePerStudent(ids.length),
  });
  return { ...split, offer };
}

function count(r: CheckoutRecord, ...states: ParticipantState[]) {
  return active(r).filter((id) => states.includes(r.states[id])).length;
}

function deadline(r: CheckoutRecord) {
  return r.lockedAt + CHECKOUT_WINDOW_MINUTES * MINUTE;
}

/** Applies the confirmation window: an unfinished checkout cancels at the deadline. */
function settle(r: CheckoutRecord, now: number) {
  if ((r.status === "AWAITING_CONFIRMATION" || r.status === "AWAITING_PAYMENT") && now >= deadline(r)) {
    r.status = "CANCELLED";
  }
}

function toCheckout(r: CheckoutRecord): Checkout {
  const { shares, orderTotalPaise, offer } = compute(r);
  const ids = active(r);
  const withdrawn = r.states[VIEWER] === "WITHDRAWN";
  const items = new Map(menu(r.hubId, r.restaurantId).map((i) => [i.id, i]));
  return {
    poolId: r.poolId,
    restaurantId: r.restaurantId,
    hubId: r.hubId,
    status: r.status,
    version: r.version,
    quoteVersion: r.quoteVersion,
    splitMode: effectiveMode(r),
    equalAgreed: ids.filter((id) => r.equalVotes[id]).length,
    myEqualVote: r.equalVotes[VIEWER] ?? false,
    participants: ids.length,
    confirmed: count(r, "CONFIRMED", "PAID"),
    paid: count(r, "PAID"),
    orderTotalPaise,
    discount: offer ? { label: offer.label, orderDiscountPaise: offer.discountPaise } : null,
    sharedDishes: r.shared.flatMap((d) => {
      const item = items.get(d.itemId);
      if (!item) return [];
      const claimed = ids.reduce((n, id) => n + (d.portions[id] ?? 0), 0);
      return [
        {
          itemId: d.itemId,
          name: item.name,
          quantity: d.quantity,
          totalPortions: claimed,
          myPortions: withdrawn ? 0 : (d.portions[VIEWER] ?? 0),
          sharedByMe: d.owner === VIEWER,
        },
      ];
    }),
    myShare: withdrawn ? null : (shares[VIEWER] ?? null),
    myState: r.states[VIEWER],
    previousShare: r.previousShare,
    changeReason: r.changeReason,
    confirmDeadline: new Date(deadline(r)).toISOString(),
    orderId: r.orderId,
  };
}

function result(r: CheckoutRecord): CheckoutResult {
  return { checkout: toCheckout(r), serverTime: new Date().toISOString() };
}

async function open(s: Store, poolId: string): Promise<CheckoutRecord> {
  const existing = s.checkouts[poolId];
  if (existing) {
    settle(existing, Date.now());
    return existing;
  }
  const { pool } = await demoPools.get(poolId);
  if (!pool.joined) throw new ApiError(404, "unknown_checkout", "You're not in this pool, so there's nothing to check out.");
  if (pool.status !== "LOCKED") {
    throw new ApiError(409, "checkout_closed", "Checkout opens when the pool locks at its deadline.");
  }
  const dishes = menu(pool.hubId, pool.restaurantId).sort((a, b) => a.pricePaise - b.pricePaise);
  if (dishes.length === 0) throw new ApiError(409, "checkout_closed", "This restaurant has nothing available right now.");

  // The viewer's cart is frozen as it was when the pool locked.
  const { cart } = parseDemoCart(window.localStorage.getItem(demoCartKey(pool.hubId)));
  const viewerLines = cart.restaurantId === pool.restaurantId ? cart.lines : [];
  const others = Array.from({ length: pool.participants - 1 }, (_, i) => `student-${i + 1}`);
  const sharedDish = dishes[dishes.length - 1];

  const record: CheckoutRecord = {
    poolId,
    restaurantId: pool.restaurantId,
    hubId: pool.hubId,
    lockedAt: Date.parse(pool.closesAt),
    ids: [...others, VIEWER],
    // Each simulated student orders the cheapest dish.
    lines: Object.fromEntries([...others.map((id) => [id, [{ itemId: dishes[0].id, quantity: 1 }]]), [VIEWER, viewerLines]]),
    // The first simulated student shares one dish and keeps two portions of it.
    shared:
      others.length > 0
        ? [{ itemId: sharedDish.id, quantity: 1, owner: others[0], portions: { [others[0]]: SIMULATED_OWNER_PORTIONS } }]
        : [],
    equalVotes: Object.fromEntries(others.map((id) => [id, true])),
    states: Object.fromEntries([...others.map((id) => [id, "CONFIRMED" as const]), [VIEWER, "PENDING" as const]]),
    status: "AWAITING_CONFIRMATION",
    version: 1,
    quoteVersion: 1,
    previousShare: null,
    changeReason: null,
    orderId: null,
  };
  settle(record, Date.now());
  s.checkouts[poolId] = record;
  write(s);
  return record;
}

function replay(s: Store, requestId: string, key: string) {
  const seen = s.requests[requestId];
  if (seen === undefined) return false;
  if (seen !== key) throw new ApiError(409, "request_conflict", "That request was already used for a different action.");
  return true;
}

function assertOpen(r: CheckoutRecord) {
  if (r.status === "CONFIRMED" || r.status === "CANCELLED") {
    throw new ApiError(409, "checkout_closed", r.status === "CANCELLED" ? "This checkout was cancelled." : "This order has been placed.");
  }
  if (r.states[VIEWER] === "WITHDRAWN") throw new ApiError(409, "checkout_closed", "You withdrew from this order.");
}

/**
 * Applies an edit. If any amount changed, every confirmation and simulated
 * payment on the old quote is voided; simulated students re-confirm.
 */
function edit(r: CheckoutRecord, version: number, change: () => void, reason: string) {
  assertOpen(r);
  if (version !== r.version) throw new ApiError(409, "stale_version", "This checkout changed. We loaded the latest version.");
  const before = compute(r);
  const mineBefore = before.shares[VIEWER]?.totalPaise ?? 0;
  const viewerHadAgreed = r.states[VIEWER] === "CONFIRMED" || r.states[VIEWER] === "PAID";
  change();
  const after = compute(r);
  r.version += 1;
  if (JSON.stringify(before.shares) === JSON.stringify(after.shares)) return;
  r.quoteVersion += 1;
  r.previousShare = viewerHadAgreed ? { quoteVersion: r.quoteVersion - 1, totalPaise: mineBefore } : null;
  r.changeReason = viewerHadAgreed ? reason : null;
  for (const id of active(r)) r.states[id] = id === VIEWER ? "PENDING" : "CONFIRMED";
  r.status = "AWAITING_CONFIRMATION";
}

function createOrder(s: Store, r: CheckoutRecord) {
  const c = toCheckout(r);
  const now = Date.now();
  const id = `demo-order-${crypto.randomUUID()}`;
  s.orders[id] = {
    id,
    poolId: r.poolId,
    restaurantId: r.restaurantId,
    hubId: r.hubId,
    createdAt: now,
    participants: c.participants,
    quoteVersion: c.quoteVersion,
    share: c.myShare,
    splitMode: c.splitMode,
    paymentReference: `SIM-${crypto.randomUUID().slice(0, 8).toUpperCase()}`,
    bagTag: `Q-${String(10 + randomInt(90))}`,
    pickupCode: String(randomInt(10_000)).padStart(4, "0"),
    collectedAt: null,
    attemptsRemaining: PICKUP_MAX_ATTEMPTS,
    assistance: "NONE",
    alternateHubId: null,
    updatedAt: now,
  };
  r.orderId = id;
  r.status = "CONFIRMED";
  // Placed carts are cleared so they can't be ordered twice.
  try {
    const key = demoCartKey(r.hubId);
    const { cart } = parseDemoCart(window.localStorage.getItem(key));
    if (cart.restaurantId === r.restaurantId) {
      window.localStorage.removeItem(key);
      window.dispatchEvent(new Event("quad:demo-cart-change"));
    }
  } catch {
    // Cart cleanup is best effort; the order stands.
  }
}

const SCHEDULE: [Exclude<OrderStatus, "CONFIRMED" | "COMPLETED">, number][] = [
  ["PREPARING", ORDER_SCHEDULE_MINUTES.PREPARING * MINUTE],
  ["OUT_FOR_DELIVERY", ORDER_SCHEDULE_MINUTES.OUT_FOR_DELIVERY * MINUTE],
  ["AT_HUB", ORDER_SCHEDULE_MINUTES.AT_HUB * MINUTE],
];

function deliveryStatus(o: OrderRecord, now: number): OrderStatus {
  let status: OrderStatus = "CONFIRMED";
  for (const [step, offset] of SCHEDULE) if (now - o.createdAt >= offset) status = step;
  // Simulated students collect on arrival, so the order completes when the viewer does.
  if (status === "AT_HUB" && o.collectedAt !== null) return "COMPLETED";
  return status;
}

function toOrder(o: OrderRecord, now: number): Order {
  const status = deliveryStatus(o, now);
  // hubId stays the pool's hub; `hub` is where this student collects.
  const collectAt = o.assistance === "ALTERNATE_HUB" && o.alternateHubId ? o.alternateHubId : o.hubId;
  const hub = DEMO_CAMPUS.hubs.find((h) => h.id === collectAt);
  const arrived = now - o.createdAt >= ORDER_SCHEDULE_MINUTES.AT_HUB * MINUTE;
  const at = (offset: number) => (now - o.createdAt >= offset ? new Date(o.createdAt + offset).toISOString() : null);
  return {
    id: o.id,
    poolId: o.poolId,
    restaurantId: o.restaurantId,
    hubId: o.hubId,
    hub: { name: hub?.name ?? "Pickup hub", location: hub?.location ?? "", access: hub?.access ?? "" },
    status,
    createdAt: new Date(o.createdAt).toISOString(),
    updatedAt: new Date(o.updatedAt).toISOString(),
    timeline: [
      { status: "CONFIRMED", at: new Date(o.createdAt).toISOString() },
      ...SCHEDULE.map(([step, offset]) => ({ status: step, at: at(offset) })),
      {
        status: "COMPLETED",
        at: status === "COMPLETED" && o.collectedAt !== null ? new Date(o.collectedAt).toISOString() : null,
      },
    ],
    participants: o.participants,
    collectedBags: arrived ? o.participants - 1 + (o.collectedAt !== null ? 1 : 0) : 0,
    quoteVersion: o.quoteVersion,
    splitMode: o.splitMode,
    myShare: o.share as Share,
    paymentReference: o.paymentReference,
    bagTag: o.bagTag,
    pickupCode: o.collectedAt !== null && status === "COMPLETED" ? null : o.pickupCode,
    adjustments: [],
    refundedPaise: 0,
    collectedAt: o.collectedAt === null ? null : new Date(o.collectedAt).toISOString(),
    pickupAttemptsRemaining: o.attemptsRemaining,
    pickupAssistance: o.assistance,
    alternateHubId: o.alternateHubId,
    assistanceEditable: status === "CONFIRMED" || status === "PREPARING",
    estimatedArrival: new Date(o.createdAt + ORDER_SCHEDULE_MINUTES.AT_HUB * MINUTE).toISOString(),
  };
}

function findOrder(s: Store, id: string) {
  const o = s.orders[id];
  if (!o) throw new ApiError(404, "unknown_order", "That order doesn't exist.");
  return o;
}

function orderResult(o: OrderRecord): OrderResult {
  const now = Date.now();
  return { order: toOrder(o, now), serverTime: new Date(now).toISOString() };
}

export const demoOrders = {
  async getCheckout(poolId: string): Promise<CheckoutResult> {
    const s = read();
    const r = await open(s, poolId);
    return result(r);
  },

  async setEqual(poolId: string, body: { equal: boolean; version: number; requestId: string }): Promise<CheckoutResult> {
    const s = read();
    const r = await open(s, poolId);
    if (replay(s, body.requestId, `split:${poolId}`)) return result(r);
    edit(
      r,
      body.version,
      () => (r.equalVotes[VIEWER] = body.equal),
      body.equal ? "The split changed to equal." : "The split changed to itemized.",
    );
    s.requests[body.requestId] = `split:${poolId}`;
    write(s);
    return result(r);
  },

  async setPortions(
    poolId: string,
    body: { itemId: string; portions: number; version: number; requestId: string },
  ): Promise<CheckoutResult> {
    const s = read();
    const r = await open(s, poolId);
    const key = `shared:${poolId}:${body.itemId}`;
    if (replay(s, body.requestId, key)) return result(r);
    if (!Number.isInteger(body.portions) || body.portions < 0 || body.portions > MAX_PORTIONS) {
      throw new ApiError(422, "invalid_split", `Choose between 0 and ${MAX_PORTIONS} portions.`);
    }
    const dish = r.shared.find((d) => d.itemId === body.itemId);
    const ownLine = (r.lines[VIEWER] ?? []).find((l) => l.itemId === body.itemId);
    if (!dish && !ownLine) throw new ApiError(404, "unknown_item", "That dish isn't in this order.");

    edit(
      r,
      body.version,
      () => {
        if (dish && dish.owner !== VIEWER) {
          // Claim portions of a dish another student shared; 0 opts out.
          if (body.portions === 0) delete dish.portions[VIEWER];
          else dish.portions[VIEWER] = body.portions;
        } else if (dish) {
          if (body.portions === 0) {
            // Private again: back to the viewer's own lines; other claims drop.
            r.shared = r.shared.filter((d) => d !== dish);
            r.lines[VIEWER] = [...(r.lines[VIEWER] ?? []), { itemId: dish.itemId, quantity: dish.quantity }];
          } else {
            dish.portions[VIEWER] = body.portions;
          }
        } else if (ownLine && body.portions > 0) {
          // Share one of the viewer's own lines. A simulated student claims one portion.
          r.lines[VIEWER] = (r.lines[VIEWER] ?? []).filter((l) => l !== ownLine);
          const claimant = active(r).find((id) => id !== VIEWER);
          r.shared.push({
            itemId: ownLine.itemId,
            quantity: ownLine.quantity,
            owner: VIEWER,
            portions: { [VIEWER]: body.portions, ...(claimant ? { [claimant]: SIMULATED_CLAIM } : {}) },
          });
        }
      },
      "Shared portions changed.",
    );
    s.requests[body.requestId] = key;
    write(s);
    return result(r);
  },

  async confirm(poolId: string, body: { quoteVersion: number; requestId: string }): Promise<CheckoutResult> {
    const s = read();
    const r = await open(s, poolId);
    if (replay(s, body.requestId, `confirm:${poolId}`)) return result(r);
    assertOpen(r);
    if (body.quoteVersion !== r.quoteVersion) {
      throw new ApiError(409, "quote_changed", "Your share changed. Review the new amount before confirming.");
    }
    if (r.states[VIEWER] !== "PENDING") throw new ApiError(409, "checkout_closed", "You've already confirmed this share.");
    if ((toCheckout(r).myShare?.totalPaise ?? 0) === 0) {
      throw new ApiError(422, "invalid_split", "Add a dish or claim a shared portion before confirming.");
    }
    r.states[VIEWER] = "CONFIRMED";
    r.previousShare = null;
    r.changeReason = null;
    if (count(r, "CONFIRMED", "PAID") === active(r).length) {
      r.status = "AWAITING_PAYMENT";
      // Simulated students pay as soon as payment opens.
      for (const id of active(r)) if (id !== VIEWER) r.states[id] = "PAID";
    }
    r.version += 1;
    s.requests[body.requestId] = `confirm:${poolId}`;
    write(s);
    return result(r);
  },

  async pay(poolId: string, body: { quoteVersion: number; requestId: string }): Promise<CheckoutResult> {
    const s = read();
    const r = await open(s, poolId);
    if (replay(s, body.requestId, `pay:${poolId}`)) return result(r);
    assertOpen(r);
    if (body.quoteVersion !== r.quoteVersion) {
      throw new ApiError(409, "quote_changed", "Your share changed. Review it before paying.");
    }
    if (r.status !== "AWAITING_PAYMENT" || r.states[VIEWER] !== "CONFIRMED") {
      throw new ApiError(409, "not_confirmed", "Payment opens once everyone has confirmed.");
    }
    r.states[VIEWER] = "PAID";
    r.version += 1;
    if (count(r, "PAID") === active(r).length) createOrder(s, r);
    s.requests[body.requestId] = `pay:${poolId}`;
    write(s);
    return result(r);
  },

  async withdraw(poolId: string, body: { version: number; requestId: string }): Promise<CheckoutResult> {
    const s = read();
    const r = await open(s, poolId);
    if (replay(s, body.requestId, `withdraw:${poolId}`)) return result(r);
    edit(r, body.version, () => (r.states[VIEWER] = "WITHDRAWN"), "A student withdrew.");
    // edit() resets the viewer to PENDING when amounts change; keep them withdrawn.
    r.states[VIEWER] = "WITHDRAWN";
    r.previousShare = null;
    r.changeReason = null;
    if (active(r).length < 2) r.status = "CANCELLED";
    s.requests[body.requestId] = `withdraw:${poolId}`;
    write(s);
    return result(r);
  },

  async listOrders(): Promise<OrderList> {
    const s = read();
    const now = Date.now();
    const orders = Object.values(s.orders)
      .map((o) => toOrder(o, now))
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .map((o) => ({
        id: o.id,
        poolId: o.poolId,
        restaurantId: o.restaurantId,
        hubId: o.hubId,
        status: o.status,
        createdAt: o.createdAt,
        participants: o.participants,
        collectedAt: o.collectedAt,
        totalPaise: o.myShare.totalPaise,
      }));
    return { orders, serverTime: new Date(now).toISOString() };
  },

  async getOrder(id: string): Promise<OrderResult> {
    return orderResult(findOrder(read(), id));
  },

  async setPickup(
    id: string,
    body: { assistance: PickupAssistance; alternateHubId: string | null; requestId: string },
  ): Promise<OrderResult> {
    const s = read();
    const o = findOrder(s, id);
    if (replay(s, body.requestId, `pickup:${id}`)) return orderResult(o);
    if (!toOrder(o, Date.now()).assistanceEditable) {
      throw new ApiError(409, "pickup_locked", "The delivery has left, so pickup options can't change now.");
    }
    if (body.assistance === "ALTERNATE_HUB") {
      const hubs = DEMO_CAMPUS.hubs.map((h) => h.id);
      if (!body.alternateHubId || body.alternateHubId === o.hubId || !hubs.includes(body.alternateHubId)) {
        throw new ApiError(422, "invalid_request", "Choose another hub on this campus.");
      }
    }
    o.assistance = body.assistance;
    o.alternateHubId = body.assistance === "ALTERNATE_HUB" ? body.alternateHubId : null;
    o.updatedAt = Date.now();
    s.requests[body.requestId] = `pickup:${id}`;
    write(s);
    return orderResult(o);
  },

  /** Simulated hub handoff: hub staff enter the student's code to release the bag. */
  async collect(id: string, body: { code: string; requestId: string }): Promise<OrderResult> {
    const s = read();
    const o = findOrder(s, id);
    if (replay(s, body.requestId, `collect:${id}`)) return orderResult(o);
    if (o.collectedAt !== null) return orderResult(o);
    if (deliveryStatus(o, Date.now()) !== "AT_HUB") {
      throw new ApiError(409, "pickup_not_ready", "The bag can be collected once it reaches the hub.");
    }
    if (o.attemptsRemaining <= 0) {
      throw new ApiError(409, "pickup_locked", "Too many wrong codes. Ask hub staff to check your bag tag.");
    }
    if (body.code.trim() !== o.pickupCode) {
      o.attemptsRemaining -= 1;
      write(s);
      throw new ApiError(
        422,
        "invalid_pickup_code",
        `That code doesn't match. ${o.attemptsRemaining} ${o.attemptsRemaining === 1 ? "try" : "tries"} left.`,
      );
    }
    o.collectedAt = Date.now();
    o.updatedAt = o.collectedAt;
    s.requests[body.requestId] = `collect:${id}`;
    write(s);
    return orderResult(o);
  },
};
