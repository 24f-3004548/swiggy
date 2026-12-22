"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { ChevronLeft, Info, Lock, ShieldCheck, TriangleAlert, WifiOff, X } from "lucide-react";
import { DemoBadge } from "@/components/demo-badge";
import { PoolTango } from "@/components/mascots/placements";
import { useMarketplace } from "@/components/marketplace/marketplace-provider";
import { RequireHub } from "@/components/marketplace/require-hub";
import { StatePanel } from "@/components/ui/state-panel";
import { orderableEntries, quoteEntries } from "@/lib/client/cart";
import type { Pool } from "@/lib/client/pool-types";
import { DEMO_CAMPUS, type Hub } from "@/lib/demo/fixture";
import { formatRupees } from "@/lib/demo/format";
import { getDeliveryFeePerStudent } from "@/lib/pricing";
import { Countdown, useRemaining } from "./countdown";
import { FeeLadder, nextFeeLine } from "./fee-ladder";
import { ParticipantStack } from "./participant-stack";
import { STATUS_LABEL } from "./pool-card";
import { usePools } from "./pools-provider";
import { usePoolRoom } from "./use-pool-room";
import { useNow } from "./use-now";

const SOLO_FEE = getDeliveryFeePerStudent(1);

export function PoolRoomSkeleton() {
  return (
    <div aria-busy="true" aria-label="Loading pool" className="motion-safe:animate-pulse">
      <div className="h-5 w-24 rounded bg-surface" />
      <div className="mt-4 h-10 w-72 rounded-lg bg-surface" />
      <div className="mt-8 grid gap-6 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <div className="h-96 rounded-3xl bg-surface" />
        <div className="h-64 rounded-2xl bg-surface" />
      </div>
    </div>
  );
}

export function PoolRoomView({ id }: { id: string }) {
  return <RequireHub fallback={<PoolRoomSkeleton />}>{({ hub }) => <PoolRoom id={id} hub={hub} />}</RequireHub>;
}

function hubName(hubId: string) {
  return DEMO_CAMPUS.hubs.find((h) => h.id === hubId)?.name ?? "another hub";
}

