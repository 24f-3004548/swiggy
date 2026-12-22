/**
 * Round 4 shared contract: AutoSplit checkout, simulated payment, orders and
 * pickup. Agreed with Worker A's proposal. All money is integer paise and
 * every amount is computed by the server from trusted menu prices. Timestamps
 * are UTC ISO strings. Responses are viewer-specific and aggregate-only: no
 * other student's identity, items, portions or state is ever returned.
 */

export type SplitMode = "ITEMIZED" | "EQUAL";

/** Checkout states. CONFIRMED means the order exists; see OrderStatus after that. */
export type CheckoutStatus = "AWAITING_CONFIRMATION" | "AWAITING_PAYMENT" | "CONFIRMED" | "CANCELLED";

export type ParticipantState = "PENDING" | "CONFIRMED" | "PAID" | "WITHDRAWN";

export type ShareLine = {
  itemId: string;
  name: string;
  quantity: number;
  kind: "OWN" | "SHARED";
  /** Shared dishes only: the viewer's portions and all claimed portions. */
  portions: number | null;
  totalPortions: number | null;
  /** Food price allocated to the viewer for this line, before packaging and tax. */
  amountPaise: number;
};

/**
 * One student's allocation.
 * totalPaise = itemsPaise + sharedPaise + packagingPaise + taxPaise + deliveryPaise − discountPaise.
 * roundingPaise explains how many paise of that total came from largest-remainder
 * reconciliation; it is already included in the components and is not added again.
 */
export type Share = {
  lines: ShareLine[];
  itemsPaise: number;
  sharedPaise: number;
  discountPaise: number;
  packagingPaise: number;
  taxPaise: number;
  deliveryPaise: number;
  roundingPaise: number;
  totalPaise: number;
};

export type SharedDish = {
  itemId: string;
  name: string;
  quantity: number;
  totalPortions: number;
  myPortions: number;
  /** True when the viewer shared this dish from their own cart. */
  sharedByMe: boolean;
};

export type Checkout = {
  poolId: string;
  restaurantId: string;
  hubId: string;
  status: CheckoutStatus;
  /** Bumps on every change, including votes and confirmations. Use for split, shared and withdraw. */
  version: number;
  /** Bumps only when any amount changes. Use for confirm and pay. */
  quoteVersion: number;
  /** EQUAL only while every active participant has voted for it. */
  splitMode: SplitMode;
  equalAgreed: number;
  myEqualVote: boolean;
  /** Aggregate counts of active participants. */
  participants: number;
  confirmed: number;
  paid: number;
  orderTotalPaise: number;
  /** Simulated restaurant offer applied to the whole order, shared in proportion to food. */
  discount: { label: string; orderDiscountPaise: number } | null;
  sharedDishes: SharedDish[];
  /** Null after the viewer withdraws. */
  myShare: Share | null;
  myState: ParticipantState;
  /** Set when a re-quote invalidated the viewer's confirmation or payment. */
  previousShare: { quoteVersion: number; totalPaise: number } | null;
  changeReason: string | null;
  confirmDeadline: string;
  orderId: string | null;
};

export type SplitVote = { equal: boolean; version: number; requestId: string };

/**
 * Share a dish or claim portions. On the viewer's own line, portions ≥ 1 shares
 * it and 0 makes it private again. On a dish someone else shared, 0 opts out.
 */
export type SharedClaim = { itemId: string; portions: number; version: number; requestId: string };

export type QuoteAction = { quoteVersion: number; requestId: string };
export type VersionAction = { version: number; requestId: string };

export type OrderStatus = "CONFIRMED" | "PREPARING" | "OUT_FOR_DELIVERY" | "AT_HUB" | "COMPLETED";

export type PickupAssistance = "NONE" | "STEP_FREE" | "STAFF_HANDOFF" | "ALTERNATE_HUB";

/** An item removed after payment, with its simulated refund. Must be acknowledged before collection. */
export type OrderAdjustment = {
  itemId: string;
  name: string;
  refundPaise: number;
  createdAt: string;
  acknowledged: boolean;
};

export type Order = {
  id: string;
  poolId: string;
  restaurantId: string;
  /** The pool's delivery hub. */
  hubId: string;
  /** Where this student collects: the alternate hub when one is chosen, otherwise hubId. */
  hub: { name: string; location: string; access: string };
  status: OrderStatus;
  createdAt: string;
  updatedAt: string;
  /** Simulated schedule. COMPLETED has a time once every bag is collected. */
  timeline: { status: OrderStatus; at: string | null }[];
  participants: number;
  collectedBags: number;
  quoteVersion: number;
  splitMode: SplitMode;
  myShare: Share;
  /** Simulated payment reference. No real money moves. */
  paymentReference: string;
  /** Private to the viewer. */
  bagTag: string;
  /** Null once the bag is collected. */
  pickupCode: string | null;
  collectedAt: string | null;
  pickupAttemptsRemaining: number;
  pickupAssistance: PickupAssistance;
  alternateHubId: string | null;
  /** True until dispatch; assistance and hub changes are locked afterwards. */
  assistanceEditable: boolean;
  estimatedArrival: string | null;
  /** Items removed by the restaurant after payment, oldest first. */
  adjustments: OrderAdjustment[];
  /** Sum of simulated refunds for this student. */
  refundedPaise: number;
};

export type OrderSummary = Pick<
  Order,
  "id" | "poolId" | "restaurantId" | "hubId" | "status" | "createdAt" | "participants" | "collectedAt"
> & { totalPaise: number };

export type PickupUpdate = {
  assistance: PickupAssistance;
  alternateHubId: string | null;
  requestId: string;
};

/** Simulated hub handoff: the bag is released when the private code matches. */
export type PickupCollect = { code: string; requestId: string };

export type CheckoutResponse = { checkout: Checkout; serverTime: string };
export type OrderResponse = { order: Order; serverTime: string };
export type OrderListResponse = { orders: OrderSummary[]; serverTime: string };

/** Minutes after lock to confirm and pay before the checkout cancels. */
export const CHECKOUT_WINDOW_MINUTES = 15;
/** Simulated delivery schedule, in minutes after the order is placed. */
export const ORDER_SCHEDULE_MINUTES = { PREPARING: 1, OUT_FOR_DELIVERY: 3, AT_HUB: 6 } as const;
export const PICKUP_MAX_ATTEMPTS = 5;
export const MAX_PORTIONS = 20;
