"use client";

import { createContext, use, useCallback, useEffect, useMemo, useRef, type ReactNode } from "react";
import { useScopedState } from "@/components/use-scoped-state";
import { usePreferences } from "@/components/use-preferences";
import { ApiError } from "@/lib/client/api";
import { DEMO_POOLS_EVENT, DEMO_POOLS_KEY } from "@/lib/client/demo-pools";
import type { Pool } from "@/lib/client/pool-types";
import { accountPoolsAdapter, demoPoolsAdapter, type PoolsAdapter } from "@/lib/client/pools";
import { subscribePoolInvalidation } from "@/lib/pools/realtime";

export const LIST_POLL_MS = 15_000;
/** Fired when Realtime reports a change at the hub, so open rooms refetch too. */
export const POOL_INVALIDATE_EVENT = "quad:pools-invalidate";
const MAX_BACKOFF_MS = 60_000;

export type PoolListState =
  | { status: "loading" }
  | { status: "unavailable"; message: string }
  | { status: "error"; message: string }
  | {
      status: "ready";
      pools: Pool[];
      /** Last refresh failed; these are the last-known values. */
      stale: boolean;
      updatedAt: number;
    };

type PoolsValue = {
  adapter: PoolsAdapter | null;
  hubId: string | null;
  scopeKey: string;
  list: PoolListState;
  refresh: () => void;
  /** The viewer's OPEN pool at this hub, which blocks other pools and other restaurants. */
  membership: Pool | null;
  /** The viewer's pool at this hub that locked at its deadline, if any. */
  lockedMembership: Pool | null;
  /** Server-aligned milliseconds for countdowns. */
  serverNow: (clientNow?: number) => number;
  noteServerTime: (iso: string) => void;
  /** Applies a pool returned by a mutation or room read to the hub list. */
  upsert: (pool: Pool) => void;
};

const PoolsContext = createContext<PoolsValue | null>(null);

export function usePools() {
  const context = use(PoolsContext);
  if (!context) throw new Error("usePools must be used inside PoolsProvider");
  return context;
}

export function isTerminal(pool: Pool) {
  return pool.status === "EXPIRED" || pool.status === "CANCELLED";
}

export function errorMessage(error: unknown, fallback: string) {
  return error instanceof ApiError ? error.message : fallback;
}

const LOADING: PoolListState = { status: "loading" };