function PoolRoom({ id, hub }: { id: string; hub: Hub }) {
  const room = usePoolRoom(id);
  const { adapter, membership } = usePools();
  const { catalog } = useMarketplace();
  const [announcement, setAnnouncement] = useState("");
  const [departureNote, setDepartureNote] = useState<string | null>(null);
  const lastSeen = useRef<Pool | null>(null);
  const ownChange = useRef(false);
  const remaining = useRemaining(room.pool?.closesAt ?? new Date(0).toISOString());
  const simulated = adapter?.kind === "demo";

  // Explain estimate changes caused by someone else leaving.
  useEffect(() => {
    const pool = room.pool;
    const previous = lastSeen.current;
    lastSeen.current = pool;
    if (!pool || !previous || previous.id !== pool.id || ownChange.current) {
      ownChange.current = false;
      return;
    }
    if (
      pool.participants < previous.participants &&
      pool.deliveryFeePaise !== null &&
      previous.deliveryFeePaise !== null &&
      pool.deliveryFeePaise > previous.deliveryFeePaise
    ) {
      const text = `A student left, so delivery is now ${formatRupees(pool.deliveryFeePaise)} each.`;
      setDepartureNote(text);
      setAnnouncement(text);
    }
  }, [room.pool]);

  // At the deadline, stop offering a join and ask for the settled state.
  const expiredLocally = room.pool?.status === "OPEN" && remaining === 0;
  const { refresh } = room;
  useEffect(() => {
    if (!expiredLocally) return;
    void refresh();
    const again = window.setTimeout(() => void refresh(), 2000);
    return () => window.clearTimeout(again);
  }, [expiredLocally, refresh]);

  if (!room.pool) {
    if (room.loadError) {
      return room.loadError.notFound ? (
        <StatePanel
          headingLevel={1}
          title="This pool isn't available"
          body="It may have been removed, or it belongs to a different account or hub."
          action={{ label: "See pools", href: "/pools" }}
        />
      ) : (
        <StatePanel
          tone="error"
          headingLevel={1}
          title="Couldn't load this pool"
          body={room.loadError.message}
          action={{ label: "Try again", onClick: room.retry }}
          secondary={{ label: "See pools", href: "/pools" }}
        />
      );
    }
    return <PoolRoomSkeleton />;
  }

  const pool = room.pool;
  const restaurant = catalog.status === "ready" ? catalog.restaurantsById.get(pool.restaurantId) : undefined;
  const restaurantName = restaurant?.name ?? "Restaurant";
  const otherHub = pool.hubId !== hub.id;
  const otherMembership = membership && membership.id !== pool.id ? membership : null;
  const open = pool.status === "OPEN" && !expiredLocally;
  const full = pool.participants >= pool.capacity;

  const run = async (action: "join" | "leave") => {
    ownChange.current = true;
    setDepartureNote(null);
    const updated = action === "join" ? await room.join() : await room.leave();
    if (!updated) {
      ownChange.current = false;
      return;
    }
    if (action === "join") {
      const fee = updated.deliveryFeePaise;
      const saving = fee !== null ? SOLO_FEE - fee : 0;
      setAnnouncement(
        `You joined. ${updated.participants} students, ${fee !== null ? `${formatRupees(fee)} delivery each` : "delivery estimate pending"}${
          saving > 0 ? `, ${formatRupees(saving)} less than ordering solo` : ""
        }.`,
      );
    } else {
      setAnnouncement(
        updated.status === "CANCELLED"
          ? "You left. You were the last student, so the pool was cancelled. Your cart is kept."
          : "You left the pool. Your cart is kept.",
      );
    }
  };

  return (
    <div>
      <Link
        href="/pools"
        className="-ml-2 inline-flex h-11 items-center gap-1 rounded-lg px-2 text-[15px] text-secondary hover:text-foreground"
      >
        <ChevronLeft aria-hidden="true" className="size-4" />
        Pools
      </Link>

      <p aria-live="polite" role="status" className="sr-only">
        {announcement}
      </p>

      <header className="mt-2 flex flex-wrap items-end justify-between gap-x-6 gap-y-3">
        <div>
          <p className="flex flex-wrap items-center gap-2 text-sm text-secondary">
            Pickup at {hubName(pool.hubId)}
            {simulated ? <DemoBadge label="Demo simulation" /> : null}
          </p>
          <h1 className="mt-1.5 text-3xl font-semibold tracking-tight sm:text-4xl">
            {restaurant ? (
              <Link href={`/restaurant/${restaurant.id}`} className="hover:text-secondary">
                {restaurantName}
              </Link>
            ) : (
              restaurantName
            )}{" "}
            <span className="font-normal text-secondary">pool</span>
          </h1>
        </div>
        <div className="sm:text-right">
          <p className="text-sm text-secondary">{open ? "Open" : STATUS_LABEL[pool.status]}</p>
          {open ? (
            <Countdown closesAt={pool.closesAt} className="text-2xl font-semibold tracking-tight" />
          ) : (
            <p className="text-2xl font-semibold tracking-tight">
              {expiredLocally ? "Closing…" : pool.status === "LOCKED" ? "Locked" : "Closed"}
            </p>
          )}
        </div>
      </header>

      <ConnectionBanner reconnecting={room.reconnecting} updatedAt={room.updatedAt} onRetry={room.retry} />

      <div className="mt-6 grid gap-6 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)] lg:items-start">
        <section
          aria-labelledby="pool-summary-title"
          className={`rounded-3xl border p-5 sm:p-7 ${pool.joined ? "border-foreground" : "border-border"}`}
        >
          <h2 id="pool-summary-title" className="sr-only">
            Pool summary
          </h2>

          <div className="flex flex-wrap items-center justify-between gap-4">
            <ParticipantStack poolId={pool.id} participants={pool.participants} capacity={pool.capacity} joined={pool.joined} size="lg" />
            <p className="sm:text-right">
              <span
                key={`count-${pool.participants}`}
                className="settle-highlight block rounded-md px-1 text-3xl font-semibold tabular-nums [animation-delay:60ms]"
              >
                {pool.participants} joined
              </span>
              <span className="block text-sm text-secondary">Up to {pool.capacity} students</span>
            </p>
          </div>

          <div className="mt-7 flex flex-col items-start border-t border-border pt-6">
            {pool.deliveryFeePaise !== null ? (
              <>
            <p className="text-sm text-secondary">Delivery each now</p>
            <p
              key={`fee-${pool.deliveryFeePaise}`}
              className="settle-highlight -mx-1 mt-1 rounded-md px-1 text-4xl font-semibold tracking-tight tabular-nums [animation-delay:240ms]"
            >
              {formatRupees(pool.deliveryFeePaise)}
            </p>
            <Savings pool={pool} />
            <div className="mt-6 flex w-full items-end gap-3">
              <div className="min-w-0 flex-1">
                <FeeLadder participants={pool.participants} />
              </div>
              <PoolTango poolId={pool.id} feePaise={pool.deliveryFeePaise} className="hidden sm:block" />
            </div>
              </>
            ) : (
              <p className="text-[15px] text-secondary">No delivery estimate. This pool has ended.</p>
            )}
            {open && !pool.joined ? (
              <p className="mt-4 text-[15px] text-secondary">
                {nextFeeLine(pool.participants, pool.deliveryFeePaise, pool.projectedFeePaise) ??
                  (full ? "This pool is full." : "Delivery is already at the lowest estimate.")}
              </p>
            ) : null}
            {departureNote ? (
              <p className="mt-4 flex gap-2 rounded-xl bg-elevated px-4 py-3 text-[15px]">
                <Info aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-secondary" />
                {departureNote}
              </p>
            ) : null}
          </div>

          <div className="mt-7">
            <RoomAction
              pool={pool}
              open={open}
              full={full}
              otherHub={otherHub}
              otherMembership={otherMembership}
              restaurantName={restaurantName}
              pending={room.pending}
              onJoin={() => void run("join")}
              onLeave={() => void run("leave")}
            />
            {room.notice ? (
              <div
                role={room.notice.tone === "error" ? "alert" : "status"}
                className="mt-3 flex items-start gap-3 rounded-xl border border-border-strong bg-elevated py-3 pr-2 pl-4 text-[15px]"
              >
                {room.notice.tone === "error" ? (
                  <TriangleAlert aria-hidden="true" className="mt-0.5 size-5 shrink-0 text-error" />
                ) : (
                  <Info aria-hidden="true" className="mt-0.5 size-5 shrink-0 text-secondary" />
                )}
                <p className="flex-1 py-0.5">{room.notice.text}</p>
                <button
                  type="button"
                  onClick={room.dismissNotice}
                  className="-my-1 flex size-9 shrink-0 items-center justify-center rounded-lg text-secondary hover:bg-surface hover:text-foreground"
                >
                  <X aria-hidden="true" className="size-4" />
                  <span className="sr-only">Dismiss</span>
                </button>
              </div>
            ) : null}
          </div>
        </section>

        <div className="space-y-6">
          <YourCart pool={pool} restaurantName={restaurantName} />
          <p className="flex gap-2 text-sm leading-relaxed text-secondary">
            <ShieldCheck aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
            Only the number of students is shared. Nobody sees your name or your cart, and you don&apos;t see
            theirs.
          </p>
        </div>
      </div>
    </div>
  );
}

