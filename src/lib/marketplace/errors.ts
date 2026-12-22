import type { ApiError, ApiErrorCode } from "./types";

const STATUS: Record<ApiErrorCode, number> = {
  invalid_request: 400,
  unknown_hub: 404,
  unauthenticated: 401,
  invalid_credentials: 401,
  rate_limited: 429,
  forbidden: 403,
  accounts_unavailable: 503,
  stale_version: 409,
  unknown_item: 422,
  item_unavailable: 422,
  hub_not_served: 422,
  mixed_restaurants: 422,
  unknown_pool: 404,
  unknown_restaurant: 404,
  pool_full: 409,
  pool_closed: 409,
  membership_conflict: 409,
  cart_conflict: 409,
  request_conflict: 409,
  unknown_checkout: 404,
  unknown_order: 404,
  checkout_closed: 409,
  not_confirmed: 409,
  quote_changed: 409,
  invalid_split: 422,
  invalid_pickup_code: 422,
  pickup_locked: 409,
  pickup_not_ready: 409,
  unknown_query: 404,
  slot_full: 409,
  slot_expired: 409,
  already_reserved: 409,
  restaurant_unavailable: 422,
  unknown_reservation: 404,
  not_cancellable: 409,
  no_proposed_change: 409,
  unknown_routine: 404,
  routine_limit: 422,
  invalid_schedule: 422,
  social_disabled: 403,
  unknown_event: 404,
  event_full: 409,
  event_closed: 409,
  unknown_person: 404,
  cannot_block_self: 422,
  unknown_report_target: 404,
  unknown_report: 404,
  unknown_circle: 404,
  unknown_entity: 404,
  unknown_bag: 404,
  not_verified: 409,
  already_collected: 409,
  unknown_batch: 404,
  invalid_transition: 409,
  unknown_notification: 404,
  swiggy_not_connected: 409,
  swiggy_expired: 409,
  swiggy_unavailable: 503,
  location_unavailable: 422,
  internal_error: 500,
};

/** Expected failure with safe, user-facing copy. */
export class MarketplaceError extends Error {
  readonly code: ApiErrorCode;
  readonly status: number;

  constructor(code: ApiErrorCode, message: string) {
    super(message);
    this.name = "MarketplaceError";
    this.code = code;
    this.status = STATUS[code];
  }
}

export function errorBody(code: ApiErrorCode, message: string): ApiError {
  return { error: { code, message } };
}

export function statusFor(code: ApiErrorCode): number {
  return STATUS[code];
}
