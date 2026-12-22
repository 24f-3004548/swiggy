/**
 * One interface for checkout and orders in both modes. Demo mode is the
 * labeled browser simulation; account mode calls Worker B's endpoints.
 */
import { api } from "./api";
import { demoOrders } from "./demo-orders";
import type { CheckoutResult, OrderList, OrderResult, PickupAssistance } from "./order-types";

type Versioned = { version: number; requestId: string };
type Quoted = { quoteVersion: number; requestId: string };

export type OrdersAdapter = {
  kind: "demo" | "account";
  getCheckout: (poolId: string) => Promise<CheckoutResult>;
  setEqual: (poolId: string, body: Versioned & { equal: boolean }) => Promise<CheckoutResult>;
  setPortions: (poolId: string, body: Versioned & { itemId: string; portions: number }) => Promise<CheckoutResult>;
  confirm: (poolId: string, body: Quoted) => Promise<CheckoutResult>;
  pay: (poolId: string, body: Quoted) => Promise<CheckoutResult>;
  withdraw: (poolId: string, body: Versioned) => Promise<CheckoutResult>;
  listOrders: () => Promise<OrderList>;
  getOrder: (id: string) => Promise<OrderResult>;
  setPickup: (
    id: string,
    body: { assistance: PickupAssistance; alternateHubId: string | null; requestId: string },
  ) => Promise<OrderResult>;
  /** Simulated hub handoff: staff enter the student's code to release the bag. */
  collect: (id: string, body: { code: string; requestId: string }) => Promise<OrderResult>;
  /** Confirms the student has seen items removed after payment and their simulated refunds. */
  acknowledgeAdjustments: (id: string, body: { requestId: string }) => Promise<OrderResult>;
};

// The browser demo has no vendor, so items are never removed after payment.
export const demoOrdersAdapter: OrdersAdapter = {
  kind: "demo",
  ...demoOrders,
  acknowledgeAdjustments: (id) => demoOrders.getOrder(id),
};

export const accountOrdersAdapter: OrdersAdapter = {
  kind: "account",
  getCheckout: api.getCheckout,
  setEqual: api.setEqualSplit,
  setPortions: api.setSharedPortions,
  confirm: api.confirmCheckout,
  pay: api.payCheckout,
  withdraw: api.withdrawCheckout,
  listOrders: api.listOrders,
  getOrder: api.getOrder,
  setPickup: api.setPickup,
  collect: api.collectOrder,
  acknowledgeAdjustments: api.acknowledgeAdjustments,
};
