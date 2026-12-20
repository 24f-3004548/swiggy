"use client";

import { useMemo } from "react";
import { useMarketplace } from "@/components/marketplace/marketplace-provider";
import { usePreferences } from "@/components/use-preferences";
import { matchPools, type PoolMatch } from "@/lib/client/pool-match";
import { usePools } from "./pools-provider";
import { useNow } from "./use-now";

export type MatchesState =
  | { status: "loading" }
  | { status: "unavailable" | "error"; message: string }
  | { status: "ready"; matches: PoolMatch[]; stale: boolean };

/** Ranked, explained pools at the current hub. Re-ranks every 30 s as windows shrink. */
export function usePoolMatches(): MatchesState {
  const { list, serverNow } = usePools();
  const { catalog, cart } = useMarketplace();
  const { state } = usePreferences();
  const now = useNow(30_000);

  return useMemo<MatchesState>(() => {
    if (list.status === "loading" || catalog.status === "loading" || state.status !== "ready" || now === null) {
      return { status: "loading" };
    }
    if (list.status === "unavailable" || list.status === "error") return list;
    if (catalog.status === "error") return { status: "error", message: catalog.message };
    const matches = matchPools({
      pools: list.pools,
      items: catalog.catalog.items,
      itemsById: catalog.itemsById,
      restaurantsById: catalog.restaurantsById,
      preferences: state.preferences,
      cart: cart.status === "ready" ? { restaurantId: cart.restaurantId, lines: cart.lines } : null,
      nowMs: serverNow(now),
    });
    return { status: "ready", matches, stale: list.stale };
  }, [list, catalog, cart, state, now, serverNow]);
}
