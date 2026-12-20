"use client";

import Link from "next/link";
import { ArrowRight, UsersRound } from "lucide-react";
import { DemoBadge } from "@/components/demo-badge";
import { useMarketplace } from "@/components/marketplace/marketplace-provider";
import { quoteEntries, orderableEntries } from "@/lib/client/cart";
import type { Pool } from "@/lib/client/pool-types";
import { formatRupees } from "@/lib/demo/format";
import { Countdown } from "./countdown";
import { PoolCard } from "./pool-card";
import { usePools } from "./pools-provider";
import { usePoolMatches } from "./use-pool-matches";

function openPoolsFor(pools: Pool[], restaurantId: string) {
  return pools.filter((p) => p.restaurantId === restaurantId && p.status === "OPEN");
}

/** Home: the best few matches, or a way to start one. Silent while loading or unavailable. */
export function HomePools({ hubName }: { hubName: string }) {
  const state = usePoolMatches();
  const { adapter } = usePools();
  const { catalog } = useMarketplace();
  if (state.status !== "ready" || catalog.status !== "ready") return null;
  const simulated = adapter?.kind === "demo";
  const top = state.matches.filter((m) => m.compatible || m.pool.joined).slice(0, 3);
  const openCount = state.matches.length;

  return (
    <section aria-labelledby="home-pools-title" className="mt-10">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <h2 id="home-pools-title" className="flex items-center gap-3 text-2xl font-semibold tracking-tight sm:text-[1.75rem]">
          Pools at {hubName}
          {simulated ? <DemoBadge label="Demo simulation" /> : null}
        </h2>
        <span className="flex gap-4 text-[15px]">
          <Link href="/pulse" className="font-medium underline underline-offset-4 hover:text-secondary">
            Campus Pulse
          </Link>
          <Link href="/pools" className="font-medium underline underline-offset-4 hover:text-secondary">
            All pools
          </Link>
        </span>
      </div>
      {openCount === 0 ? (
        <div className="mt-4 flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-border p-5">
          <p className="text-[15px]">
            <span className="font-semibold">No active pools at this hub.</span>{" "}
            <span className="text-secondary">Start one to share delivery with others ordering now.</span>
          </p>
          <Link
            href="/pools/create"
            className="inline-flex h-11 items-center rounded-xl bg-foreground px-4 text-[15px] font-semibold text-background hover:bg-foreground/85"
          >
            Start a pool
          </Link>
        </div>
      ) : top.length === 0 ? (
        <p className="mt-4 text-[15px] text-secondary">
          {openCount} {openCount === 1 ? "pool is" : "pools are"} open, but none fit your cart and preferences.{" "}
          <Link href="/pools" className="font-medium text-foreground underline underline-offset-4">
            See why
          </Link>
        </p>
      ) : (
        <ul className="mt-5 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {top.map((m) => (
            <li key={m.pool.id}>
              <PoolCard
                pool={m.pool}
                restaurantName={catalog.restaurantsById.get(m.pool.restaurantId)?.name ?? "Restaurant"}
                hubName={hubName}
                simulated={simulated}
                reasons={m.reasons.slice(0, 2)}
              />
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

/** Restaurant page: open pools for this restaurant at the hub, or a start link. */
export function RestaurantPools({ restaurantId, restaurantName }: { restaurantId: string; restaurantName: string }) {
  const { list, membership } = usePools();
  if (list.status !== "ready") return null;
  const open = openPoolsFor(list.pools, restaurantId);
  const mine = membership?.restaurantId === restaurantId ? membership : null;

  return (
    <section aria-labelledby="restaurant-pools-title" className="mt-6 max-w-3xl rounded-2xl border border-border p-4 sm:p-5">
      <h2 id="restaurant-pools-title" className="flex items-center gap-2 text-[17px] font-semibold tracking-tight">
        <UsersRound aria-hidden="true" className="size-5" />
        Pools for {restaurantName}
      </h2>
      {mine ? (
        <PoolLine pool={mine} label="You're in this pool" />
      ) : open.length > 0 ? (
        <ul className="mt-1 divide-y divide-border">
          {open.map((pool) => (
            <li key={pool.id}>
              <PoolLine pool={pool} />
            </li>
          ))}
        </ul>
      ) : membership ? (
        <p className="mt-2 text-[15px] text-secondary">
          You&apos;re in a pool for another restaurant at this hub.{" "}
          <Link href={`/pools/${membership.id}`} className="font-medium text-foreground underline underline-offset-4">
            Go to your pool
          </Link>
        </p>
      ) : (
        <p className="mt-2 text-[15px] text-secondary">
          No open pools right now.{" "}
          <Link
            href={`/pools/create?restaurant=${encodeURIComponent(restaurantId)}`}
            className="font-medium text-foreground underline underline-offset-4"
          >
            Start a pool
          </Link>
        </p>
      )}
    </section>
  );
}

function PoolLine({ pool, label }: { pool: Pool; label?: string }) {
  return (
    <Link
      href={`/pools/${pool.id}`}
      className="group mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 rounded-lg py-2 text-[15px]"
    >
      <span className="font-semibold tabular-nums">{pool.participants} joined</span>
      <span className="text-secondary tabular-nums">
        {pool.deliveryFeePaise !== null ? `${formatRupees(pool.deliveryFeePaise)} delivery each` : ""}
        {pool.projectedFeePaise !== null && pool.deliveryFeePaise !== null && pool.projectedFeePaise < pool.deliveryFeePaise
          ? ` · ${formatRupees(pool.projectedFeePaise)} if you join`
          : ""}
      </span>
      {label ? <span className="font-medium">{label}</span> : null}
      {pool.status === "OPEN" ? <Countdown closesAt={pool.closesAt} className="text-secondary" /> : null}
      <span className="ml-auto inline-flex items-center gap-1 font-medium group-hover:underline">
        View pool
        <ArrowRight aria-hidden="true" className="size-4" />
      </span>
    </Link>
  );
}

/** Cart: a pooled estimate shown apart from the solo quote. */
export function CartPoolOffer() {
  const { list, membership } = usePools();
  const { cart, catalog } = useMarketplace();
  if (list.status !== "ready" || cart.status !== "ready" || catalog.status !== "ready") return null;
  if (cart.lines.length === 0 || !cart.restaurantId) return null;

  const restaurantName = catalog.restaurantsById.get(cart.restaurantId)?.name ?? "this restaurant";
  const entries = orderableEntries(cart.lines, catalog.itemsById);
  const solo = quoteEntries(entries, 1);
  const inPool = membership?.restaurantId === cart.restaurantId ? membership : null;
  const candidate = inPool ?? openPoolsFor(list.pools, cart.restaurantId).find((p) => p.participants < p.capacity) ?? null;
  const count = candidate ? (candidate.joined ? candidate.participants : candidate.participants + 1) : null;
  const pooled = count !== null && entries.length > 0 ? quoteEntries(entries, count) : null;

  return (
    <section aria-labelledby="cart-pool-title" className="rounded-2xl border border-border p-5 sm:p-6">
      <h2 id="cart-pool-title" className="flex items-center gap-2 text-lg font-semibold tracking-tight">
        <UsersRound aria-hidden="true" className="size-5" />
        {inPool ? "Your pool" : "Pool this order"}
      </h2>
      {candidate && pooled && solo ? (
        <>
          <p className="mt-2 text-[15px]">
            {inPool
              ? `With ${candidate.participants} ${candidate.participants === 1 ? "student" : "students"} in your ${restaurantName} pool, this cart is est. `
              : `Join the open ${restaurantName} pool and this cart is est. `}
            <span className="font-semibold tabular-nums">{formatRupees(pooled.totalPaise)}</span>
            <span className="text-secondary"> instead of {formatRupees(solo.totalPaise)} solo.</span>
          </p>
          <Link
            href={`/pools/${candidate.id}`}
            className="mt-3 inline-flex h-11 items-center gap-1 rounded-xl border border-border-strong px-4 text-[15px] font-semibold hover:border-foreground"
          >
            {inPool ? "Go to your pool" : "View pool"}
            <ArrowRight aria-hidden="true" className="size-4" />
          </Link>
        </>
      ) : membership && !inPool ? (
        <p className="mt-2 text-[15px] text-secondary">
          You&apos;re in a pool for another restaurant.{" "}
          <Link href={`/pools/${membership.id}`} className="font-medium text-foreground underline underline-offset-4">
            Go to your pool
          </Link>
        </p>
      ) : (
        <>
          <p className="mt-2 text-[15px] text-secondary">
            No open pool for {restaurantName}. Start one and delivery drops when others join.
          </p>
          <Link
            href={`/pools/create?restaurant=${encodeURIComponent(cart.restaurantId)}`}
            className="mt-3 inline-flex h-11 items-center rounded-xl border border-border-strong px-4 text-[15px] font-semibold hover:border-foreground"
          >
            Start a pool
          </Link>
        </>
      )}
    </section>
  );
}
