"use client";

import type { InvalidationKind, InvalidationTopic } from "@/lib/realtime/types";
import { useInvalidation } from "@/components/use-invalidation";

/**
 * Shared plumbing for Zero-Wait and Routines: the adapter for the current
 * owner, a small loader with refresh, and a mutation runner that reuses a
 * request ID when the same action is retried after a lost response.
 */
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { useScopedState } from "@/components/use-scoped-state";
import { usePreferences } from "@/components/use-preferences";
import { ApiError, api } from "@/lib/client/api";
import { newRequestId } from "@/lib/client/pools";
import {
  createDemoRoutinesAdapter,
  httpRoutinesAdapter,
  type RoutinesAdapter,
} from "@/lib/client/routines-api";
import type { Catalog } from "@/lib/client/types";
import {
  createDemoZeroWaitAdapter,
  hasFallenBack,
  httpZeroWaitAdapter,
  subscribeFallback,
  withDemoFallback,
  type ZeroWaitAdapter,
} from "@/lib/client/zero-wait-api";

/** "demo" or "account:<id>": the owner of private scheduling state. */
function useOwnerScope(): string | null {
  const { state, mode, accountId } = usePreferences();
  if (state.status !== "ready") return null;
  if (mode === "demo") return "demo";
  if (mode === "account") return `account:${accountId ?? "unknown"}`;
  return null;
}

const zeroWaitAdapters = new Map<string, ZeroWaitAdapter>();
const routinesAdapters = new Map<string, RoutinesAdapter>();

function useFallenBack(key: string | null) {
  return useSyncExternalStore(
    subscribeFallback,
    () => (key ? hasFallenBack(key) : false),
    () => false,
  );
}

export type Owned<A> = { adapter: A; scope: string; simulated: boolean };

const NO_KINDS: readonly InvalidationKind[] = [];

/** The viewer's private realtime topic in account mode; null in demo or after falling back to the demo store. */
export function userTopic(owned: Owned<unknown> | null): InvalidationTopic | null {
  if (!owned || owned.simulated || !owned.scope.startsWith("account:")) return null;
  const id = owned.scope.slice("account:".length);
  return id && id !== "unknown" ? `user:${id}` : null;
}

export function useZeroWaitAdapter(): Owned<ZeroWaitAdapter> | null {
  const scope = useOwnerScope();
  const key = scope ? `zero-wait:${scope}` : null;
  const fellBack = useFallenBack(key);
  if (!scope || !key) return null;
  let adapter = zeroWaitAdapters.get(scope);
  if (!adapter) {
    adapter =
      scope === "demo"
        ? createDemoZeroWaitAdapter(scope)
        : withDemoFallback(key, httpZeroWaitAdapter, createDemoZeroWaitAdapter(scope));
    zeroWaitAdapters.set(scope, adapter);
  }
  return { adapter, scope, simulated: scope === "demo" || fellBack };
}

export function useRoutinesAdapter(): Owned<RoutinesAdapter> | null {
  const scope = useOwnerScope();
  const key = scope ? `routines:${scope}` : null;
  const fellBack = useFallenBack(key);
  if (!scope || !key) return null;
  let adapter = routinesAdapters.get(scope);
  if (!adapter) {
    adapter =
      scope === "demo"
        ? createDemoRoutinesAdapter(scope)
        : withDemoFallback(key, httpRoutinesAdapter, createDemoRoutinesAdapter(scope));
    routinesAdapters.set(scope, adapter);
  }
  return { adapter, scope, simulated: scope === "demo" || fellBack };
}

// ---------------------------------------------------------------------------

export type LoadError = { message: string; code: string; status: number };

type Loaded<T> = { data: T | null; error: LoadError | null };
const EMPTY: Loaded<never> = { data: null, error: null };

export function toLoadError(error: unknown, fallback: string): LoadError {
  return error instanceof ApiError
    ? { message: error.message, code: error.code, status: error.status }
    : { message: fallback, code: "unknown", status: 0 };
}

/**
 * Loads `fetcher` for `key`, keeps last-known data on refresh failure, and
 * refreshes on focus, reconnect, `events` and an optional interval.
 */
