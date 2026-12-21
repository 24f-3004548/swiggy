/** Round 4 shared checkout and order contract. Worker B owns the canonical definitions. */
export type {
  Checkout,
  CheckoutResponse as CheckoutResult,
  CheckoutStatus,
  Order,
  OrderListResponse as OrderList,
  OrderResponse as OrderResult,
  OrderStatus,
  OrderSummary,
  ParticipantState,
  PickupAssistance,
  Share,
  ShareLine,
  SharedDish,
  SplitMode,
} from "@/lib/checkout/types";
export {
  CHECKOUT_WINDOW_MINUTES,
  MAX_PORTIONS,
  ORDER_SCHEDULE_MINUTES,
  PICKUP_MAX_ATTEMPTS,
} from "@/lib/checkout/types";
