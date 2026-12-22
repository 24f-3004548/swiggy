"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useScopedState } from "@/components/use-scoped-state";
import { usePreferences } from "@/components/use-preferences";
import { ApiError } from "@/lib/client/api";
import { DEMO_ORDERS_EVENT } from "@/lib/client/demo-orders";
import type { Checkout, Order, OrderSummary, PickupAssistance } from "@/lib/client/order-types";
import { accountOrdersAdapter, demoOrdersAdapter, type OrdersAdapter } from "@/lib/client/orders";
import { newRequestId } from "@/lib/client/pools";
import { useInvalidation } from "@/components/use-invalidation";

const POLL_MS = 5_000;
// Realtime signals on the viewer's private channel; polling continues regardless.
const CHECKOUT_KINDS = ["checkout", "order"] as const;
const ORDER_KINDS = ["order"] as const;
const MAX_BACKOFF_MS = 30_000;

export function useOrdersAdapter(): { adapter: OrdersAdapter; scope: string; topic: `user:${string}` | null } | null {
  const { state, mode, accountId } = usePreferences();
  if (state.status !== "ready") return null;
  if (mode === "account") {
    const topic = accountId && accountId !== "unknown" ? (`user:${accountId}` as const) : null;
    return { adapter: accountOrdersAdapter, scope: `account:${accountId ?? "unknown"}`, topic };
  }
  if (mode === "demo") return { adapter: demoOrdersAdapter, scope: "demo", topic: null };
  return null;
}

type Loaded<T> = {
  data: T | null;
  loadError: { message: string; code: string } | null;
  reconnecting: boolean;
  updatedAt: number | null;
};
const EMPTY: Loaded<never> = { data: null, loadError: null, reconnecting: false, updatedAt: null };

/** Polls while visible and `live`, backs off on failure, refreshes on focus and reconnect. */
function useLive<T>(scope: string, fetcher: (() => Promise<T>) | null, live: (data: T | null) => boolean) {
  const [state, setState] = useScopedState<Loaded<T>>(scope, EMPTY);
  const failures = useRef(0);
  const inFlight = useRef(new Set<string>());
  const [attempt, setAttempt] = useState(0);

  const load = useCallback(async () => {
    if (!fetcher || inFlight.current.has(scope)) return;
    inFlight.current.add(scope);
    try {
      const data = await fetcher();
      failures.current = 0;
      setState({ data, loadError: null, reconnecting: false, updatedAt: Date.now() });
    } catch (error) {
      failures.current += 1;
      setState((current) =>
        current.data
          ? { ...current, reconnecting: true }
          : {
              ...EMPTY,
              loadError: {
                message: error instanceof ApiError ? error.message : "Couldn't load this page.",
                code: error instanceof ApiError ? error.code : "unknown",
              },
            },
      );
    } finally {
      inFlight.current.delete(scope);
    }
  }, [fetcher, scope, setState]);

  const polling = live(state.data);
  useEffect(() => {
    if (!fetcher) return;
    let cancelled = false;
    let timer: number | undefined;
    const schedule = () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(async () => {
        if (cancelled) return;
        if (document.visibilityState === "visible") await load();
        if (!cancelled) schedule();
      }, Math.min(POLL_MS * 2 ** failures.current, MAX_BACKOFF_MS));
    };
    const now = () => {
      if (document.visibilityState !== "visible") return;
      void load().then(() => !cancelled && polling && schedule());
    };
    now();
    document.addEventListener("visibilitychange", now);
    window.addEventListener("online", now);
    window.addEventListener(DEMO_ORDERS_EVENT, now);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", now);
      window.removeEventListener("online", now);
      window.removeEventListener(DEMO_ORDERS_EVENT, now);
    };
  }, [fetcher, load, polling, attempt]);

  const retry = useCallback(() => {
    failures.current = 0;
    setAttempt((n) => n + 1);
  }, []);

  return { ...state, setData: (data: T) => setState({ data, loadError: null, reconnecting: false, updatedAt: Date.now() }), load, retry };
}

export type Notice = { tone: "info" | "error"; text: string } | null;

/**
 * Runs one mutation at a time. Request IDs are reused when the same action is
 * retried after a lost response, so the server can deduplicate it.
 */
function useMutation(scope: string) {
  const pendingScopes = useRef(new Set<string>());
  const [pending, setPending] = useScopedState<string | null>(scope, null);
  const retryByScope = useRef(new Map<string, { key: string; id: string }>());

  const run = useCallback(async <T,>(key: string, action: (requestId: string) => Promise<T>) => {
    if (pendingScopes.current.has(scope)) return { ok: false as const, error: null };
    pendingScopes.current.add(scope);
    setPending(key);
    const previous = retryByScope.current.get(scope);
    const requestId = previous?.key === key ? previous.id : newRequestId();
    retryByScope.current.set(scope, { key, id: requestId });
    try {
      const value = await action(requestId);
      retryByScope.current.delete(scope);
      return { ok: true as const, value };
    } catch (error) {
      // Keep the ID only when we can't know whether the server applied it.
      if (!(error instanceof ApiError && error.status === 0)) retryByScope.current.delete(scope);
      return { ok: false as const, error };
    } finally {
      pendingScopes.current.delete(scope);
      setPending(null);
    }
  }, [scope, setPending]);

  return { pending, run };
}

