"use client";

import Link from "next/link";
import { Info } from "lucide-react";
import { useMarketplace } from "@/components/marketplace/marketplace-provider";
import { usePools } from "@/components/pools/pools-provider";
import { usePreferences } from "@/components/use-preferences";
import { hubLabelById } from "@/lib/client/campus";

export type SwitchImpact = {
  /** The saved hub the student would leave, or null on first setup. */
  fromHubId: string | null;
  fromLabel: string;
  cartCount: number;
  poolId: string | null;
  poolLocked: boolean;
  /** True when leaving the hub affects a cart or a pool. */
  hasConflict: boolean;
};

/**
 * What changes if the student moves their pickup point away from the saved
 * hub. Carts are kept per hub and pools stay at the hub they were joined at;
 * nothing is moved, merged or left automatically.
 */
export function useSwitchImpact(targetHubId: string | null): SwitchImpact {
  const { state } = usePreferences();
  const { cart } = useMarketplace();
  const { membership, lockedMembership } = usePools();
  const fromHubId = state.status === "ready" ? state.preferences.hubId : null;
  const leaving = fromHubId !== null && targetHubId !== null && targetHubId !== fromHubId;
  const cartCount = leaving && cart.status === "ready" ? cart.itemCount : 0;
  const pool = leaving ? (membership ?? lockedMembership) : null;
  return {
    fromHubId,
    fromLabel: fromHubId ? hubLabelById(fromHubId) : "",
    cartCount,
    poolId: pool?.id ?? null,
    poolLocked: pool?.status === "LOCKED",
    hasConflict: cartCount > 0 || pool !== null,
  };
}

/** Plain-language explanation shown before a switch is saved. */
export function SwitchImpactNotice({ impact, id }: { impact: SwitchImpact; id?: string }) {
  if (!impact.hasConflict) return null;
  const { cartCount, fromLabel, poolId, poolLocked } = impact;
  return (
    <div id={id} className="flex gap-3 rounded-xl border border-border-strong bg-elevated p-4 text-[15px] leading-relaxed">
      <Info aria-hidden="true" className="mt-0.5 size-5 shrink-0 text-warning" />
      <div className="space-y-2">
        <p className="font-semibold">Before you switch from {fromLabel}</p>
        {cartCount > 0 ? (
          <p>
            Each pickup point keeps its own cart. Your {cartCount} {cartCount === 1 ? "item" : "items"} at {fromLabel}{" "}
            stay there and come back when you switch back. Nothing moves to the new pickup point.
          </p>
        ) : null}
        {poolId ? (
          <p>
            {poolLocked
              ? `Your locked pool stays at ${fromLabel}. Collect that order there.`
              : `Joined pools stay at their pickup point. You're still in a pool at ${fromLabel}; leave it from the pool room if you won't collect there.`}{" "}
            <Link href={`/pools/${encodeURIComponent(poolId)}`} className="font-medium underline underline-offset-4">
              Open pool room
            </Link>
          </p>
        ) : null}
      </div>
    </div>
  );
}