export function PoolsProvider({ children }: { children: ReactNode }) {
  const { state, mode, accountId } = usePreferences();
  const ready = state.status === "ready" && (mode === "demo" || mode === "account");
  const hubId = ready ? state.preferences.hubId : null;
  const adapter = ready ? (mode === "account" ? accountPoolsAdapter : demoPoolsAdapter) : null;
  const scope = adapter && hubId ? `${adapter.kind}:${accountId ?? "demo"}:${hubId}` : "";

  const [list, setList] = useScopedState<PoolListState>(scope, LOADING);
  const offsetRef = useRef(0);
  const failuresRef = useRef(0);
  const inFlightRef = useRef(new Set<string>());
  const timerRef = useRef<number | undefined>(undefined);

  const noteServerTime = useCallback((iso: string) => {
    const server = Date.parse(iso);
    if (Number.isFinite(server)) offsetRef.current = server - Date.now();
  }, []);
  const serverNow = useCallback((clientNow?: number) => (clientNow ?? Date.now()) + offsetRef.current, []);

  const load = useCallback(async () => {
    if (!adapter || !hubId || inFlightRef.current.has(scope)) return;
    inFlightRef.current.add(scope);
    try {
      const data = await adapter.list(hubId);
      noteServerTime(data.serverTime);
      failuresRef.current = 0;
      setList({ status: "ready", pools: data.pools, stale: false, updatedAt: Date.now() });
    } catch (error) {
      failuresRef.current += 1;
      setList((current) => {
        if (current.status === "ready") return { ...current, stale: true };
        if (error instanceof ApiError && (error.status === 404 || error.status === 501 || error.status === 503)) {
          return { status: "unavailable", message: "Pools aren't available right now." };
        }
        return { status: "error", message: errorMessage(error, "Couldn't load pools.") };
      });
    } finally {
      inFlightRef.current.delete(scope);
    }
  }, [adapter, hubId, noteServerTime, scope, setList]);

  // Poll while visible, with backoff after failures; refresh on focus, reconnect and demo changes.
  useEffect(() => {
    if (!adapter || !hubId) return;
    let cancelled = false;
    const schedule = () => {
      window.clearTimeout(timerRef.current);
      const delay = Math.min(LIST_POLL_MS * 2 ** failuresRef.current, MAX_BACKOFF_MS);
      timerRef.current = window.setTimeout(async () => {
        if (cancelled) return;
        if (document.visibilityState === "visible") await load();
        if (!cancelled) schedule();
      }, delay);
    };
    const now = () => {
      if (document.visibilityState !== "visible") return;
      void load().then(() => !cancelled && schedule());
    };
    const onStorage = (event: StorageEvent) => {
      if (event.key === null || event.key === DEMO_POOLS_KEY) now();
    };
    now();
    document.addEventListener("visibilitychange", now);
    window.addEventListener("online", now);
    window.addEventListener(DEMO_POOLS_EVENT, now);
    window.addEventListener("storage", onStorage);
    return () => {
      cancelled = true;
      window.clearTimeout(timerRef.current);
      document.removeEventListener("visibilitychange", now);
      window.removeEventListener("online", now);
      window.removeEventListener(DEMO_POOLS_EVENT, now);
      window.removeEventListener("storage", onStorage);
    };
  }, [adapter, hubId, load]);

  // Optional Realtime: a change notice only triggers a fresh authorized read. Polling stays on.
  useEffect(() => {
    if (adapter?.kind !== "account" || !hubId) return;
    return subscribePoolInvalidation(hubId, {
      onInvalidate: () => {
        void load();
        window.dispatchEvent(new Event(POOL_INVALIDATE_EVENT));
      },
    });
  }, [adapter, hubId, load]);

  const refresh = useCallback(() => {
    failuresRef.current = 0;
    setList((current) => (current.status === "ready" ? current : LOADING));
    void load();
  }, [load, setList]);

  const upsert = useCallback(
    (pool: Pool) => {
      if (pool.hubId !== hubId) return;
      setList((current) => {
        if (current.status !== "ready") return current;
        const others = current.pools.filter((p) => p.id !== pool.id);
        const keep = pool.status === "OPEN" || pool.joined;
        return { ...current, pools: keep ? [...others, pool] : others };
      });
    },
    [hubId, setList],
  );

  const membership = useMemo(
    () => (list.status === "ready" ? (list.pools.find((p) => p.joined && p.status === "OPEN") ?? null) : null),
    [list],
  );
  // Prefer a locked pool whose checkout still needs the viewer, then the most recent.
  const lockedMembership = useMemo(() => {
    if (list.status !== "ready") return null;
    const locked = list.pools
      .filter((p) => p.joined && p.status === "LOCKED")
      .sort((a, b) => b.closesAt.localeCompare(a.closesAt));
    const awaiting = (p: Pool) => p.checkoutStatus === "AWAITING_CONFIRMATION" || p.checkoutStatus === "AWAITING_PAYMENT";
    return locked.find(awaiting) ?? locked[0] ?? null;
  }, [list]);

  const value = useMemo<PoolsValue>(
    () => ({
      adapter,
      hubId,
      scopeKey: scope,
      list,
      refresh,
      membership,
      lockedMembership,
      serverNow,
      noteServerTime,
      upsert,
    }),
    [adapter, hubId, scope, list, refresh, membership, lockedMembership, serverNow, noteServerTime, upsert],
  );
  return <PoolsContext value={value}>{children}</PoolsContext>;
}
