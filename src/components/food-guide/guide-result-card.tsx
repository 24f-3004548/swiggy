"use client";

import Link from "next/link";
import { useId, useRef, useState } from "react";
import { Check, Flame, UsersRound } from "lucide-react";
import { useMarketplace } from "@/components/marketplace/marketplace-provider";
import { Countdown } from "@/components/pools/countdown";
import { errorMessage, usePools } from "@/components/pools/pools-provider";
import { DietaryMark } from "@/components/ui/dietary-mark";
import { FoodVisual } from "@/components/ui/food-visual";
import { QuantityStepper } from "@/components/ui/quantity-stepper";
import { ApiError } from "@/lib/client/api";
import type { GuideAction, GuideResult } from "@/lib/client/guide-types";
import type { Pool } from "@/lib/client/pool-types";
import { newRequestId } from "@/lib/client/pools";
import type { CatalogItem } from "@/lib/client/types";
import { formatRupees } from "@/lib/demo/format";

type Props = {
  result: GuideResult;
  /** The orderable catalog record, when this dish is at the student's hub. */
  item: CatalogItem | undefined;
  /** The full pool (with its version) for joining, when it is in the hub's list. */
  pool: Pool | undefined;
  onAction: (action: GuideAction, itemId: string) => void;
};

/** One recommended dish: server-computed prices, estimates, the reason, and real actions. */
export function GuideResultCard({ result, item, pool, onAction }: Props) {
  const { price, pool: option, restaurant } = result;
  const { cart, setQuantity } = useMarketplace();
  const quantity = cart.status === "ready" ? (cart.lines.find((l) => l.itemId === result.itemId)?.quantity ?? 0) : 0;
  const busy = cart.status !== "ready" || cart.saving;
  const headingId = `guide-${result.itemId}`;
  const act = (action: GuideAction) => onAction(action, result.itemId);

  return (
    <article aria-labelledby={headingId} className="flex flex-col rounded-2xl border border-border p-4 sm:p-5">
      <div className="flex gap-4">
        <FoodVisual id={result.itemId} hints={[result.category, ...restaurant.cuisines, result.name]} size="sm" className="size-20 shrink-0 rounded-xl" />
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm text-secondary">{restaurant.name}</p>
          <h3 id={headingId} className="text-[17px] leading-snug font-semibold tracking-tight">
            {result.name}
          </h3>
          <p className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
            <span className="font-semibold tabular-nums">{formatRupees(price.subtotalPaise)}</span>
            <DietaryMark tag={result.dietary} />
            {result.spicy ? (
              <span className="inline-flex items-center gap-1">
                <Flame aria-hidden="true" className="size-3.5 text-warning" />
                Spicy
              </span>
            ) : null}
          </p>
          <p className="mt-0.5 text-[13px] text-secondary tabular-nums">
            Packaging {formatRupees(price.packagingPaise)} · Tax {formatRupees(price.taxPaise)}
          </p>
        </div>
      </div>

      <dl className="mt-4 grid grid-cols-2 gap-2 text-sm">
        <div className="rounded-xl bg-elevated px-3 py-2">
          <dt className="text-secondary">Solo, est.</dt>
          <dd className="text-[17px] font-semibold tabular-nums">{formatRupees(price.soloTotalPaise)}</dd>
          <dd className="text-xs text-secondary tabular-nums">incl. {formatRupees(price.soloDeliveryPaise)} delivery</dd>
        </div>
        {option ? (
          <div className="rounded-xl border border-foreground px-3 py-2">
            <dt className="text-secondary">{option.joined ? "With your pool" : "If you join the pool"}, est.</dt>
            <dd className="text-[17px] font-semibold tabular-nums">{formatRupees(option.pooledTotalPaise)}</dd>
            <dd className="text-xs tabular-nums">
              {option.estimatedSavingsPaise > 0 ? (
                <span className="font-medium text-success">Save {formatRupees(option.estimatedSavingsPaise)}</span>
              ) : (
                <span className="text-secondary">incl. {formatRupees(option.pooledDeliveryPaise)} delivery</span>
              )}
            </dd>
          </div>
        ) : result.group ? (
          // Hypothetical: what a new pool of this size would cost. Not a real pool.
          <div className="rounded-xl border border-dashed border-foreground px-3 py-2">
            <dt className="text-secondary">
              {result.group.size === 2 ? "If you and your roommate pool" : `If ${result.group.size} of you pool`}, est.
            </dt>
            <dd className="text-[17px] font-semibold tabular-nums">{formatRupees(result.group.totalPaise)}</dd>
            <dd className="text-xs tabular-nums">
              {result.group.estimatedSavingsPaise > 0 ? (
                <span className="font-medium text-success">Save {formatRupees(result.group.estimatedSavingsPaise)}</span>
              ) : (
                <span className="text-secondary">incl. {formatRupees(result.group.deliveryPaise)} delivery</span>
              )}
            </dd>
          </div>
        ) : (
          <div className="rounded-xl border border-dashed border-border-strong px-3 py-2 text-secondary">
            <dt>Pool</dt>
            <dd className="text-[13px] leading-snug">No open pool for {restaurant.name} right now.</dd>
          </div>
        )}
      </dl>
      {result.fitsBudgetOnlyWithPool ? (
        <p className="mt-2 text-sm font-medium">Fits your budget only with the pool.</p>
      ) : null}

      {option ? (
        <p className="mt-3 flex flex-wrap items-center gap-x-2 gap-y-1 text-sm">
          <UsersRound aria-hidden="true" className="size-4 shrink-0" />
          <span className="font-medium">{option.joined ? "You're in this pool" : `${option.participants} joined`}</span>
          <span className="text-secondary">· up to {option.capacity} ·</span>
          <Countdown closesAt={option.closesAt} className="text-secondary" />
        </p>
      ) : null}

      {result.reasons.length > 0 ? (
        <ul aria-label="Why Food Guide suggested this" className="mt-3 space-y-1 text-sm text-secondary">
          {result.reasons.slice(0, 3).map((reason) => (
            <li key={reason} className="flex gap-2">
              <Check aria-hidden="true" className="mt-0.5 size-3.5 shrink-0 text-success" strokeWidth={2.5} />
              {reason}
            </li>
          ))}
        </ul>
      ) : null}

      <div className="mt-auto flex flex-wrap items-center gap-2 pt-4">
        {item ? (
          <QuantityStepper
            itemName={item.name}
            quantity={quantity}
            disabled={busy}
            size="sm"
            onChange={(next) => {
              if (next > quantity) act("add_to_cart");
              setQuantity(item, next);
            }}
          />
        ) : null}
        {option && !option.joined && pool ? <JoinPool restaurantName={restaurant.name} pool={pool} onJoined={() => act("join_pool")} /> : null}
        {!option && result.group ? (
          <Link
            href={`/pools/create?restaurant=${encodeURIComponent(restaurant.id)}`}
            className="inline-flex h-10 items-center rounded-xl border border-border-strong px-3 text-sm font-semibold hover:border-foreground"
          >
            Start a pool
          </Link>
        ) : null}
        {option ? (
          <Link
            href={`/pools/${option.poolId}`}
            onClick={() => act("review_pool")}
            className="inline-flex h-10 items-center rounded-xl border border-border-strong px-3 text-sm font-semibold hover:border-foreground"
          >
            Review pool
          </Link>
        ) : null}
      </div>
      <p className="mt-3 flex flex-wrap gap-x-4 text-sm">
        <Link
          href={`/restaurant/${restaurant.id}#item-${result.itemId}`}
          onClick={() => act("view_meal")}
          className="inline-flex h-9 items-center font-medium underline underline-offset-4 hover:text-secondary"
        >
          View meal
        </Link>
        <Link
          href={`/restaurant/${restaurant.id}`}
          onClick={() => act("view_restaurant")}
          className="inline-flex h-9 items-center font-medium underline underline-offset-4 hover:text-secondary"
        >
          View restaurant
        </Link>
      </p>
    </article>
  );
}

