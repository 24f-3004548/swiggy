"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useScopedState } from "@/components/use-scoped-state";
import { ApiError } from "@/lib/client/api";
import { DEMO_POOLS_EVENT } from "@/lib/client/demo-pools";
import type { Pool } from "@/lib/client/pool-types";
import { newRequestId } from "@/lib/client/pools";
import { POOL_INVALIDATE_EVENT, errorMessage, usePools } from "./pools-provider";

export const ROOM_POLL_MS = 5_000;
const MAX_BACKOFF_MS = 30_000;

type RoomData = {
  pool: Pool | null;
  /** First load failed with nothing to show. */
  loadError: { message: string; notFound: boolean } | null;
  /** The latest refresh failed; `pool` holds last-known values. */
  reconnecting: boolean;
  updatedAt: number | null;
};

const EMPTY: RoomData = { pool: null, loadError: null, reconnecting: false, updatedAt: null };

export type RoomNotice = { tone: "info" | "error" | "success"; text: string } | null;
type Action = "join" | "leave";

// Conflicts refresh the room; this copy says what changed. Other codes use the server's message.
const CONFLICT_COPY: Record<string, string> = {
  stale_version: "This pool changed while you were looking. We loaded the latest version.",
  pool_full: "This pool just filled up.",
  pool_closed: "This pool is no longer open for changes.",
};

/**
 * One pool's live state: polls every five seconds while visible and open,
 * backs off after failures, refreshes on focus and reconnect, and runs join
 * and leave with request IDs that are reused on retry.
 */
export function usePoolRoom(id: string) {
  const { adapter, scopeKey, noteServerTime, upsert } = usePools();
  const scope = adapter ? `${scopeKey}:${id}` : "";
  const [data, setData] = useScopedState<RoomData>(scope, EMPTY);
  const [pending, setPending] = useScopedState<Action | null>(scope, null);
  const [notice, setNotice] = useScopedState<RoomNotice>(scope, null);
  const pendingScopes = useRef(new Set<string>());
  const retryByScope = useRef(new Map<string, { action: Action; version: number; requestId: string }>());
  const failuresRef = useRef(0);
  const inFlightRef = useRef(new Set<string>());
  const [attempt, setAttempt] = useState(0);

  const load = useCallback(async () => {
    if (!adapter || inFlightRef.current.has(scope)) return;
    inFlightRef.current.add(scope);
    try {
      const result = await adapter.get(id);
      noteServerTime(result.serverTime);
      failuresRef.current = 0;
      upsert(result.pool);
      setData({ pool: result.pool, loadError: null, reconnecting: false, updatedAt: Date.now() });
    } catch (error) {
      failuresRef.current += 1;
      setData((current) =>
        current.pool
          ? { ...current, reconnecting: true }
          : {
              ...EMPTY,
              loadError: {
                message: errorMessage(error, "Couldn't load this pool."),
                notFound: error instanceof ApiError && (error.code === "unknown_pool" || error.status === 403),
              },
            },
      );
    } finally {
      inFlightRef.current.delete(scope);
    }
  }, [adapter, id, noteServerTime, scope, setData, upsert]);

  // Closed pools no longer change; stop polling but keep focus and reconnect refreshes.
  const polling = data.pool === null || data.pool.status === "OPEN";

  useEffect(() => {
    if (!adapter) return;
    let cancelled = false;
    let timer: number | undefined;
    const schedule = () => {
      window.clearTimeout(timer);
      const delay = Math.min(ROOM_POLL_MS * 2 ** failuresRef.current, MAX_BACKOFF_MS);
      timer = window.setTimeout(async () => {
        if (cancelled) return;
        if (document.visibilityState === "visible") await load();
        if (!cancelled) schedule();
      }, delay);
    };
    const now = () => {
      if (document.visibilityState !== "visible") return;
      void load().then(() => {
        if (!cancelled && polling) schedule();
      });
    };
    now();
    document.addEventListener("visibilitychange", now);
    window.addEventListener("online", now);
    window.addEventListener(DEMO_POOLS_EVENT, now);
    window.addEventListener(POOL_INVALIDATE_EVENT, now);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", now);
      window.removeEventListener("online", now);
      window.removeEventListener(DEMO_POOLS_EVENT, now);
      window.removeEventListener(POOL_INVALIDATE_EVENT, now);
    };
    // `attempt` restarts the loop after a manual retry.
  }, [adapter, load, polling, attempt]);

  const retry = useCallback(() => {
    failuresRef.current = 0;
    setAttempt((n) => n + 1);
  }, []);

  const act = useCallback(
    async (action: Action): Promise<Pool | null> => {
      const pool = data.pool;
      // A ref, not state, so a second tap in the same frame is ignored.
      if (!adapter || !pool || pendingScopes.current.has(scope)) return null;
      pendingScopes.current.add(scope);
      setPending(action);
      setNotice(null);
      // Reuse the request ID when retrying the same change after a lost response.
      const previous = retryByScope.current.get(scope);
      const requestId =
        previous && previous.action === action && previous.version === pool.version
          ? previous.requestId
          : newRequestId();
      retryByScope.current.set(scope, { action, version: pool.version, requestId });
      try {
        const run = action === "join" ? adapter.join : adapter.leave;
        const result = await run(pool.id, { version: pool.version, requestId });
        retryByScope.current.delete(scope);
        noteServerTime(result.serverTime);
        upsert(result.pool);
        setData({ pool: result.pool, loadError: null, reconnecting: false, updatedAt: Date.now() });
        return result.pool;
      } catch (error) {
        if (error instanceof ApiError && error.status === 0) {
          setNotice({
            tone: "error",
            text: `Couldn't reach Quad, so we can't confirm you ${action === "join" ? "joined" : "left"}. Try again; it won't be counted twice.`,
          });
          return null;
        }
        retryByScope.current.delete(scope);
        const conflict = error instanceof ApiError && error.status === 409;
        setNotice({
          tone: conflict ? "info" : "error",
          text:
            error instanceof ApiError
              ? (CONFLICT_COPY[error.code] ?? error.message)
              : "Couldn't update this pool. Try again.",
        });
        if (conflict) await load();
        return null;
      } finally {
        pendingScopes.current.delete(scope);
        setPending(null);
      }
    },
    [adapter, data.pool, load, noteServerTime, scope, setData, setNotice, setPending, upsert],
  );

  return {
    ...data,
    pending,
    notice,
    dismissNotice: () => setNotice(null),
    refresh: load,
    retry,
    join: () => act("join"),
    leave: () => act("leave"),
  };
}
