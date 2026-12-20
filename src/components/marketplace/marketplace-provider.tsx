"use client";

import {
  createContext,
  use,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from "react";
import { usePreferences } from "@/components/use-preferences";
import { ApiError, api } from "@/lib/client/api";
import {
  EMPTY_DEMO_CART,
  countItems,
  demoCartKey,
  parseDemoCart,
  quoteDemoLines,
  serializeDemoCart,
  withQuantity,
  type StoredDemoCart,
} from "@/lib/client/cart";
import type { Cart, CartLine, Catalog, CatalogItem } from "@/lib/client/types";
import type { Restaurant } from "@/lib/demo/fixture";
import type { Quote } from "@/lib/pricing";
import { ReplaceCartDialog } from "./replace-cart-dialog";

export type CatalogState =
  | { status: "loading" }
  | { status: "error"; message: string }
  | {
      status: "ready";
      catalog: Catalog;
      itemsById: Map<string, CatalogItem>;
      restaurantsById: Map<string, Restaurant>;
    };

export type CartNotice = { tone: "error" | "info"; text: string } | null;

export type CartState =
  | { status: "loading" }
  | { status: "error"; message: string }
  | {
      status: "ready";
      restaurantId: string | null;
      lines: CartLine[];
      itemCount: number;
      quote: Quote | null;
      /** A write is in flight; the quote may be out of date until it settles. */
      saving: boolean;
      /** Stored demo cart was unreadable and was reset. */
      recovered: boolean;
    };

type MarketplaceValue = {
  hubId: string | null;
  catalog: CatalogState;
  retryCatalog: () => void;
  cart: CartState;
  retryCart: () => void;
  notice: CartNotice;
  dismissNotice: () => void;
  /** Sets a line's quantity. Adding from another restaurant asks before replacing the cart. */
  setQuantity: (item: CatalogItem, quantity: number) => void;
  removeLine: (itemId: string) => void;
};

const MarketplaceContext = createContext<MarketplaceValue | null>(null);

export function MarketplaceProvider({ children }: { children: ReactNode }) {
  const { state, mode } = usePreferences();
  const active = state.status === "ready" && (mode === "demo" || mode === "account");
  return (
    <HubMarketplace hubId={active ? state.preferences.hubId : null} account={mode === "account"}>
      {children}
    </HubMarketplace>
  );
}

export function useMarketplace() {
  const context = use(MarketplaceContext);
  if (!context) throw new Error("useMarketplace must be used inside MarketplaceProvider");
  return context;
}

// ---------------------------------------------------------------------------

/**
 * State that belongs to one scope (mode and hub). Reads from another scope
 * return `initial`, and writes are tagged with the scope current when the
 * setter was created, so late responses for a previous hub are ignored.
 * This resets per hub without remounting the app below the provider.
 */
function useScopedState<T>(scope: string, initial: T) {
  const [stored, setStored] = useState<{ scope: string; value: T }>({ scope, value: initial });
  const value = stored.scope === scope ? stored.value : initial;
  const set = useCallback(
    (next: T | ((current: T) => T)) =>
      setStored((prev) => {
        const current = prev.scope === scope ? prev.value : initial;
        return {
          scope,
          value: typeof next === "function" ? (next as (current: T) => T)(current) : next,
        };
      }),
    // `initial` is a module constant at every call site.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [scope],
  );
  return [value, set] as const;
}

const CATALOG_LOADING: CatalogState = { status: "loading" };

function useCatalog(hubId: string | null) {
  const [catalog, setCatalog] = useScopedState<CatalogState>(hubId ?? "", CATALOG_LOADING);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (hubId === null) return;
    let cancelled = false;
    api.getCatalog(hubId).then(
      (data) => {
        if (cancelled) return;
        setCatalog({
          status: "ready",
          catalog: data,
          itemsById: new Map(data.items.map((item) => [item.id, item])),
          restaurantsById: new Map(data.restaurants.map((r) => [r.id, r])),
        });
      },
      (error: unknown) => {
        if (cancelled) return;
        setCatalog({
          status: "error",
          message:
            error instanceof ApiError && error.unavailable
              ? "Couldn't reach restaurant data."
              : "Couldn't load restaurants.",
        });
      },
    );
    return () => {
      cancelled = true;
    };
  }, [hubId, attempt, setCatalog]);

  const retry = useCallback(() => {
    setCatalog(CATALOG_LOADING);
    setAttempt((n) => n + 1);
  }, [setCatalog]);

  return { catalog, retry };
}

// ---- Demo cart: this browser's storage, one cart per hub ----

