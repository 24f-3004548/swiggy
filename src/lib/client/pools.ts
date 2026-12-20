/**
 * One interface for pools in both modes. Demo mode is the labeled browser
 * simulation; account mode calls Worker B's authenticated endpoints.
 */
import { api } from "./api";
import { demoPools } from "./demo-pools";
import type { PoolChange, PoolCreate, PoolList, PoolResult, PulseFeed } from "./pool-types";

export type PoolsAdapter = {
  kind: "demo" | "account";
  list: (hubId: string) => Promise<PoolList>;
  get: (id: string) => Promise<PoolResult>;
  create: (body: PoolCreate) => Promise<PoolResult>;
  join: (id: string, change: PoolChange) => Promise<PoolResult>;
  leave: (id: string, change: PoolChange) => Promise<PoolResult>;
  pulse: (hubId: string) => Promise<PulseFeed>;
};

export const demoPoolsAdapter: PoolsAdapter = { kind: "demo", ...demoPools };

export const accountPoolsAdapter: PoolsAdapter = {
  kind: "account",
  list: api.listPools,
  get: api.getPool,
  create: api.createPool,
  join: api.joinPool,
  leave: api.leavePool,
  pulse: api.getPulse,
};

export function newRequestId(): string {
  return typeof crypto !== "undefined" && "randomUUID" in crypto
    ? crypto.randomUUID()
    : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
}
