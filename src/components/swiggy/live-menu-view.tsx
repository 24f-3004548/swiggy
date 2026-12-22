"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { ChevronLeft } from "lucide-react";
import { StatePanel } from "@/components/ui/state-panel";
import { ApiError } from "@/lib/client/api";
import { swiggyApi, type SwiggyDish, type SwiggyMenu } from "@/lib/client/swiggy-api";
import { PoweredBySwiggy } from "./swiggy-connection";

type MenuState = { kind: "loading" } | { kind: "ready"; menu: SwiggyMenu } | { kind: "error"; code: string; message: string };

/** Read-only live menu. Prices are shown as Swiggy reports them; nothing can be added to a cart. */
export function LiveMenuView({ id, campusId }: { id: string; campusId: string }) {
  const [state, setState] = useState<MenuState>({ kind: "loading" });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let live = true;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- show progress for the new request
    setState({ kind: "loading" });
    swiggyApi.menu(id, campusId).then(
      (menu) => live && setState({ kind: "ready", menu }),
      (error: unknown) =>
        live &&
        setState({
          kind: "error",
          code: error instanceof ApiError ? error.code : "unknown",
          message: error instanceof ApiError ? error.message : "Couldn't load this menu.",
        }),
    );
    return () => {
      live = false;
    };
  }, [id, campusId, attempt]);

  const back = (
    <Link href="/discover" className="inline-flex h-11 items-center gap-1 text-[15px] text-secondary hover:text-foreground">
      <ChevronLeft aria-hidden="true" className="size-4" />
      Live on Swiggy
    </Link>
  );

  if (state.kind === "loading") {
    return (
      <div className="space-y-6" aria-busy="true">
        {back}
        <div className="h-10 w-64 rounded-lg bg-surface motion-safe:animate-pulse" />
        {Array.from({ length: 5 }, (_, i) => (
          <div key={i} className="h-16 rounded-xl bg-surface motion-safe:animate-pulse" />
        ))}
      </div>
    );
  }
  if (state.kind === "error") {
    const needsConnect = state.code === "swiggy_not_connected" || state.code === "swiggy_expired";
    return (
      <div className="space-y-6">
        {back}
        <StatePanel
          tone="error"
          headingLevel={1}
          title={needsConnect ? "Reconnect Swiggy to see this menu" : "Couldn't load this menu"}
          body={needsConnect ? "Your Swiggy connection expired or was disconnected." : state.message}
          action={needsConnect ? { label: "Go to Swiggy connection", href: "/discover" } : { label: "Try again", onClick: () => setAttempt((n) => n + 1) }}
        />
      </div>
    );
  }

  const { menu } = state;
  return (
    <div className="space-y-8 pb-12">
      <div>
        {back}
        <p className="mt-2 flex flex-wrap items-center gap-2 text-sm">
          <span className="font-semibold">Live Swiggy listing</span>
          <PoweredBySwiggy />
        </p>
        <h1 className="mt-1 text-3xl font-semibold tracking-tight sm:text-4xl">{menu.restaurant.name}</h1>
        <p className="mt-1 text-[15px] text-secondary">
          {[menu.restaurant.areaName, menu.restaurant.deliveryTime, menu.restaurant.isOpen === null ? "Availability unavailable" : menu.restaurant.isOpen ? "Open" : "Closed"]
            .filter(Boolean)
            .join(" · ")}
        </p>
        <p className="mt-3 max-w-2xl rounded-xl bg-elevated px-4 py-3 text-[15px] text-secondary">
          Read-only. Prices are exactly as Swiggy reports them, and these items can&apos;t be added to a Quad cart or
          pool.
        </p>
      </div>
      {menu.categories.map((category) => (
        <section key={category.title} aria-labelledby={`cat-${category.title}`}>
          <h2 id={`cat-${category.title}`} className="text-xl font-semibold tracking-tight">
            {category.title}
          </h2>
          <ul className="mt-2 divide-y divide-border">
            {category.dishes.map((dish, i) => (
              <li key={dish.providerId ?? `${dish.name}-${i}`}>
                <LiveDish dish={dish} />
              </li>
            ))}
          </ul>
        </section>
      ))}
      <PoweredBySwiggy />
    </div>
  );
}

function LiveDish({ dish }: { dish: SwiggyDish }) {
  return (
    <div className="flex items-start justify-between gap-4 py-3">
      <div className="min-w-0">
        <p className="font-medium">
          {dish.veg === true ? <span className="sr-only">Vegetarian. </span> : null}
          {dish.name}
        </p>
        {dish.description ? <p className="mt-0.5 line-clamp-2 text-sm text-secondary">{dish.description}</p> : null}
        {dish.inStock === false ? <p className="mt-0.5 text-sm text-secondary">Out of stock</p> : null}
      </div>
      <p className="shrink-0 text-right text-sm tabular-nums">
        {dish.price ? (
          <>
            {dish.price.amount}
            <span className="block text-xs text-secondary">as reported</span>
          </>
        ) : (
          <span className="text-secondary">Price unavailable</span>
        )}
      </p>
    </div>
  );
}
