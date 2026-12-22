"use client";

import { hubLabelById } from "@/lib/client/campus";
import Link from "next/link";
import { ChevronRight } from "lucide-react";
import { DemoBadge } from "@/components/demo-badge";
import { CartNotice } from "@/components/marketplace/cart-notice";
import { useMarketplace } from "@/components/marketplace/marketplace-provider";
import { RequireHub } from "@/components/marketplace/require-hub";
import { CartPoolOffer } from "@/components/pools/pool-opportunities";
import { usePreferences } from "@/components/use-preferences";
import { QuantityStepper } from "@/components/ui/quantity-stepper";
import { FoodVisual } from "@/components/ui/food-visual";
import { StatePanel } from "@/components/ui/state-panel";
import { formatRupees } from "@/lib/demo/format";
import type { Hub } from "@/lib/demo/fixture";
import { PriceBreakdown } from "./price-breakdown";

export function CartSkeleton() {
  return (
    <div aria-busy="true" aria-label="Loading cart" className="motion-safe:animate-pulse">
      <div className="h-9 w-48 rounded-lg bg-surface" />
      <div className="mt-8 grid gap-8 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <div className="space-y-6">
          {Array.from({ length: 2 }, (_, i) => (
            <div key={i} className="flex justify-between gap-4">
              <div className="flex-1">
                <div className="h-5 w-48 rounded bg-surface" />
                <div className="mt-2 h-4 w-24 rounded bg-surface" />
              </div>
              <div className="h-11 w-28 rounded-xl bg-surface" />
            </div>
          ))}
        </div>
        <div className="h-56 rounded-2xl bg-surface" />
      </div>
    </div>
  );
}

export function CartView() {
  return (
    <RequireHub fallback={<CartSkeleton />}>{({ hub }) => <CartForHub hub={hub} />}</RequireHub>
  );
}

function CartHeading({ demo, hub }: { demo: boolean; hub: Hub }) {
  return (
    <header>
      <h1 className="flex flex-wrap items-center gap-3 text-3xl font-semibold tracking-tight">
        Your cart
        {demo ? <DemoBadge label="Demo cart" /> : null}
      </h1>
      <p className="mt-1 text-[15px] text-secondary">
        Pickup at {hubLabelById(hub.id)}. Each pickup hub keeps its own cart.
      </p>
    </header>
  );
}

