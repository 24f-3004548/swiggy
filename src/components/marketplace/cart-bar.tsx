"use client";

import Link from "next/link";
import { ShoppingBag } from "lucide-react";
import { formatRupees } from "@/lib/demo/format";
import { useMarketplace } from "./marketplace-provider";

/** Sticky summary above the mobile nav while the cart holds this restaurant's items. */
export function CartBar({ restaurantId }: { restaurantId: string }) {
  const { cart } = useMarketplace();
  if (cart.status !== "ready" || cart.restaurantId !== restaurantId || cart.itemCount === 0) return null;

  return (
    <div className="sticky bottom-[calc(var(--nav-height)+env(safe-area-inset-bottom)+0.75rem)] z-10 mt-8 lg:bottom-6">
      <Link
        href="/cart"
        className="flex h-14 items-center gap-3 rounded-2xl bg-foreground px-5 text-background shadow-[0_8px_24px_rgb(20_20_20/0.18)] transition-colors hover:bg-foreground/90"
      >
        <ShoppingBag aria-hidden="true" className="size-5" />
        <span className="font-semibold">
          {cart.itemCount} {cart.itemCount === 1 ? "item" : "items"}
        </span>
        <span className="ml-auto flex items-baseline gap-2 tabular-nums">
          {cart.quote ? (
            <>
              <span className="text-sm text-background/70">{cart.saving ? "Updating" : "Est."}</span>
              <span className="font-semibold">{formatRupees(cart.quote.totalPaise)}</span>
            </>
          ) : null}
          <span className="font-semibold">View cart</span>
        </span>
      </Link>
    </div>
  );
}
