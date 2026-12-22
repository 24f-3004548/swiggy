"use client";

import { hubLabelById } from "@/lib/client/campus";
import Link from "next/link";
import { ChevronLeft } from "lucide-react";
import { DemoBadge } from "@/components/demo-badge";
import { CartBar } from "@/components/marketplace/cart-bar";
import { CartNotice } from "@/components/marketplace/cart-notice";
import { useMarketplace } from "@/components/marketplace/marketplace-provider";
import { MenuRow } from "@/components/marketplace/menu-row";
import { RequireHub } from "@/components/marketplace/require-hub";
import { RestaurantPools } from "@/components/pools/pool-opportunities";
import { FoodVisual } from "@/components/ui/food-visual";
import { StatePanel } from "@/components/ui/state-panel";
import type { Hub } from "@/lib/demo/fixture";

export function RestaurantSkeleton() {
  return (
    <div aria-busy="true" aria-label="Loading menu" className="motion-safe:animate-pulse">
      <div className="aspect-[3/1] rounded-2xl bg-surface" />
      <div className="mt-5 h-9 w-64 rounded-lg bg-surface" />
      <div className="mt-3 h-4 w-40 rounded bg-surface" />
      {Array.from({ length: 3 }, (_, i) => (
        <div key={i} className="mt-8 flex justify-between gap-4">
          <div className="flex-1">
            <div className="h-5 w-48 rounded bg-surface" />
            <div className="mt-2 h-4 w-full max-w-md rounded bg-surface" />
          </div>
          <div className="h-11 w-20 rounded-xl bg-surface" />
        </div>
      ))}
    </div>
  );
}

export function RestaurantView({ id }: { id: string }) {
  return (
    <RequireHub fallback={<RestaurantSkeleton />}>
      {({ hub }) => <RestaurantForHub id={id} hub={hub} />}
    </RequireHub>
  );
}

function RestaurantForHub({ id, hub }: { id: string; hub: Hub }) {
  const { catalog, retryCatalog, cart } = useMarketplace();

  if (catalog.status === "loading") return <RestaurantSkeleton />;
  if (catalog.status === "error") {
    return (
      <StatePanel
        tone="error"
        headingLevel={1}
        title={catalog.message}
        body="The menu couldn't load. Your cart is kept."
        action={{ label: "Try again", onClick: retryCatalog }}
      />
    );
  }

  const restaurant = catalog.restaurantsById.get(id);
  if (!restaurant) {
    return (
      <StatePanel
        headingLevel={1}
        title={`This restaurant isn't available at ${hubLabelById(hub.id)}`}
        body="It may not deliver to this pickup hub. Browse what's nearby instead."
        action={{ label: "Explore food", href: "/explore" }}
        secondary={{ label: "Change pickup hub", href: "/onboarding" }}
      />
    );
  }

  const items = catalog.catalog.items.filter((item) => item.restaurantId === restaurant.id);
  const available = items.filter((item) => item.available);
  const unavailable = items.filter((item) => !item.available);
  const otherCartRestaurant =
    cart.status === "ready" && cart.itemCount > 0 && cart.restaurantId !== restaurant.id
      ? catalog.restaurantsById.get(cart.restaurantId ?? "")?.name ?? "another restaurant"
      : null;

  return (
    <div>
      <Link
        href="/explore"
        className="-ml-2 inline-flex h-11 items-center gap-1 rounded-lg px-2 text-[15px] text-secondary hover:text-foreground"
      >
        <ChevronLeft aria-hidden="true" className="size-4" />
        Explore
      </Link>

      <div className="mt-2 grid gap-5 md:grid-cols-[minmax(0,2fr)_minmax(0,3fr)] md:items-end md:gap-8">
        <FoodVisual
          hints={[...restaurant.cuisines, restaurant.name]}
          size="lg"
          className="aspect-[2/1] rounded-2xl md:aspect-[4/3]"
          alt={`Representative dish from ${restaurant.name}`}
          priority
        />
        <header>
          <p className="flex items-center gap-2 text-sm text-secondary">
            Pickup at {hubLabelById(hub.id)}
            <DemoBadge />
          </p>
          <h1 className="mt-2 text-3xl font-semibold tracking-tight sm:text-4xl">{restaurant.name}</h1>
          <p className="mt-2 text-[15px] text-secondary">{restaurant.cuisines.join(" · ")}</p>
          <p className="mt-1 text-[15px] text-secondary">
            {available.length} of {items.length} {items.length === 1 ? "item" : "items"} available · Solo
            delivery estimated in your cart
          </p>
          <Link
            href={`/zero-wait?restaurant=${encodeURIComponent(restaurant.id)}&hub=${encodeURIComponent(hub.id)}`}
            className="mt-3 inline-flex h-11 items-center text-[15px] font-medium underline underline-offset-4 hover:text-secondary"
          >
            Schedule pickup for a class break
          </Link>
        </header>
      </div>

      <RestaurantPools restaurantId={restaurant.id} restaurantName={restaurant.name} />

      <div className="mt-6 space-y-3 empty:hidden">
        <CartNotice />
        {otherCartRestaurant ? (
          <p className="rounded-xl bg-elevated px-4 py-3 text-[15px] text-secondary">
            Your cart has items from {otherCartRestaurant}. Adding from {restaurant.name} will ask
            before replacing them.
          </p>
        ) : null}
      </div>

      <section aria-labelledby="menu-title" className="mt-8 max-w-3xl">
        <h2 id="menu-title" className="text-2xl font-semibold tracking-tight">
          Menu
        </h2>
        {items.length === 0 ? (
          <p className="mt-3 text-[15px] text-secondary">This menu is empty right now.</p>
        ) : (
          <ul className="mt-1">
            {available.map((item) => (
              <MenuRow key={item.id} item={item} />
            ))}
          </ul>
        )}
        {unavailable.length > 0 ? (
          <>
            <h3 className="mt-8 text-lg font-semibold tracking-tight">Unavailable right now</h3>
            <p className="mt-1 text-sm text-secondary">
              Sold out or not being prepared at the moment.
            </p>
            <ul className="mt-1">
              {unavailable.map((item) => (
                <MenuRow key={item.id} item={item} />
              ))}
            </ul>
          </>
        ) : null}
      </section>

      <CartBar restaurantId={restaurant.id} />
    </div>
  );
}
