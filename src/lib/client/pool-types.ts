/** Round 3 shared pool contract. Worker B owns the canonical definitions. */
export type {
  Pool,
  PoolChange,
  PoolCreate,
  PoolListResponse as PoolList,
  PoolResponse as PoolResult,
  PoolStatus,
  PulseEvent,
  PulseResponse as PulseFeed,
} from "@/lib/pools/types";
export {
  POOL_DURATIONS_MINUTES,
  POOL_MAX_CAPACITY as POOL_CAPACITY_MAX,
  POOL_MIN_CAPACITY as POOL_CAPACITY_MIN,
  PULSE_MIN_PARTICIPANTS,
} from "@/lib/pools/types";