const DEMO_CART_EVENT = "quad:demo-cart-change";

function useDemoCartStore(hubId: string | null, enabled: boolean) {
  const key = enabled && hubId !== null ? demoCartKey(hubId) : null;
  const subscribe = useCallback((onChange: () => void) => {
    if (key === null) return () => {};
    const onStorage = (event: StorageEvent) => {
      if (event.key === null || event.key === key) onChange();
    };
    window.addEventListener("storage", onStorage);
    window.addEventListener(DEMO_CART_EVENT, onChange);
    return () => {
      window.removeEventListener("storage", onStorage);
      window.removeEventListener(DEMO_CART_EVENT, onChange);
    };
  }, [key]);
  const raw = useSyncExternalStore(
    subscribe,
    () => {
      if (key === null) return undefined;
      try {
        return window.localStorage.getItem(key);
      } catch {
        return null;
      }
    },
    () => undefined,
  );
  const parsed = useMemo(() => (raw === undefined ? null : parseDemoCart(raw)), [raw]);

  const write = useCallback(
    (cart: StoredDemoCart): boolean => {
      if (key === null) return false;
      try {
        if (cart.lines.length === 0) window.localStorage.removeItem(key);
        else window.localStorage.setItem(key, serializeDemoCart(cart));
      } catch {
        return false;
      }
      window.dispatchEvent(new Event(DEMO_CART_EVENT));
      return true;
    },
    [key],
  );

  return { parsed, write };
}

// ---- Account cart: server state with versioned writes ----

type RemoteCart = { cart: Cart | null; error: string | null; saving: boolean };
const REMOTE_EMPTY: RemoteCart = { cart: null, error: null, saving: false };

function useAccountCart(hubId: string | null, enabled: boolean) {
  const [remote, setRemote] = useScopedState<RemoteCart>(
    enabled && hubId !== null ? `account:${hubId}` : "",
    REMOTE_EMPTY,
  );
  const [attempt, setAttempt] = useState(0);
  const setCart = useCallback(
    (cart: Cart) => setRemote((current) => ({ ...current, cart, error: null })),
    [setRemote],
  );
  const setSaving = useCallback(
    (saving: boolean) => setRemote((current) => ({ ...current, saving })),
    [setRemote],
  );

  useEffect(() => {
    if (!enabled || hubId === null) return;
    let cancelled = false;
    api.getCart(hubId).then(
      (data) => {
        if (!cancelled) setCart(data);
      },
      (err: unknown) => {
        if (cancelled) return;
        setRemote({
          ...REMOTE_EMPTY,
          error:
            err instanceof ApiError && err.status === 401
              ? "Your session ended. Sign in again to see your cart."
              : "Couldn't load your cart.",
        });
      },
    );
    return () => {
      cancelled = true;
    };
  }, [hubId, enabled, attempt, setCart, setRemote]);

  const retry = useCallback(() => {
    setRemote(REMOTE_EMPTY);
    setAttempt((n) => n + 1);
  }, [setRemote]);

  return { cart: remote.cart, setCart, error: remote.error, retry, saving: remote.saving, setSaving };
}

// ---------------------------------------------------------------------------

type PendingReplace = { item: CatalogItem; quantity: number; currentRestaurant: string };

