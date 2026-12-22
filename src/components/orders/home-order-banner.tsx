"use client";

import Link from "next/link";
import { ArrowRight, Receipt } from "lucide-react";
import { usePools } from "@/components/pools/pools-provider";
import { useOrderList } from "./use-orders";

const STATUS: Record<string, string> = {
  CONFIRMED: "Order placed",
  PREPARING: "Being prepared",
  OUT_FOR_DELIVERY: "On the way to the hub",
  AT_HUB: "Ready at the hub",
};

/** One next step on Home: confirm a locked pool's share, or follow an active order. */
export function HomeOrderBanner() {
  const { lockedMembership } = usePools();
  const list = useOrderList();
  const orders = list.data ?? [];
  const active = orders.find((o) => o.status !== "COMPLETED");
  const checkoutStatus = lockedMembership?.checkoutStatus ?? null;
  const needsCheckout =
    lockedMembership && (checkoutStatus === "AWAITING_CONFIRMATION" || checkoutStatus === "AWAITING_PAYMENT");

  if (!active && !needsCheckout) return null;
  const href = needsCheckout ? `/checkout?pool=${encodeURIComponent(lockedMembership.id)}` : `/orders/${active!.id}`;
  const title = needsCheckout ? "Your pool locked" : STATUS[active!.status];
  const body = needsCheckout ? "Review and confirm your share before the window closes." : "Track your bag and see your pickup code.";

  return (
    <Link
      href={href}
      className="mt-6 flex items-center gap-4 rounded-2xl border border-foreground px-4 py-3.5 transition-colors hover:bg-elevated"
    >
      <span aria-hidden="true" className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-brand text-white dark:text-[#141414]">
        <Receipt className="size-5" />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block font-semibold">{title}</span>
        <span className="block text-sm text-secondary">{body}</span>
      </span>
      <ArrowRight aria-hidden="true" className="size-5 shrink-0" />
    </Link>
  );
}