function failureNotice(error: unknown, lost: string): Notice {
  if (error instanceof ApiError && error.status === 0) return { tone: "error", text: lost };
  if (error instanceof ApiError && error.status === 409) return { tone: "info", text: error.message };
  if (error instanceof ApiError && error.status === 503) {
    return { tone: "error", text: "Checkout isn't available right now. Nothing was charged." };
  }
  return { tone: "error", text: error instanceof ApiError ? error.message : "Something went wrong. Try again." };
}

const checkoutLive = (c: Checkout | null) => c === null || (c.status !== "CONFIRMED" && c.status !== "CANCELLED");

export function useCheckout(poolId: string) {
  const owner = useOrdersAdapter();
  const adapter = owner?.adapter ?? null;
  const fetcher = useCallback(
    async () => (adapter ? (await adapter.getCheckout(poolId)).checkout : Promise.reject(new Error("no adapter"))),
    [adapter, poolId],
  );
  const live = useLive<Checkout>(
    owner ? `${owner.scope}:${poolId}` : "",
    adapter ? fetcher : null,
    checkoutLive,
  );
  useInvalidation(owner?.topic ?? null, CHECKOUT_KINDS, () => void live.load());
  const { pending, run } = useMutation(owner?.scope ?? "");
  const [notice, setNotice] = useScopedState<Notice>(owner?.scope ?? "", null);

  const act = async (key: string, call: (requestId: string, c: Checkout) => Promise<{ checkout: Checkout }>, lost: string) => {
    const c = live.data;
    if (!adapter || !c) return false;
    setNotice(null);
    const result = await run(key, (requestId) => call(requestId, c));
    if (result.ok) {
      live.setData(result.value.checkout);
      return true;
    }
    if (result.error) {
      setNotice(failureNotice(result.error, lost));
      if (result.error instanceof ApiError && result.error.status === 409) await live.load();
    }
    return false;
  };

  return {
    ...live,
    adapter,
    pending,
    notice,
    dismissNotice: () => setNotice(null),
    setEqual: (equal: boolean) =>
      act("split", (requestId, c) => adapter!.setEqual(poolId, { equal, version: c.version, requestId }), "Couldn't reach Quad. Your split choice may not have saved. Try again."),
    setPortions: (itemId: string, portions: number) =>
      act(`shared:${itemId}`, (requestId, c) => adapter!.setPortions(poolId, { itemId, portions, version: c.version, requestId }), "Couldn't reach Quad. Your portions may not have saved. Try again."),
    confirm: () =>
      act("confirm", (requestId, c) => adapter!.confirm(poolId, { quoteVersion: c.quoteVersion, requestId }), "Couldn't reach Quad, so we can't confirm your share was recorded. Try again; it won't be counted twice."),
    pay: () =>
      act("pay", (requestId, c) => adapter!.pay(poolId, { quoteVersion: c.quoteVersion, requestId }), "Couldn't reach Quad, so we can't confirm the payment. Try again; you won't be charged twice."),
    withdraw: () =>
      act("withdraw", (requestId, c) => adapter!.withdraw(poolId, { version: c.version, requestId }), "Couldn't reach Quad. Try again."),
  };
}

const orderLive = (o: Order | null) => o === null || o.status !== "COMPLETED";

export function useOrder(id: string) {
  const owner = useOrdersAdapter();
  const adapter = owner?.adapter ?? null;
  const fetcher = useCallback(
    async () => (adapter ? (await adapter.getOrder(id)).order : Promise.reject(new Error("no adapter"))),
    [adapter, id],
  );
  const live = useLive<Order>(owner ? `${owner.scope}:${id}` : "", adapter ? fetcher : null, orderLive);
  useInvalidation(owner?.topic ?? null, ORDER_KINDS, () => void live.load());
  const { pending, run } = useMutation(owner?.scope ?? "");
  const [notice, setNotice] = useScopedState<Notice>(owner?.scope ?? "", null);

  const apply = async (key: string, call: (requestId: string) => Promise<{ order: Order }>) => {
    if (!adapter) return false;
    setNotice(null);
    const result = await run(key, call);
    if (result.ok) {
      live.setData(result.value.order);
      return true;
    }
    if (result.error) setNotice(failureNotice(result.error, "Couldn't reach Quad. Your change may not have saved. Try again."));
    return false;
  };

  return {
    ...live,
    adapter,
    pending,
    notice,
    setPickup: (assistance: PickupAssistance, alternateHubId: string | null) =>
      apply("pickup", (requestId) => adapter!.setPickup(id, { assistance, alternateHubId, requestId })),
    collect: (code: string) => apply("collect", (requestId) => adapter!.collect(id, { code, requestId })),
    acknowledge: () => apply("acknowledge", (requestId) => adapter!.acknowledgeAdjustments(id, { requestId })),
  };
}

const listLive = () => true;

export function useOrderList() {
  const owner = useOrdersAdapter();
  const adapter = owner?.adapter ?? null;
  const fetcher = useCallback(
    async () => (adapter ? (await adapter.listOrders()).orders : Promise.reject(new Error("no adapter"))),
    [adapter],
  );
  return {
    ...useLive<OrderSummary[]>(owner?.scope ?? "", adapter ? fetcher : null, listLive),
    adapter,
  };
}
