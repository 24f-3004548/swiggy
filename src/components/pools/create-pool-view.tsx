"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useRef, useState, type FormEvent } from "react";
import { ChevronLeft, MapPin } from "lucide-react";
import { DemoBadge } from "@/components/demo-badge";
import { useMarketplace } from "@/components/marketplace/marketplace-provider";
import { RequireHub } from "@/components/marketplace/require-hub";
import { StatePanel } from "@/components/ui/state-panel";
import { ApiError } from "@/lib/client/api";
import { orderableEntries, quoteEntries, soloEstimate } from "@/lib/client/cart";
import { POOL_CAPACITY_MAX, POOL_CAPACITY_MIN, POOL_DURATIONS_MINUTES } from "@/lib/client/pool-types";
import { newRequestId } from "@/lib/client/pools";
import type { Hub } from "@/lib/demo/fixture";
import { formatRupees } from "@/lib/demo/format";
import { getDeliveryFeePerStudent } from "@/lib/pricing";
import { PoolsSkeleton } from "./pools-view";
import { usePools } from "./pools-provider";
import { hubLabelById } from "@/lib/client/campus";

const CAPACITIES = Array.from(
  { length: POOL_CAPACITY_MAX - POOL_CAPACITY_MIN + 1 },
  (_, i) => POOL_CAPACITY_MIN + i,
);
const DEFAULT_CAPACITY = 4;
const DEFAULT_DURATION = 10;

export function CreatePoolView() {
  return (
    <RequireHub fallback={<PoolsSkeleton />}>{({ hub }) => <CreateForHub hub={hub} />}</RequireHub>
  );
}