function Savings({ pool }: { pool: Pool }) {
  if (pool.deliveryFeePaise === null) return null;
  const saving = SOLO_FEE - pool.deliveryFeePaise;
  if (!pool.joined || saving <= 0) {
    return <p className="mt-1 text-[15px] text-secondary">Solo delivery is {formatRupees(SOLO_FEE)}.</p>;
  }
  return (
    <p
      key={`save-${saving}`}
      className="settle-highlight -mx-1 mt-1 rounded-md px-1 text-[15px] font-medium text-success [animation-delay:320ms]"
    >
      You save {formatRupees(saving)} on delivery versus ordering solo
    </p>
  );
}

type ActionProps = {
  pool: Pool;
  open: boolean;
  full: boolean;
  otherHub: boolean;
  otherMembership: Pool | null;
  restaurantName: string;
  pending: "join" | "leave" | null;
  onJoin: () => void;
  onLeave: () => void;
};

function RoomAction({ pool, open, full, otherHub, otherMembership, restaurantName, pending, onJoin, onLeave }: ActionProps) {
  const { cart } = useMarketplace();
  const cartRestaurant = cart.status === "ready" && cart.lines.length > 0 ? cart.restaurantId : null;

  let reason: React.ReactNode = null;
  if (!open) {
    reason =
      pool.status === "LOCKED" ? (
        <>
          <Lock aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
          Joining closed with {pool.participants} students. Membership is locked.
          {pool.joined ? " Review your share and confirm it in checkout." : ""}
        </>
      ) : pool.status === "CANCELLED" ? (
        "Everyone left, so this pool was cancelled. Your cart is kept."
      ) : pool.status === "EXPIRED" ? (
        "This pool closed before a second student joined. Your cart is kept."
      ) : (
        "Joining has closed. Checking the final state…"
      );
  } else if (!pool.joined) {
    if (otherHub) reason = `This pool picks up at ${hubName(pool.hubId)}. Switch to that hub to join.`;
    else if (otherMembership) reason = "You're already in another pool at this hub. Leave it to join this one.";
    else if (full) reason = "This pool is full.";
    else if (cartRestaurant && cartRestaurant !== pool.restaurantId)
      reason = `Your cart has items from another restaurant. Empty it to join a ${restaurantName} pool.`;
  }

  const canJoin = open && !pool.joined && reason === null;
  const canLeave = open && pool.joined;
  const label = pool.joined
    ? pending === "leave"
      ? "Leaving…"
      : "Leave pool"
    : pending === "join"
      ? "Joining…"
      : "Join pool";
  const disabled = pending !== null || !(canJoin || canLeave);
  const reasonId = `pool-${pool.id}-reason`;

  return (
    <div>
      {open ? (
        // One button whose label changes, so keyboard focus stays put after join or leave.
        <button
          type="button"
          onClick={pool.joined ? onLeave : onJoin}
          disabled={disabled}
          aria-describedby={reason ? reasonId : undefined}
          className={`inline-flex h-12 w-full items-center justify-center rounded-xl px-6 text-base font-semibold transition-colors disabled:cursor-not-allowed sm:w-auto ${
            pool.joined
              ? "border border-border-strong bg-background hover:border-foreground disabled:opacity-60"
              : "bg-foreground text-background hover:bg-foreground/85 active:bg-foreground/75 disabled:bg-surface disabled:text-secondary"
          }`}
        >
          {open || !pool.joined ? label : "Membership locked"}
        </button>
      ) : null}
      {reason ? (
        <p id={reasonId} className="mt-3 flex gap-2 text-[15px] text-secondary">
          {reason}
        </p>
      ) : null}
      {pool.status === "LOCKED" && pool.joined ? (
        <Link
          href={`/checkout?pool=${encodeURIComponent(pool.id)}`}
          className="mt-4 inline-flex h-12 w-full items-center justify-center rounded-xl bg-foreground px-6 text-base font-semibold text-background transition-colors hover:bg-foreground/85 sm:w-auto"
        >
          Review and confirm your share
        </Link>
      ) : null}
      {!open && pool.status !== "LOCKED" ? (
        <Link
          href="/pools/create"
          className="mt-4 inline-flex h-11 items-center rounded-xl border border-border-strong px-4 text-[15px] font-semibold hover:border-foreground"
        >
          Start a new pool
        </Link>
      ) : null}
      {pool.joined && open ? (
        <p className="mt-3 text-sm text-secondary">Leaving keeps your cart. You can join another pool afterwards.</p>
      ) : null}
    </div>
  );
}

