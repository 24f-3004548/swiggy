"use client";

import Link from "next/link";
import { useState } from "react";
import { Plus } from "lucide-react";
import { DemoBadge } from "@/components/demo-badge";
import { useMarketplace } from "@/components/marketplace/marketplace-provider";
import { RequireHub } from "@/components/marketplace/require-hub";
import { StatePanel } from "@/components/ui/state-panel";
import type { PoolMatch } from "@/lib/client/pool-match";
import type { Hub } from "@/lib/demo/fixture";
import { formatRupees } from "@/lib/demo/format";
import type { Preferences } from "@/lib/demo/preferences";
import { PoolCard } from "./pool-card";
import { usePools } from "./pools-provider";
import { usePoolMatches } from "./use-pool-matches";
import { hubLabelById } from "@/lib/client/campus";

export function PoolsSkeleton() {
  return (
    <div aria-busy="true" aria-label="Loading pools" className="grid gap-4 motion-safe:animate-pulse sm:grid-cols-2 xl:grid-cols-3">
      {Array.from({ length: 3 }, (_, i) => (
        <div key={i} className="h-52 rounded-2xl bg-surface" />
      ))}
    </div>
  );
}

export function PoolsView() {
  return (
    <RequireHub fallback={<PoolsSkeleton />}>
      {({ hub, preferences }) => <PoolsForHub hub={hub} preferences={preferences} />}
    </RequireHub>
  );
}

type Filters = { room: boolean; cart: boolean; budget: boolean };