function HubMarketplace({
  hubId,
  account,
  children,
}: {
  /** Null until a campus and hub are known for the current mode. */
  hubId: string | null;
  account: boolean;
  children: ReactNode;
}) {
  // Demo and account data, and each hub's cart, never share state.
  const scope = hubId === null ? "" : `${account ? "account" : "demo"}:${hubId}`;
  const { catalog, retry: retryCatalog } = useCatalog(hubId);
  const demo = useDemoCartStore(hubId, !account);
  const remote = useAccountCart(hubId, account);
  const [notice, setNotice] = useScopedState<CartNotice>(scope, null);
  const [pendingReplace, setPendingReplace] = useScopedState<PendingReplace | null>(scope, null);
  const savingRef = useRef(false);

  const itemsById = catalog.status === "ready" ? catalog.itemsById : null;
  const restaurantsById = catalog.status === "ready" ? catalog.restaurantsById : null;

  const cart = useMemo<CartState>(() => {
    if (hubId === null) return { status: "loading" };
    if (account) {
      if (remote.error) return { status: "error", message: remote.error };
      if (!remote.cart) return { status: "loading" };
      return {
        status: "ready",
        restaurantId: remote.cart.restaurantId,
        lines: remote.cart.lines,
        itemCount: countItems(remote.cart.lines),
        quote: remote.cart.quote,
        saving: remote.saving,
        recovered: false,
      };
    }
    if (!demo.parsed) return { status: "loading" };
    const { cart: stored, invalid } = demo.parsed;
    return {
      status: "ready",
      restaurantId: stored.restaurantId,
      lines: stored.lines,
      itemCount: countItems(stored.lines),
      quote: itemsById ? quoteDemoLines(stored.lines, itemsById) : null,
      saving: false,
      recovered: invalid,
    };
  }, [hubId, account, remote.cart, remote.error, remote.saving, demo.parsed, itemsById]);

  const commit = useCallback(
    async (restaurantId: string | null, lines: CartLine[]) => {
      if (hubId === null) return;
      const nextRestaurant = lines.length === 0 ? null : restaurantId;
      if (!account) {
        const current = demo.parsed?.cart ?? EMPTY_DEMO_CART;
        const ok = demo.write({ restaurantId: nextRestaurant, lines, version: current.version + 1 });
        setNotice(ok ? null : { tone: "error", text: "Couldn't save your cart. Try again." });
        return;
      }

      const previous = remote.cart;
      if (!previous || savingRef.current) return;
      savingRef.current = true;
      remote.setSaving(true);
      // Show the new quantities immediately; the quote settles when the server answers.
      remote.setCart({ ...previous, restaurantId: nextRestaurant, lines });
      try {
        const updated = await api.putCart(hubId, previous.version, lines);
        remote.setCart(updated);
        setNotice(null);
      } catch (error) {
        if (error instanceof ApiError && error.status === 409) {
          try {
            remote.setCart(await api.getCart(hubId));
            setNotice({
              tone: "info",
              text: "Your cart changed in another window. We loaded the latest version, so check it and try again.",
            });
          } catch {
            remote.setCart(previous);
            setNotice({ tone: "error", text: "Your cart changed elsewhere and couldn't be refreshed. Try again." });
          }
        } else {
          remote.setCart(previous);
          setNotice({
            tone: "error",
            text:
              error instanceof ApiError && error.status === 401
                ? "Your session ended. Sign in again to update your cart."
                : error instanceof ApiError && error.status === 422
                  ? error.message
                  : "Couldn't save your cart. Try again.",
          });
        }
      } finally {
        savingRef.current = false;
        remote.setSaving(false);
      }
    },
    [account, demo, hubId, remote, setNotice],
  );

  const setQuantity = useCallback(
    (item: CatalogItem, quantity: number) => {
      if (cart.status !== "ready") return;
      const otherRestaurant =
        cart.restaurantId !== null && cart.restaurantId !== item.restaurantId && cart.lines.length > 0;
      if (otherRestaurant && quantity > 0) {
        const name = restaurantsById?.get(cart.restaurantId!)?.name ?? "another restaurant";
        setPendingReplace({ item, quantity, currentRestaurant: name });
        return;
      }
      if (quantity > 0 && !item.available) return;
      void commit(item.restaurantId, withQuantity(cart.lines, item.id, quantity));
    },
    [cart, commit, restaurantsById, setPendingReplace],
  );

  const removeLine = useCallback(
    (itemId: string) => {
      if (cart.status !== "ready") return;
      void commit(cart.restaurantId, withQuantity(cart.lines, itemId, 0));
    },
    [cart, commit],
  );

  const retryCart = useCallback(() => {
    setNotice(null);
    remote.retry();
  }, [remote, setNotice]);

  const value = useMemo<MarketplaceValue>(
    () => ({
      hubId,
      catalog,
      retryCatalog,
      cart,
      retryCart,
      notice,
      dismissNotice: () => setNotice(null),
      setQuantity,
      removeLine,
    }),
    [hubId, catalog, retryCatalog, cart, retryCart, notice, setNotice, setQuantity, removeLine],
  );

  const pendingCount = cart.status === "ready" ? cart.itemCount : 0;

  return (
    <MarketplaceContext value={value}>
      {children}
      <ReplaceCartDialog
        open={pendingReplace !== null}
        currentRestaurant={pendingReplace?.currentRestaurant ?? ""}
        newRestaurant={
          (pendingReplace && restaurantsById?.get(pendingReplace.item.restaurantId)?.name) ?? ""
        }
        itemCount={pendingCount}
        onCancel={() => setPendingReplace(null)}
        onConfirm={() => {
          if (pendingReplace) {
            const { item, quantity } = pendingReplace;
            void commit(item.restaurantId, [{ itemId: item.id, quantity }]);
          }
          setPendingReplace(null);
        }}
      />
    </MarketplaceContext>
  );
}