function YourCart({ pool, restaurantName }: { pool: Pool; restaurantName: string }) {
  const { cart, catalog } = useMarketplace();
  const restaurantLink = `/restaurant/${pool.restaurantId}`;

  let body: React.ReactNode;
  if (cart.status !== "ready" || catalog.status !== "ready") {
    body = <div aria-hidden="true" className="h-20 rounded-xl bg-surface motion-safe:animate-pulse" />;
  } else if (cart.lines.length === 0) {
    body = (
      <>
        <p className="text-[15px] text-secondary">Your cart is empty. You can join first and add dishes after.</p>
        <Link href={restaurantLink} className="mt-3 inline-flex h-11 items-center text-[15px] font-medium underline underline-offset-4">
          Add dishes from {restaurantName}
        </Link>
      </>
    );
  } else if (cart.restaurantId !== pool.restaurantId) {
    const other = catalog.restaurantsById.get(cart.restaurantId ?? "")?.name ?? "another restaurant";
    body = (
      <>
        <p className="text-[15px]">Your cart has items from {other}, so it can&apos;t go in this pool.</p>
        <Link href="/cart" className="mt-3 inline-flex h-11 items-center text-[15px] font-medium underline underline-offset-4">
          Review cart
        </Link>
      </>
    );
  } else {
    const entries = orderableEntries(cart.lines, catalog.itemsById);
    const pooledCount = pool.joined ? pool.participants : pool.participants + 1;
    const priced = pool.status === "OPEN" || pool.status === "LOCKED";
    const pooled = priced && entries.length > 0 ? quoteEntries(entries, Math.max(pooledCount, 1)) : null;
    const solo = entries.length > 0 ? quoteEntries(entries, 1) : null;
    body = (
      <>
        <ul className="space-y-1.5 text-[15px]">
          {cart.lines.map((line) => {
            const item = catalog.itemsById.get(line.itemId);
            return (
              <li key={line.itemId} className="flex justify-between gap-3">
                <span className={item?.available ? "" : "text-secondary"}>
                  {line.quantity} × {item?.name ?? "Unavailable item"}
                </span>
                <span className="tabular-nums text-secondary">
                  {item?.available ? formatRupees(item.pricePaise * line.quantity) : "Unavailable"}
                </span>
              </li>
            );
          })}
        </ul>
        {pooled && solo ? (
          <dl className="mt-4 space-y-1.5 border-t border-border pt-3 text-[15px]">
            <div className="flex justify-between gap-3">
              <dt className="font-semibold">{pool.joined ? "Est. with this pool" : "Est. if you join"}</dt>
              <dd className="font-semibold tabular-nums">{formatRupees(pooled.totalPaise)}</dd>
            </div>
            <div className="flex justify-between gap-3 text-secondary">
              <dt>Est. ordering solo</dt>
              <dd className="tabular-nums">{formatRupees(solo.totalPaise)}</dd>
            </div>
          </dl>
        ) : null}
        <Link href="/cart" className="mt-3 inline-flex h-11 items-center text-[15px] font-medium underline underline-offset-4">
          Edit cart
        </Link>
      </>
    );
  }

  return (
    <section aria-labelledby="your-cart-title" className="rounded-2xl bg-elevated p-5 sm:p-6">
      <h2 id="your-cart-title" className="text-lg font-semibold tracking-tight">
        Your cart
      </h2>
      <p className="mb-3 text-sm text-secondary">Private to you</p>
      {body}
    </section>
  );
}

function ConnectionBanner({
  reconnecting,
  updatedAt,
  onRetry,
}: {
  reconnecting: boolean;
  updatedAt: number | null;
  onRetry: () => void;
}) {
  const now = useNow(5_000);
  if (!reconnecting) return null;
  const seconds = updatedAt && now ? Math.max(0, Math.round((now - updatedAt) / 1000)) : null;
  return (
    <div role="status" className="mt-5 flex flex-wrap items-center gap-x-4 gap-y-2 rounded-xl border border-border-strong bg-elevated px-4 py-3 text-[15px]">
      <WifiOff aria-hidden="true" className="size-5 shrink-0 text-secondary" />
      <p className="flex-1">
        Reconnecting. Showing the last values we received
        {seconds !== null ? `, ${seconds < 60 ? `${seconds} s` : `${Math.round(seconds / 60)} min`} ago` : ""}.
      </p>
      <button type="button" onClick={onRetry} className="h-10 font-medium underline underline-offset-4">
        Try now
      </button>
    </div>
  );
}