export function useResource<T>(
  key: string | null,
  fetcher: (() => Promise<T>) | null,
  options: {
    pollMs?: number;
    events?: string[];
    fallback?: string;
    /** Account mode: refetch on these realtime signals for the given topic. */
    realtime?: { topic: InvalidationTopic | null; kinds: readonly InvalidationKind[] };
  } = {},
) {
  const [state, setState] = useScopedState<Loaded<T>>(key ?? "", EMPTY);
  const [attempt, setAttempt] = useState(0);
  const latest = useRef(0);
  const { pollMs, fallback = "Couldn't load this page." } = options;
  const events = options.events?.join("|") ?? "";

  const load = useCallback(async () => {
    if (!fetcher) return;
    const ticket = ++latest.current;
    try {
      const data = await fetcher();
      if (ticket === latest.current) setState({ data, error: null });
    } catch (error) {
      if (ticket !== latest.current) return;
      setState((s) => ({ data: s.data, error: toLoadError(error, fallback) }));
    }
  }, [fetcher, setState, fallback]);

  useEffect(() => {
    if (!fetcher) return;
    void load();
    const onVisible = () => {
      if (document.visibilityState === "visible") void load();
    };
    const names = events ? events.split("|") : [];
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("online", onVisible);
    names.forEach((name) => window.addEventListener(name, onVisible));
    const timer = pollMs ? window.setInterval(onVisible, pollMs) : undefined;
    return () => {
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("online", onVisible);
      names.forEach((name) => window.removeEventListener(name, onVisible));
      window.clearInterval(timer);
    };
  }, [fetcher, load, pollMs, events, attempt]);

  useInvalidation(fetcher ? (options.realtime?.topic ?? null) : null, options.realtime?.kinds ?? NO_KINDS, () => void load());

  const setData = useCallback((data: T) => setState({ data, error: null }), [setState]);
  const retry = useCallback(() => {
    setState(EMPTY);
    setAttempt((n) => n + 1);
  }, [setState]);

  return { ...state, loading: state.data === null && state.error === null, load, retry, setData };
}

/**
 * One mutation at a time per owner, with a ref guard against double taps.
 * The request ID survives only a lost response (status 0), so the server can
 * deduplicate a retry of the same action.
 */
export function useMutation(scope: string) {
  const busy = useRef(false);
  const [pending, setPending] = useScopedState<string | null>(scope, null);
  const retryId = useRef<{ key: string; id: string } | null>(null);

  const run = useCallback(
    async <T>(key: string, action: (requestId: string) => Promise<T>) => {
      if (busy.current) return { ok: false as const, error: null };
      busy.current = true;
      setPending(key);
      const requestId = retryId.current?.key === key ? retryId.current.id : newRequestId();
      retryId.current = { key, id: requestId };
      try {
        const value = await action(requestId);
        retryId.current = null;
        return { ok: true as const, value };
      } catch (error) {
        if (!(error instanceof ApiError && error.status === 0)) retryId.current = null;
        return { ok: false as const, error };
      } finally {
        busy.current = false;
        setPending(null);
      }
    },
    [setPending],
  );

  return { pending, run };
}

export function mutationMessage(error: unknown, lost: string): string {
  if (error instanceof ApiError && error.status === 0) return lost;
  if (error instanceof ApiError && error.status === 429) return "Too many tries. Wait a moment and try again.";
  return error instanceof ApiError ? error.message : "Something went wrong. Try again.";
}

// ---- Catalog per hub (prices always come from here or the server) --------

const catalogCache = new Map<string, { at: number; catalog: Promise<Catalog> }>();
const CATALOG_FRESH_MS = 5 * 60_000;

function fetchCatalog(hubId: string): Promise<Catalog> {
  const cached = catalogCache.get(hubId);
  if (cached && Date.now() - cached.at < CATALOG_FRESH_MS) return cached.catalog;
  const catalog = api.getCatalog(hubId);
  catalogCache.set(hubId, { at: Date.now(), catalog });
  catalog.catch(() => catalogCache.delete(hubId));
  return catalog;
}

/** Catalogs for several hubs; unreachable hubs are reported, not hidden. */
export function useCatalogs(hubIds: readonly string[]) {
  const key = hubIds.join(",");
  const fetcher = useCallback(async () => {
    const ids = key ? key.split(",") : [];
    const results = await Promise.allSettled(ids.map(fetchCatalog));
    if (results.every((r) => r.status === "rejected")) throw (results[0] as PromiseRejectedResult).reason;
    return new Map(
      results.flatMap((r, i) => (r.status === "fulfilled" ? [[ids[i], r.value] as const] : [])),
    );
  }, [key]);
  return useResource<Map<string, Catalog>>(key ? `catalogs:${key}` : null, key ? fetcher : null, {
    fallback: "Couldn't load restaurants.",
  });
}