function CreateForHub({ hub }: { hub: Hub }) {
  const router = useRouter();
  const params = useSearchParams();
  const { adapter, membership, upsert, noteServerTime, list, refresh } = usePools();
  const { catalog, retryCatalog, cart } = useMarketplace();
  const restaurantErrorRef = useRef<HTMLFieldSetElement>(null);

  const cartRestaurant = cart.status === "ready" && cart.lines.length > 0 ? cart.restaurantId : null;
  const [chosenRestaurant, setRestaurantId] = useState<string>(params.get("restaurant") ?? "");
  // Until the student picks, default to the restaurant already in their cart.
  const restaurantId = chosenRestaurant || cartRestaurant || "";
  const [capacity, setCapacity] = useState(DEFAULT_CAPACITY);
  const [duration, setDuration] = useState<number>(DEFAULT_DURATION);
  const [restaurantError, setRestaurantError] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const pendingRef = useRef(false);
  // One request ID per attempt; reused if the same submission is retried after a lost response.
  const requestRef = useRef<{ key: string; id: string } | null>(null);
  const simulated = adapter?.kind === "demo";

  const back = (
    <Link
      href="/pools"
      className="-ml-2 inline-flex h-11 items-center gap-1 rounded-lg px-2 text-[15px] text-secondary hover:text-foreground"
    >
      <ChevronLeft aria-hidden="true" className="size-4" />
      Pools
    </Link>
  );

  if (catalog.status === "loading" || list.status === "loading") return <PoolsSkeleton />;
  if (catalog.status === "error") {
    return (
      <StatePanel
        tone="error"
        headingLevel={1}
        title={catalog.message}
        action={{ label: "Try again", onClick: retryCatalog }}
      />
    );
  }
  if (list.status === "unavailable" || list.status === "error") {
    return (
      <StatePanel
        tone="error"
        headingLevel={1}
        title={list.status === "unavailable" ? list.message : "Couldn't load pools"}
        body="Ordering on your own still works."
        action={{ label: "Try again", onClick: refresh }}
        secondary={{ label: "Explore food", href: "/explore" }}
      />
    );
  }
  if (membership) {
    return (
      <div>
        {back}
        <StatePanel
          headingLevel={1}
          title={`You're already in a pool at ${hubLabelById(hub.id)}`}
          body="You can be in one pool at a time at each hub. Leave it first to start another."
          action={{ label: "Go to your pool", href: `/pools/${membership.id}` }}
        />
      </div>
    );
  }

  const restaurants = catalog.catalog.restaurants.filter((r) =>
    catalog.catalog.items.some((item) => item.restaurantId === r.id && item.available),
  );
  if (restaurants.length === 0) {
    return (
      <div>
        {back}
        <StatePanel
          headingLevel={1}
          title={`No restaurants deliver to ${hubLabelById(hub.id)} right now`}
          body="Pools need a restaurant that serves this pickup hub."
          action={{ label: "Change pickup hub", href: "/onboarding" }}
        />
      </div>
    );
  }

  const selected = restaurants.find((r) => r.id === restaurantId);
  const cartFits = cartRestaurant !== null && cartRestaurant === restaurantId;
  const entries =
    cartFits && cart.status === "ready" ? orderableEntries(cart.lines, catalog.itemsById) : [];

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (pendingRef.current || !adapter) return;
    if (!selected) {
      setRestaurantError(true);
      restaurantErrorRef.current?.querySelector<HTMLInputElement>("input:not(:disabled)")?.focus();
      return;
    }
    const key = `${hub.id}:${selected.id}:${capacity}:${duration}`;
    if (!requestRef.current || requestRef.current.key !== key) requestRef.current = { key, id: newRequestId() };
    pendingRef.current = true;
    setPending(true);
    setSubmitError(null);
    try {
      const result = await adapter.create({
        restaurantId: selected.id,
        hubId: hub.id,
        capacity,
        durationMinutes: duration,
        requestId: requestRef.current.id,
      });
      noteServerTime(result.serverTime);
      upsert(result.pool);
      router.replace(`/pools/${result.pool.id}`);
    } catch (error) {
      if (!(error instanceof ApiError && error.status === 0)) requestRef.current = null;
      if (error instanceof ApiError && error.status === 409) refresh();
      setSubmitError(
        error instanceof ApiError
          ? error.status === 0
            ? "Couldn't reach Quad, so we can't confirm the pool was created. Try again; it won't be created twice."
            : error.message
          : "Couldn't create the pool. Try again.",
      );
      pendingRef.current = false;
      setPending(false);
    }
  };

  return (
    <div>
      {back}
      <header className="mt-2">
        <h1 className="flex flex-wrap items-center gap-3 text-3xl font-semibold tracking-tight sm:text-4xl">
          Start a pool
          {simulated ? <DemoBadge label="Demo simulation" /> : null}
        </h1>
        <p className="mt-2 max-w-xl text-[15px] text-secondary">
          You join it straight away. Others at {hubLabelById(hub.id)} can join until it closes, and each student keeps a
          private cart.
        </p>
      </header>

      <form onSubmit={(event) => void submit(event)} noValidate className="mt-8 grid gap-10 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)] lg:items-start">
        <div className="space-y-10">
          <fieldset
            ref={restaurantErrorRef}
            aria-describedby={restaurantError ? "restaurant-error" : undefined}
          >
            <legend className="text-lg font-semibold tracking-tight">Restaurant</legend>
            {restaurantError ? (
              <p id="restaurant-error" className="mt-1 text-sm text-error">
                Choose a restaurant for this pool.
              </p>
            ) : null}
            <ul className="mt-3 grid gap-2 sm:grid-cols-2">
              {restaurants.map((r) => {
                const incompatible = cartRestaurant !== null && cartRestaurant !== r.id;
                const from = catalog.catalog.items
                  .filter((item) => item.restaurantId === r.id && item.available)
                  .map((item) => soloEstimate(item)?.totalPaise ?? Infinity)
                  .reduce((a, b) => Math.min(a, b), Infinity);
                return (
                  <li key={r.id}>
                    <label
                      className={`option-card relative flex min-h-16 cursor-pointer flex-col justify-center rounded-xl border px-4 py-3 transition-colors has-[:checked]:border-foreground has-[:checked]:bg-elevated ${
                        incompatible ? "cursor-not-allowed border-border text-secondary" : "border-border hover:border-foreground"
                      }`}
                    >
                      <input
                        type="radio"
                        name="restaurant"
                        value={r.id}
                        checked={restaurantId === r.id}
                        disabled={incompatible}
                        onChange={() => {
                          setRestaurantId(r.id);
                          setRestaurantError(false);
                        }}
                        className="absolute inset-0 cursor-[inherit] opacity-0"
                      />
                      <span className="font-semibold">{r.name}</span>
                      <span className="text-sm text-secondary">
                        {incompatible
                          ? "Your cart is from another restaurant"
                          : `${r.cuisines.join(" · ")}${Number.isFinite(from) ? ` · from ${formatRupees(from)} solo` : ""}`}
                      </span>
                    </label>
                  </li>
                );
              })}
            </ul>
          </fieldset>

          <div>
            <h2 className="text-lg font-semibold tracking-tight">Pickup hub</h2>
            <p className="mt-2 flex items-center gap-2 text-[15px]">
              <MapPin aria-hidden="true" className="size-4 text-secondary" />
              <span>
                <span className="font-semibold">{hubLabelById(hub.id)}</span>
                <span className="text-secondary"> · {hub.location}</span>
              </span>
            </p>
            <Link href="/onboarding" className="mt-1 inline-flex h-11 items-center text-sm font-medium underline underline-offset-4">
              Change pickup hub
            </Link>
          </div>

          <fieldset>
            <legend className="text-lg font-semibold tracking-tight">Most students</legend>
            <p className="mt-1 text-sm text-secondary">The pool stops accepting students at this size.</p>
            <div className="mt-3 flex flex-wrap gap-2">
              {CAPACITIES.map((n) => (
                <Choice key={n} name="capacity" checked={capacity === n} onChange={() => setCapacity(n)}>
                  {n}
                </Choice>
              ))}
            </div>
          </fieldset>

          <fieldset>
            <legend className="text-lg font-semibold tracking-tight">Open for</legend>
            <p className="mt-1 text-sm text-secondary">
              At the deadline a pool of two or more locks. A pool with only you expires.
            </p>
            <div className="mt-3 flex flex-wrap gap-2">
              {POOL_DURATIONS_MINUTES.map((m) => (
                <Choice key={m} name="duration" checked={duration === m} onChange={() => setDuration(m)}>
                  {m} min
                </Choice>
              ))}
            </div>
          </fieldset>
        </div>

        <aside aria-labelledby="estimate-title" className="rounded-2xl border border-border p-5 sm:p-6 lg:sticky lg:top-[calc(var(--nav-height)+1.5rem)]">
          <h2 id="estimate-title" className="flex items-center gap-2 text-lg font-semibold tracking-tight">
            Delivery estimate
            <DemoBadge />
          </h2>
          <dl className="mt-4 space-y-2 text-[15px]">
            {[1, 2, 3, 4].map((n) =>
              n <= capacity ? (
                <div key={n} className="flex justify-between gap-3">
                  <dt className="text-secondary">{n === 1 ? "Just you" : n === 4 && capacity > 4 ? "4 or more students" : `${n} students`}</dt>
                  <dd className="tabular-nums">{formatRupees(getDeliveryFeePerStudent(n))} each</dd>
                </div>
              ) : null,
            )}
          </dl>
          {entries.length > 0 ? (
            <p className="mt-4 border-t border-border pt-3 text-[15px]">
              Your cart: est. {formatRupees(quoteEntries(entries, 1)?.totalPaise ?? 0)} now, est.{" "}
              {formatRupees(quoteEntries(entries, 2)?.totalPaise ?? 0)} when a second student joins.
            </p>
          ) : (
            <p className="mt-4 border-t border-border pt-3 text-sm text-secondary">
              Joining with an empty cart is fine. Add dishes from the restaurant afterwards.
            </p>
          )}

          <button
            type="submit"
            disabled={pending}
            className="mt-6 inline-flex h-12 w-full items-center justify-center rounded-xl bg-foreground px-6 text-base font-semibold text-background transition-colors hover:bg-foreground/85 active:bg-foreground/75 disabled:cursor-wait disabled:opacity-70"
          >
            {pending ? "Starting…" : "Start pool and join"}
          </button>
          {submitError ? (
            <p role="alert" className="mt-3 text-sm text-error">
              {submitError}
            </p>
          ) : null}
        </aside>
      </form>
    </div>
  );
}

function Choice({
  name,
  checked,
  onChange,
  children,
}: {
  name: string;
  checked: boolean;
  onChange: () => void;
  children: React.ReactNode;
}) {
  return (
    <label className="option-card relative inline-flex h-11 min-w-11 cursor-pointer items-center justify-center rounded-full border border-border px-4 text-[15px] font-medium tabular-nums transition-colors hover:border-foreground has-[:checked]:border-foreground has-[:checked]:bg-foreground has-[:checked]:text-background">
      <input type="radio" name={name} checked={checked} onChange={onChange} className="absolute inset-0 cursor-pointer opacity-0" />
      {children}
    </label>
  );
}