function PoolsForHub({ hub, preferences }: { hub: Hub; preferences: Preferences }) {
  const state = usePoolMatches();
  const { adapter, refresh, membership, lockedMembership } = usePools();
  const { catalog, cart } = useMarketplace();
  const [filters, setFilters] = useState<Filters>({ room: false, cart: false, budget: false });
  const simulated = adapter?.kind === "demo";
  const cartRestaurant = cart.status === "ready" && cart.lines.length > 0 ? cart.restaurantId : null;

  const header = (
    <header className="flex flex-wrap items-end justify-between gap-4">
      <div>
        <h1 className="flex flex-wrap items-center gap-3 text-3xl font-semibold tracking-tight sm:text-4xl">
          Pools
          {simulated ? <DemoBadge label="Demo simulation" /> : null}
        </h1>
        <p className="mt-1 text-[15px] text-secondary">
          Share one delivery to {hubLabelById(hub.id)}. Each student keeps a private cart.
        </p>
      </div>
      {membership ? null : (
        <Link
          href="/pools/create"
          className="inline-flex h-11 items-center gap-2 rounded-xl bg-foreground px-4 text-[15px] font-semibold text-background transition-colors hover:bg-foreground/85"
        >
          <Plus aria-hidden="true" className="size-4" strokeWidth={2.5} />
          Start a pool
        </Link>
      )}
    </header>
  );

  if (state.status === "loading") {
    return (
      <div className="space-y-8">
        {header}
        <PoolsSkeleton />
      </div>
    );
  }
  if (state.status !== "ready") {
    return (
      <div className="space-y-8">
        {header}
        <StatePanel
          tone="error"
          title={state.status === "unavailable" ? state.message : "Couldn't load pools"}
          body={state.status === "error" ? state.message : "Ordering on your own still works."}
          action={{ label: "Try again", onClick: refresh }}
          secondary={{ label: "Explore food", href: "/explore" }}
        />
      </div>
    );
  }

  const nameOf = (m: PoolMatch) =>
    m.restaurant?.name ?? (catalog.status === "ready" ? catalog.restaurantsById.get(m.pool.restaurantId)?.name : undefined) ?? "Restaurant";
  const mine = state.matches.filter((m) => m.pool.joined);
  const others = state.matches.filter((m) => !m.pool.joined);
  const visible = others.filter(
    (m) =>
      (!filters.room || m.pool.participants < m.pool.capacity) &&
      (!filters.cart || m.usesCart) &&
      (!filters.budget || !m.blockers.some((b) => b.startsWith("Over your"))),
  );
  const matches = visible.filter((m) => m.compatible);
  const rest = visible.filter((m) => !m.compatible);
  const anyFilter = filters.room || filters.cart || filters.budget;

  const card = (m: PoolMatch, withReasons: boolean) => (
    <li key={m.pool.id}>
      <PoolCard
        pool={m.pool}
        restaurantName={nameOf(m)}
        hubName={hubLabelById(hub.id)}
        simulated={simulated}
        reasons={withReasons ? m.reasons : undefined}
        blockers={withReasons ? undefined : m.blockers}
      />
    </li>
  );

  return (
    <div className="space-y-10">
      {header}
      {state.stale ? (
        <p role="status" className="rounded-xl bg-elevated px-4 py-3 text-[15px] text-secondary">
          Showing the last pools we loaded. Reconnecting…
        </p>
      ) : null}

      {mine.length > 0 || lockedMembership ? (
        <section aria-labelledby="your-pool-title">
          <h2 id="your-pool-title" className="text-xl font-semibold tracking-tight">
            Your pool
          </h2>
          <ul className="mt-4 grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
            {mine.map((m) => card(m, true))}
            {lockedMembership && !mine.some((m) => m.pool.id === lockedMembership.id) ? (
              <li>
                <PoolCard
                  pool={lockedMembership}
                  restaurantName={
                    (catalog.status === "ready" && catalog.restaurantsById.get(lockedMembership.restaurantId)?.name) ||
                    "Restaurant"
                  }
                  hubName={hubLabelById(hub.id)}
                  simulated={simulated}
                />
              </li>
            ) : null}
          </ul>
          <p className="mt-3 text-sm text-secondary">You can be in one pool at a time at each hub.</p>
        </section>
      ) : null}

      {others.length === 0 && mine.length === 0 && !lockedMembership ? (
        <StatePanel
          title="No active pools at this hub."
          artifact="lunch-tray"
          body={`Start one and others ordering to ${hubLabelById(hub.id)} can join before it closes.`}
          action={{ label: "Start a pool", href: "/pools/create" }}
          secondary={{ label: "See Campus Pulse", href: "/pulse" }}
        />
      ) : others.length > 0 ? (
        <>
          <div role="group" aria-label="Filter pools" className="-mx-4 flex gap-2 overflow-x-auto px-4 sm:mx-0 sm:px-0">
            <FilterToggle pressed={filters.room} onClick={() => setFilters((f) => ({ ...f, room: !f.room }))}>
              Has room
            </FilterToggle>
            {cartRestaurant ? (
              <FilterToggle pressed={filters.cart} onClick={() => setFilters((f) => ({ ...f, cart: !f.cart }))}>
                Fits my cart
              </FilterToggle>
            ) : null}
            {preferences.budgetPaise !== null ? (
              <FilterToggle pressed={filters.budget} onClick={() => setFilters((f) => ({ ...f, budget: !f.budget }))}>
                Within {formatRupees(preferences.budgetPaise)}
              </FilterToggle>
            ) : null}
          </div>

          <section aria-labelledby="matches-title">
            <h2 id="matches-title" className="text-xl font-semibold tracking-tight">
              Pool Match
            </h2>
            <p className="mt-1 text-[15px] text-secondary">
              Ranked by your cart, diet and budget, the complete estimate with pool delivery, and time left.
            </p>
            {matches.length > 0 ? (
              <ul className="mt-4 grid gap-4 sm:grid-cols-2 xl:grid-cols-3">{matches.map((m) => card(m, true))}</ul>
            ) : (
              <p className="mt-4 text-[15px]">
                {anyFilter ? "No pools match these filters." : "No open pools fit your cart and preferences right now."}
              </p>
            )}
          </section>

          {rest.length > 0 ? (
            <section aria-labelledby="other-pools-title">
              <h2 id="other-pools-title" className="text-xl font-semibold tracking-tight">
                Other pools at {hubLabelById(hub.id)}
              </h2>
              <ul className="mt-4 grid gap-4 sm:grid-cols-2 xl:grid-cols-3">{rest.map((m) => card(m, false))}</ul>
            </section>
          ) : null}
        </>
      ) : null}

      <p className="text-[15px]">
        <Link href="/pulse" className="font-medium underline underline-offset-4 hover:text-secondary">
          Campus Pulse
        </Link>
        <span className="text-secondary"> shows recent pooling across campus. </span>
        <Link
          href={`/food-guide?q=${encodeURIComponent("Find me a pool with zero delivery")}`}
          className="font-medium underline underline-offset-4 hover:text-secondary"
        >
          Ask Food Guide for a pool
        </Link>
      </p>
    </div>
  );
}

function FilterToggle({ pressed, onClick, children }: { pressed: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      aria-pressed={pressed}
      onClick={onClick}
      className={`inline-flex h-10 shrink-0 items-center rounded-full border px-4 text-[15px] font-medium transition-colors ${
        pressed ? "border-foreground bg-foreground text-background" : "border-border hover:border-foreground"
      }`}
    >
      {children}
    </button>
  );
}