/** Joining always goes through an explicit confirmation. */
function JoinPool({ restaurantName, pool, onJoined }: { restaurantName: string; pool: Pool; onJoined: () => void }) {
  const { adapter, upsert, noteServerTime, refresh } = usePools();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const pendingRef = useRef(false);
  const retryRef = useRef<{ version: number; id: string } | null>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const fee = pool.projectedFeePaise;
  const titleId = useId();

  const confirm = async () => {
    if (!adapter || pendingRef.current) return;
    pendingRef.current = true;
    setPending(true);
    setError(null);
    const previous = retryRef.current;
    const requestId = previous && previous.version === pool.version ? previous.id : newRequestId();
    retryRef.current = { version: pool.version, id: requestId };
    try {
      const result = await adapter.join(pool.id, { version: pool.version, requestId });
      retryRef.current = null;
      noteServerTime(result.serverTime);
      upsert(result.pool);
      onJoined();
      dialogRef.current?.close();
    } catch (e) {
      if (!(e instanceof ApiError && e.status === 0)) retryRef.current = null;
      if (e instanceof ApiError && e.status === 409) refresh();
      setError(errorMessage(e, "Couldn't join this pool. Try again."));
    } finally {
      pendingRef.current = false;
      setPending(false);
    }
  };

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        onClick={() => {
          setError(null);
          dialogRef.current?.showModal();
        }}
        className="inline-flex h-10 items-center rounded-xl bg-foreground px-3 text-sm font-semibold text-background hover:bg-foreground/85"
      >
        Join pool
      </button>
      <dialog
        ref={dialogRef}
        aria-labelledby={titleId}
        onClose={() => triggerRef.current?.focus()}
        className="m-auto w-[calc(100%-2rem)] max-w-md rounded-2xl bg-background p-6 text-foreground"
      >
        <h2 id={titleId} className="text-xl font-semibold tracking-tight">
          Join the {restaurantName} pool?
        </h2>
        <p className="mt-2 text-[15px] leading-relaxed text-secondary">
          {pool.participants} {pool.participants === 1 ? "student is" : "students are"} in it.
          {fee !== null ? ` Delivery would be est. ${formatRupees(fee)} each once you join.` : ""} Your cart stays
          private, and you can leave until the pool closes.
        </p>
        {error ? (
          <p role="alert" className="mt-3 text-sm text-error">
            {error}
          </p>
        ) : null}
        <div className="mt-6 flex flex-wrap justify-end gap-3">
          <button
            type="button"
            autoFocus
            onClick={() => dialogRef.current?.close()}
            className="inline-flex h-11 items-center rounded-xl border border-border-strong px-4 text-[15px] font-semibold hover:border-foreground"
          >
            Not now
          </button>
          <button
            type="button"
            disabled={pending}
            onClick={() => void confirm()}
            className="inline-flex h-11 items-center rounded-xl bg-foreground px-4 text-[15px] font-semibold text-background disabled:opacity-70"
          >
            {pending ? "Joining…" : "Join pool"}
          </button>
        </div>
      </dialog>
    </>
  );
}