export function CartForHub({ hub }: { hub: Hub }) {
  const { mode } = usePreferences();
  const { catalog, retryCatalog, cart, retryCart, setQuantity, removeLine } = useMarketplace();
  const demo = mode === "demo";

  if (cart.status === "loading" || catalog.status === "loading") return <CartSkeleton />;

  if (cart.status === "error") {
    return (
      <div className="space-y-6">
        <CartHeading demo={demo} hub={hub} />
        <StatePanel
          tone="error"
          title="Couldn't load your cart"
          body={cart.message}
          action={{ label: "Try again", onClick: retryCart }}
        />
      </div>
    );
  }

  const recoveredNote = cart.recovered ? (
    <p role="status" className="rounded-xl bg-elevated px-4 py-3 text-[15px] text-secondary">
      The cart saved in this browser couldn&apos;t be read, so it was reset.
    </p>
  ) : null;

  if (cart.lines.length === 0) {
    return (
      <div className="space-y-6">
        <CartHeading demo={demo} hub={hub} />
        <CartNotice />
        {recoveredNote}
        <StatePanel
          title="Your cart is empty"
          artifact="takeaway-bag"
          body={`Add dishes from a restaurant that delivers to ${hubLabelById(hub.id)}.`}
          action={{ label: "Explore food", href: "/explore" }}
        />
      </div>
    );
  }

  if (catalog.status === "error") {
    return (
      <div className="space-y-6">
        <CartHeading demo={demo} hub={hub} />
        <StatePanel
          tone="error"
          title={catalog.message}
          body="Item details couldn't load. Your cart is kept."
          action={{ label: "Try again", onClick: retryCatalog }}
        />
      </div>
    );
  }

  const restaurant = cart.restaurantId ? catalog.restaurantsById.get(cart.restaurantId) : undefined;
  const busy = cart.saving;
  const unavailableCount = cart.lines.filter((line) => !catalog.itemsById.get(line.itemId)?.available).length;

  return (
    <div className="space-y-6">
      <CartHeading demo={demo} hub={hub} />
      <div className="space-y-3 empty:hidden">
        <CartNotice />
        {recoveredNote}
      </div>

      <div className="grid grid-cols-[minmax(0,1fr)] gap-8 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)] lg:items-start">
        <section aria-labelledby="cart-items-title">
          <h2 id="cart-items-title" className="text-lg font-semibold tracking-tight">
            {restaurant ? (
              <Link
                href={`/restaurant/${restaurant.id}`}
                className="inline-flex items-center gap-1 hover:text-secondary"
              >
                {restaurant.name}
                <ChevronRight aria-hidden="true" className="size-4" />
              </Link>
            ) : (
              "Items"
            )}
          </h2>
          {unavailableCount > 0 ? (
            <p className="mt-2 text-[15px] text-secondary">
              {unavailableCount === 1 ? "One item is" : `${unavailableCount} items are`} unavailable and
              left out of the estimate. Remove {unavailableCount === 1 ? "it" : "them"} to continue.
            </p>
          ) : null}
          <ul className="mt-2">
            {cart.lines.map((line) => {
              const item = catalog.itemsById.get(line.itemId);
              const name = item?.name ?? "Item no longer on the menu";
              const orderable = item?.available === true;
              return (
                <li
                  key={line.itemId}
                  className="flex items-center gap-4 border-b border-border py-4 last:border-b-0"
                >
                  <FoodVisual hints={[name]} size="sm" className="size-14 shrink-0 rounded-lg" />
                  <div className="min-w-0 flex-1">
                    <p className={`truncate font-medium ${orderable ? "" : "text-secondary"}`}>{name}</p>
                    <p className="mt-0.5 text-sm text-secondary tabular-nums">
                      {item && orderable
                        ? `${formatRupees(item.pricePaise)} each · ${formatRupees(item.pricePaise * line.quantity)}`
                        : `Unavailable right now · Qty ${line.quantity}`}
                    </p>
                  </div>
                  {orderable && item ? (
                    <QuantityStepper
                      itemName={item.name}
                      quantity={line.quantity}
                      disabled={busy}
                      size="sm"
                      onChange={(next) => setQuantity(item, next)}
                    />
                  ) : (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => removeLine(line.itemId)}
                      aria-label={`Remove ${name}`}
                      className="inline-flex h-10 items-center rounded-xl border border-border-strong px-4 text-[15px] font-semibold hover:border-foreground disabled:opacity-50"
                    >
                      Remove
                    </button>
                  )}
                </li>
              );
            })}
          </ul>
          {restaurant ? (
            <Link
              href={`/restaurant/${restaurant.id}`}
              className="mt-3 inline-flex h-11 items-center text-[15px] font-medium underline underline-offset-4 hover:text-secondary"
            >
              Add more from {restaurant.name}
            </Link>
          ) : null}
          {restaurant ? (
            <Link
              href={`/zero-wait?restaurant=${encodeURIComponent(restaurant.id)}&hub=${encodeURIComponent(hub.id)}`}
              className="mt-1 flex h-11 w-fit items-center text-[15px] font-medium underline underline-offset-4 hover:text-secondary"
            >
              Schedule for a class break
            </Link>
          ) : null}
        </section>

        <div className="space-y-4 lg:sticky lg:top-[calc(var(--nav-height)+1.5rem)]">
        <section aria-labelledby="estimate-title" className="rounded-2xl border border-border p-5 sm:p-6">
          <h2 id="estimate-title" className="flex items-center gap-2 text-lg font-semibold tracking-tight">
            Price estimate
            <DemoBadge />
          </h2>
          <div className="mt-4">
            {cart.quote ? (
              <PriceBreakdown quote={cart.quote} stale={busy} />
            ) : (
              <p className="text-[15px] text-secondary">
                No estimate yet. Remove unavailable items to see one.
              </p>
            )}
          </div>
          <p className="mt-2 text-sm leading-relaxed text-secondary">
            Solo delivery is shown. Prices, availability and fees are rechecked before any order.
            Checkout happens through a pool: when it locks, you confirm your share there.
          </p>
        </section>
        <CartPoolOffer />
        </div>
      </div>
    </div>
  );
}
