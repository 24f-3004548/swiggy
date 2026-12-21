"use client";

import { Flame } from "lucide-react";
import { DietaryMark } from "@/components/ui/dietary-mark";
import { FoodVisual } from "@/components/ui/food-visual";
import { QuantityStepper } from "@/components/ui/quantity-stepper";
import type { CatalogItem } from "@/lib/client/types";
import { formatRupees } from "@/lib/demo/format";
import { useMarketplace } from "./marketplace-provider";

type Props = {
  item: CatalogItem;
  /** Shown above the name, e.g. the restaurant in search results. */
  context?: string;
  /** Complete solo estimate, shown when a budget filter is active. */
  estimatePaise?: number | null;
};

/** Menu item with price, charges, dietary detail, availability and quantity. */
export function MenuRow({ item, context, estimatePaise }: Props) {
  const { cart, setQuantity } = useMarketplace();
  const quantity =
    cart.status === "ready" ? (cart.lines.find((line) => line.itemId === item.id)?.quantity ?? 0) : 0;
  const busy = cart.status !== "ready" || cart.saving;

  return (
    <li
      id={`item-${item.id}`}
      className={`flex gap-4 border-b border-border py-5 last:border-b-0 ${item.available ? "" : "text-secondary"}`}
    >
      <FoodVisual hints={[item.name]} size="sm" className="size-16 shrink-0 rounded-xl" />
      <div className="min-w-0 flex-1">
        {context ? <p className="text-sm text-secondary">{context}</p> : null}
        <h3 className={`text-[17px] font-semibold tracking-tight ${item.available ? "text-foreground" : ""}`}>
          {item.name}
        </h3>
        <p className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
          <span className={`font-semibold tabular-nums ${item.available ? "text-foreground" : ""}`}>
            {formatRupees(item.pricePaise)}
          </span>
          <DietaryMark tag={item.dietary} />
          {item.spicy ? (
            <span className="inline-flex items-center gap-1">
              <Flame aria-hidden="true" className="size-3.5 text-warning" />
              Spicy
            </span>
          ) : null}
        </p>
        <p className="mt-1.5 line-clamp-2 text-[15px] leading-snug text-secondary">{item.description}</p>
        <p className="mt-1.5 text-[13px] text-secondary tabular-nums">
          Packaging {formatRupees(item.packagingPaise)} · Tax {formatRupees(item.taxPaise)}
          {estimatePaise != null ? ` · Est. ${formatRupees(estimatePaise)} with solo delivery` : null}
        </p>
      </div>
      <div className="flex shrink-0 flex-col items-end justify-center">
        {item.available ? (
          <QuantityStepper
            itemName={item.name}
            quantity={quantity}
            disabled={busy}
            onChange={(next) => setQuantity(item, next)}
          />
        ) : (
          <p className="max-w-28 text-right text-sm font-medium">Unavailable right now</p>
        )}
      </div>
    </li>
  );
}
