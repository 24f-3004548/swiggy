"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useCallback, useId, useMemo, useRef, useState } from "react";
import { CalendarClock, ChevronRight, MapPin, Repeat } from "lucide-react";
import { DemoBadge } from "@/components/demo-badge";
import { hubLabel, hubLabelById } from "@/lib/client/campus";
import { Mascot } from "@/components/mascots/mascot";
import { PriceBreakdown } from "@/components/cart/price-breakdown";
import { useMarketplace } from "@/components/marketplace/marketplace-provider";
import { RequireHub } from "@/components/marketplace/require-hub";
import { useNow } from "@/components/pools/use-now";
import { QuantityStepper } from "@/components/ui/quantity-stepper";
import { StatePanel } from "@/components/ui/state-panel";
import { ApiError } from "@/lib/client/api";
import { quoteEntries } from "@/lib/client/cart";
import type { CartLine, Catalog, CatalogItem } from "@/lib/client/types";
import {
  CAMPUS_TIME_LABEL,
  DEMO_ZERO_WAIT_EVENT,
  LEAD_MINUTES,
  addDays,
  campusDate,
  campusInstant,
  campusMinutes,
  formatCampusDay,
  formatMinutes,
  parseHHmm,
  toHHmm,
} from "@/lib/client/zero-wait-api";
import type { Reservation, ReserveConflict, Slot } from "@/lib/client/zero-wait-types";
import type { Campus, Hub, Restaurant } from "@/lib/demo/fixture";
import type { Quote } from "@/lib/pricing";
import { formatRupees } from "@/lib/demo/format";
import { AccessErrorPanel, ConfirmDialog, NoticeBanner, type Notice } from "./confirm-dialog";
import { ReservationStatusTag, SLOT_STATUS_LABEL, SlotStatusTag, slotArrival, slotWindow } from "./slot-parts";
import { mutationMessage, useCatalogs, useMutation, useResource, userTopic, useZeroWaitAdapter } from "./use-scheduling";

const RESERVATION_KINDS = ["reservation"] as const;
const SLOT_KINDS = ["slots"] as const;

type BreakChoice = { id: string; label: string; start: number; end: number };

const BREAKS: readonly BreakChoice[] = [
  { id: "morning", label: "Morning break", start: 10 * 60 + 50, end: 11 * 60 + 20 },
  { id: "lunch", label: "Lunch break", start: 12 * 60 + 50, end: 13 * 60 + 40 },
  { id: "evening", label: "Evening break", start: 17 * 60 + 30, end: 18 * 60 + 15 },
  { id: "late", label: "Late study", start: 21 * 60 + 30, end: 22 * 60 + 15 },
];
const CUSTOM = "custom";
const ROUTINE_BREAK_MINUTES = 45;
/** Nearby windows shown either side of the break, so a full break still has options. */
const NEARBY_MINUTES = 30;
const DAYS_AHEAD = 3;

export function ZeroWaitSkeleton() {
  return (
    <div aria-busy="true" aria-label="Loading Zero-Wait" className="motion-safe:animate-pulse">
      <div className="h-10 w-56 rounded-lg bg-surface" />
      <div className="mt-8 grid gap-6 lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)]">
        <div className="h-96 rounded-2xl bg-surface" />
        <div className="h-96 rounded-2xl bg-surface" />
      </div>
    </div>
  );
}

export function ZeroWaitView() {
  return (
    <RequireHub fallback={<ZeroWaitSkeleton />}>
      {({ campus, hub }) => <ZeroWait campus={campus} currentHub={hub} />}
    </RequireHub>
  );
}

function ZeroWait({ campus, currentHub }: { campus: Campus; currentHub: Hub }) {
  const owned = useZeroWaitAdapter();
  const now = useNow(30_000);
  const params = useSearchParams();
  const reservations = useReservations();

  const header = (
    <header className="max-w-2xl">
      <h1 className="flex flex-wrap items-center gap-3 text-3xl font-semibold tracking-tight sm:text-4xl">
        Zero-Wait
        {owned?.simulated ? <DemoBadge /> : null}
      </h1>
      <p className="mt-2 text-[15px] text-secondary">
        Reserve an estimated pickup window that fits your break. Times are estimates in campus time ({CAMPUS_TIME_LABEL}),
        and we&apos;ll ask before anything changes.
      </p>
    </header>
  );

  // Hold one skeleton until upcoming pickups resolve, so the planner doesn't jump when that section collapses.
  if (!owned || now === null || reservations.loading) {
    return (
      <div className="space-y-8">
        {header}
        <ZeroWaitSkeleton />
      </div>
    );
  }

  return (
    <div className="space-y-10">
      {header}
      <UpcomingReservations list={reservations} />
      <Planner
        key={owned.scope}
        campus={campus}
        currentHub={currentHub}
        now={now}
        prefill={{
          restaurant: params.get("restaurant"),
          hub: params.get("hub"),
          time: params.get("time"),
          date: params.get("date"),
        }}
      />
    </div>
  );
}

// ---- Upcoming --------------------------------------------------------------

export function useReservations() {
  const owned = useZeroWaitAdapter();
  const adapter = owned?.adapter ?? null;
  const fetcher = useCallback(
    async () => (adapter ? (await adapter.list()).reservations : Promise.reject(new Error("no adapter"))),
    [adapter],
  );
  return useResource<Reservation[]>(owned ? `${owned.scope}:reservations` : null, adapter ? fetcher : null, {
    pollMs: 30_000,
    events: [DEMO_ZERO_WAIT_EVENT],
    fallback: "Couldn't load your scheduled pickups.",
    realtime: { topic: userTopic(owned), kinds: RESERVATION_KINDS },
  });
}

const ACTIVE = new Set(["reserved", "preparing", "delayed", "ready"]);

function UpcomingReservations({ list }: { list: ReturnType<typeof useReservations> }) {
  const active = (list.data ?? []).filter((r) => ACTIVE.has(r.status));

  if (list.loading) {
    return (
      <section aria-labelledby="upcoming-title" aria-busy="true">
        <h2 id="upcoming-title" className="text-xl font-semibold tracking-tight">
          Your scheduled pickups
        </h2>
        <div className="mt-3 h-20 max-w-3xl rounded-2xl bg-surface motion-safe:animate-pulse" />
      </section>
    );
  }
  if (!list.data && list.error && (list.error.status === 401 || list.error.status === 403)) {
    return <AccessErrorPanel error={list.error} />;
  }
  if (!list.data && list.error) {
    return (
      <section aria-labelledby="upcoming-title">
        <h2 id="upcoming-title" className="text-xl font-semibold tracking-tight">
          Your scheduled pickups
        </h2>
        <div className="mt-3 max-w-3xl">
          <NoticeBanner notice={{ tone: "error", text: list.error.message }} />
          <button
            type="button"
            onClick={list.retry}
            className="mt-2 inline-flex h-11 items-center px-1 text-[15px] font-medium underline underline-offset-4"
          >
            Try again
          </button>
        </div>
      </section>
    );
  }
  if (active.length === 0) return null;

  return (
    <section aria-labelledby="upcoming-title">
      <h2 id="upcoming-title" className="text-xl font-semibold tracking-tight">
        Your scheduled pickups
      </h2>
      {list.error ? (
        <p role="status" className="mt-2 text-sm text-secondary">
          Couldn&apos;t refresh. Showing the last pickups we loaded.
        </p>
      ) : null}
      <ul className="mt-3 max-w-3xl divide-y divide-border border-y border-border">
        {active.map((r) => (
          <li key={r.id}>
            <Link
              href={`/zero-wait/${r.id}`}
              className="flex min-h-16 items-center gap-4 py-3 hover:bg-elevated sm:px-2"
            >
              <span aria-hidden="true" className="flex size-11 shrink-0 items-center justify-center rounded-xl bg-surface">
                <CalendarClock className="size-5 text-secondary" />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block font-semibold">{r.restaurant.name}</span>
                <span className="block text-sm text-secondary">
                  {formatCampusDay(campusDate(Date.parse(r.slot.startsAt)))} · {slotWindow(r.slot)} · {hubLabelById(r.hub.id)}
                </span>
                <ReservationStatusTag status={r.status} />
              </span>
              <ChevronRight aria-hidden="true" className="size-5 shrink-0 text-secondary" />
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}

// ---- Planner ---------------------------------------------------------------

type Prefill = { restaurant: string | null; hub: string | null; time: string | null; date: string | null };

/** `offered` holds the server's alternatives; without them we use the refetched list. */
type Conflict = { message: string; startsAt: string; offered: Slot[] | null };

type Pending = { slot: Slot; day: string; hub: Hub; restaurant: Restaurant; quote: Quote; lines: CartLine[] };

function restaurantsFrom(catalogs: Map<string, Catalog> | null): Restaurant[] {
  const seen = new Map<string, Restaurant>();
  for (const catalog of catalogs?.values() ?? []) {
    for (const r of catalog.restaurants) if (!seen.has(r.id)) seen.set(r.id, r);
  }
  return [...seen.values()];
}

function itemsFor(catalogs: Map<string, Catalog> | null, restaurantId: string): CatalogItem[] {
  for (const catalog of catalogs?.values() ?? []) {
    const items = catalog.items.filter((item) => item.restaurantId === restaurantId);
    if (items.length > 0) return items;
  }
  return [];
}

function Planner({ campus, currentHub, now, prefill }: { campus: Campus; currentHub: Hub; now: number; prefill: Prefill }) {
  const id = useId();
  const router = useRouter();
  const owned = useZeroWaitAdapter()!;
  const { cart } = useMarketplace();
  const catalogs = useCatalogs(campus.hubs.map((h) => h.id));
  const restaurants = useMemo(() => restaurantsFrom(catalogs.data), [catalogs.data]);
  const today = campusDate(now);

  // Prefill from a routine link. Shown to the student, never applied silently.
  const prefillTime = parseHHmm(prefill.time);
  const prefillHub = campus.hubs.find((h) => h.id === prefill.hub) ?? null;
  const prefillDate =
    prefill.date && prefill.date >= today && prefill.date <= addDays(today, DAYS_AHEAD - 1) ? prefill.date : null;
  const hasPrefill = Boolean(prefill.restaurant || prefillHub || prefillTime !== null);

  const [breakChoice, setBreakChoice] = useState<BreakChoice>(() => {
    if (prefillTime !== null) {
      return { id: CUSTOM, label: "Your routine", start: prefillTime, end: Math.min(prefillTime + ROUTINE_BREAK_MINUTES, 23 * 60 + 59) };
    }
    return BREAKS[1];
  });
  const [dayChoice, setDayChoice] = useState<string | null>(prefillDate);
  const [hubId, setHubId] = useState<string>(prefillHub?.id ?? currentHub.id);
  const [restaurantChoice, setRestaurantChoice] = useState<string | null>(prefill.restaurant);
  const [selectedSlotId, setSelectedSlotId] = useState<string | null>(null);
  const [draft, setDraft] = useState<CartLine[] | null>(null);
  const [conflict, setConflict] = useState<Conflict | null>(null);
  const [notice, setNotice] = useState<Notice>(null);
  /** What the dialog shows and submits, frozen when it opens so nothing changes underneath. */
  const [confirming, setConfirming] = useState<Pending | null>(null);
  const { pending, run } = useMutation(owned.scope);
  const restaurantSelect = useRef<HTMLSelectElement>(null);

  // Default day: today while the break can still be booked, otherwise tomorrow.
  const lastBookable = campusInstant(today, breakChoice.end - LEAD_MINUTES);
  const day = dayChoice ?? (now < lastBookable ? today : addDays(today, 1));

  const cartRestaurant = cart.status === "ready" ? cart.restaurantId : null;
  const restaurantId =
    (restaurantChoice && restaurants.some((r) => r.id === restaurantChoice) ? restaurantChoice : null) ??
    cartRestaurant ?? restaurants.find((r) => r.hubIds.includes(hubId))?.id ?? restaurants[0]?.id ?? null;
  const restaurant = restaurants.find((r) => r.id === restaurantId) ?? null;
  const items = useMemo(() => (restaurantId ? itemsFor(catalogs.data, restaurantId) : []), [catalogs.data, restaurantId]);
  const itemsById = useMemo(() => new Map(items.map((item) => [item.id, item])), [items]);

  // The student's cart for this restaurant is the starting order; edits here don't change the cart.
  const fromCart = cart.status === "ready" && cart.restaurantId === restaurantId && cart.lines.length > 0;
  const lines = draft ?? (fromCart && cart.status === "ready" ? cart.lines.filter((l) => itemsById.has(l.itemId)) : []);
  const entries = lines.flatMap((l) => {
    const item = itemsById.get(l.itemId);
    return item && item.available ? [{ item, quantity: l.quantity }] : [];
  });
  const quote = quoteEntries(entries);

  const slotsFetcher = useCallback(
    async () =>
      restaurantId
        ? (await owned.adapter.listSlots({ hubId, restaurantId, date: day })).slots
        : Promise.reject(new Error("no restaurant")),
    [owned.adapter, hubId, restaurantId, day],
  );
  const slots = useResource<Slot[]>(
    restaurantId ? `${owned.scope}:slots:${hubId}:${restaurantId}:${day}` : null,
    restaurantId ? slotsFetcher : null,
    {
      pollMs: 60_000,
      events: [DEMO_ZERO_WAIT_EVENT],
      fallback: "Couldn't load pickup windows.",
      realtime: { topic: owned.simulated ? null : `hub:${hubId}`, kinds: SLOT_KINDS },
    },
  );

  const visible = (slots.data ?? []).filter((s) => {
    const m = campusMinutes(Date.parse(s.startsAt));
    return m >= breakChoice.start - NEARBY_MINUTES && m < breakChoice.end + NEARBY_MINUTES;
  });
  const inBreak = (s: Slot) => {
    const start = campusMinutes(Date.parse(s.startsAt));
    return start >= breakChoice.start && start + 10 <= breakChoice.end;
  };
  const within = visible.filter(inBreak);
  const nearby = visible.filter((s) => !inBreak(s));
  const bookable = (s: Slot) => s.status === "open" || s.status === "limited";
  const selected = (slots.data ?? []).find((s) => s.id === selectedSlotId && bookable(s)) ?? null;

  const byDistance = (a: Slot, b: Slot) =>
    Math.abs(Date.parse(a.startsAt) - Date.parse(conflict!.startsAt)) -
    Math.abs(Date.parse(b.startsAt) - Date.parse(conflict!.startsAt));
  const alternatives = conflict
    ? (conflict.offered && conflict.offered.length > 0
        ? // Show the server's offer with current capacity, so a since-filled window isn't offered.
          conflict.offered.map((o) => (slots.data ?? []).find((s) => s.id === o.id) ?? o)
        : visible
      )
        .filter(bookable)
        .sort(byDistance)
        .slice(0, 3)
    : [];

  const resetSelection = () => {
    setSelectedSlotId(null);
    setConflict(null);
    setNotice(null);
  };

  const hub = campus.hubs.find((h) => h.id === hubId) ?? currentHub;
  const canReserve = Boolean(selected && restaurant && entries.length > 0 && quote);

  const reserve = async () => {
    const c = confirming;
    if (!c) return;
    setNotice(null);
    const result = await run(`reserve:${c.slot.id}:${JSON.stringify(c.lines)}`, (requestId) =>
      owned.adapter.reserve({ slotId: c.slot.id, hubId: c.hub.id, restaurantId: c.restaurant.id, lines: c.lines, requestId }),
    );
    if (result.ok) {
      setConfirming(null);
      router.push(`/zero-wait/${result.value.id}`);
      return;
    }
    if (!result.error) return;
    setConfirming(null);
    const error = result.error;
    if (error instanceof ApiError && error.status === 409 && ["slot_full", "slot_expired", "already_reserved"].includes(error.code)) {
      // Capacity changed after the list loaded. Nothing was booked; offer nearby windows.
      const offered = (error.body as Partial<ReserveConflict> | null)?.alternatives;
      setConflict({ message: error.message, startsAt: c.slot.startsAt, offered: Array.isArray(offered) ? offered : null });
      setSelectedSlotId(null);
      await slots.load();
      return;
    }
    setNotice({
      tone: "error",
      text: mutationMessage(error, "Couldn't reach Quad, so we can't tell if the window was reserved. Try again; it won't be booked twice."),
    });
  };

  if (catalogs.loading) return <ZeroWaitSkeleton />;
  if (!catalogs.data) {
    return (
      <StatePanel
        tone="error"
        title="Couldn't load restaurants"
        body={catalogs.error?.message}
        action={{ label: "Try again", onClick: catalogs.retry }}
      />
    );
  }
  if (restaurants.length === 0 || !restaurantId) {
    return (
      <StatePanel
        title="No restaurants take scheduled pickups at your campus yet"
        action={{ label: "Explore food", href: "/explore" }}
      />
    );
  }

  const dayOptions = Array.from({ length: DAYS_AHEAD }, (_, i) => addDays(today, i));

  return (
    <section aria-labelledby={`${id}-plan`} className="space-y-6">
      <h2 id={`${id}-plan`} className="text-xl font-semibold tracking-tight">
        Plan a pickup
      </h2>

      {hasPrefill ? (
        <p role="status" className="flex max-w-3xl items-start gap-2 rounded-xl bg-elevated px-4 py-3 text-[15px]">
          <Repeat aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-secondary" />
          <span>
            {prefill.restaurant && prefillTime !== null ? "Filled in from your routine" : "Filled in from your link"}
            {restaurant ? `: ${restaurant.name}` : ""}
            {prefillHub ? ` at ${hubLabel(campus, prefillHub)}` : ""}
            {prefillTime !== null ? `, around ${formatMinutes(prefillTime)}` : ""}. Check the details, then choose a window.
            Nothing is reserved until you confirm.
          </span>
        </p>
      ) : null}

      <div className="grid gap-8 lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)] lg:items-start">
        {/* ---- Choices ---- */}
        <div className="space-y-6">
          <fieldset>
            <legend className="text-[15px] font-semibold">Day</legend>
            <div className="mt-2 flex flex-wrap gap-2">
              {dayOptions.map((d, i) => (
                <label key={d} className="option-card relative inline-flex h-11 cursor-pointer items-center rounded-xl border border-border px-4 text-[15px] has-[:checked]:border-foreground has-[:checked]:bg-elevated has-[:checked]:font-semibold">
                  <input
                    type="radio"
                    name={`${id}-day`}
                    checked={day === d}
                    onChange={() => {
                      setDayChoice(d);
                      resetSelection();
                    }}
                    className="absolute inset-0 cursor-pointer opacity-0"
                  />
                  {i === 0 ? "Today" : i === 1 ? "Tomorrow" : formatCampusDay(d)}
                </label>
              ))}
            </div>
          </fieldset>

          <fieldset>
            <legend className="text-[15px] font-semibold">Your break</legend>
            <p className="text-sm text-secondary">Campus time, {CAMPUS_TIME_LABEL}</p>
            <div className="mt-2 grid gap-2 sm:grid-cols-2">
              {BREAKS.map((b) => (
                <label key={b.id} className="option-card relative flex min-h-11 cursor-pointer items-center gap-2 rounded-xl border border-border px-4 py-2 has-[:checked]:border-foreground has-[:checked]:bg-elevated">
                  <input
                    type="radio"
                    name={`${id}-break`}
                    checked={breakChoice.id === b.id}
                    onChange={() => {
                      setBreakChoice(b);
                      resetSelection();
                    }}
                    className="absolute inset-0 cursor-pointer opacity-0"
                  />
                  <span className="flex min-w-0 flex-1 flex-col">
                    <span className="font-medium">{b.label}</span>
                    <span className="text-sm text-secondary tabular-nums">
                      {formatMinutes(b.start)}–{formatMinutes(b.end)}
                    </span>
                  </span>
                  {/* Box reserved on every option so choosing a break never shifts the grid. */}
                  <span aria-hidden="true" className="pointer-events-none size-10 shrink-0">
                    {breakChoice.id === b.id ? <Mascot character="bun" mood="idle" size={40} /> : null}
                  </span>
                </label>
              ))}
              <label className="option-card relative flex min-h-11 cursor-pointer flex-col justify-center rounded-xl border border-border px-4 py-2 has-[:checked]:border-foreground has-[:checked]:bg-elevated sm:col-span-2">
                <input
                  type="radio"
                  name={`${id}-break`}
                  checked={breakChoice.id === CUSTOM}
                  onChange={() => {
                    setBreakChoice((b) => ({ ...b, id: CUSTOM, label: "Custom break" }));
                    resetSelection();
                  }}
                  className="absolute inset-0 cursor-pointer opacity-0"
                />
                <span className="font-medium">{breakChoice.id === CUSTOM ? breakChoice.label : "Custom break"}</span>
                <span className="text-sm text-secondary">Set your own start and end</span>
              </label>
            </div>
            {breakChoice.id === CUSTOM ? (
              <div className="mt-3 grid grid-cols-2 gap-3">
                <TimeField
                  label="Break starts"
                  value={breakChoice.start}
                  onChange={(start) => {
                    setBreakChoice((b) => ({ ...b, start, end: Math.max(b.end, start + 10) }));
                    resetSelection();
                  }}
                />
                <TimeField
                  label="Break ends"
                  value={breakChoice.end}
                  onChange={(end) => {
                    setBreakChoice((b) => ({ ...b, end: Math.max(end, b.start + 10) }));
                    resetSelection();
                  }}
                />
              </div>
            ) : null}
          </fieldset>

          <div>
            <label htmlFor={`${id}-restaurant`} className="text-[15px] font-semibold">
              Restaurant
            </label>
            <select
              ref={restaurantSelect}
              id={`${id}-restaurant`}
              value={restaurantId}
              onChange={(e) => {
                setRestaurantChoice(e.target.value);
                setDraft(null);
                resetSelection();
              }}
              className="mt-1.5 h-12 w-full rounded-xl border border-border-strong bg-background px-3 text-base"
            >
              {restaurants.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.name}
                  {r.id === cartRestaurant ? " · in your cart" : ""}
                </option>
              ))}
            </select>
          </div>

          <fieldset>
            <legend className="text-[15px] font-semibold">Pickup hub</legend>
            <div className="mt-2 space-y-2">
              {campus.hubs.map((h) => (
                <label key={h.id} className="option-card relative flex cursor-pointer gap-3 rounded-xl border border-border px-4 py-3 has-[:checked]:border-foreground has-[:checked]:bg-elevated">
                  <input
                    type="radio"
                    name={`${id}-hub`}
                    checked={hubId === h.id}
                    onChange={() => {
                      setHubId(h.id);
                      resetSelection();
                    }}
                    className="absolute inset-0 cursor-pointer opacity-0"
                  />
                  <MapPin aria-hidden="true" className="mt-0.5 size-5 shrink-0 text-secondary" />
                  <span>
                    <span className="block font-medium">
                      {hubLabel(campus, h)}
                      {h.id === currentHub.id ? <span className="font-normal text-secondary"> · your hub</span> : null}
                    </span>
                    <span className="block text-sm text-secondary">
                      {h.location}. {h.access}.
                    </span>
                  </span>
                </label>
              ))}
            </div>
          </fieldset>
        </div>

        {/* ---- Windows and order ---- */}
        <div className="space-y-6">
          <section aria-labelledby={`${id}-windows`} aria-busy={slots.loading || undefined}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 id={`${id}-windows`} className="text-lg font-semibold tracking-tight">
                Pickup windows · {formatCampusDay(day)}
              </h3>
              <DemoBadge label="Simulated capacity" />
            </div>
            <p className="mt-1 text-sm text-secondary">
              {restaurant?.name} to {hubLabel(campus, hub)}. Arrival times are estimates, not guarantees.
            </p>

            {conflict ? (
              <div role="alert" className="mt-4 rounded-xl border border-warning/40 bg-elevated p-4">
                <p className="font-semibold">{conflict.message}</p>
                <p className="mt-1 text-[15px] text-secondary">Nothing was reserved. Choose another window.</p>
                {alternatives.length > 0 ? (
                  <ul aria-label="Nearby windows" className="mt-3 flex flex-wrap gap-2">
                    {alternatives.map((s) => (
                      <li key={s.id}>
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedSlotId(s.id);
                            setConflict(null);
                          }}
                          className="inline-flex h-11 items-center rounded-xl border border-border-strong bg-background px-3 text-[15px] font-semibold tabular-nums hover:border-foreground"
                        >
                          Choose {slotWindow(s)}
                        </button>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="mt-2 text-[15px]">No nearby windows are open. Try another day or restaurant.</p>
                )}
              </div>
            ) : null}

            {/* Reserve the usual list height so the order card below doesn't jump when windows arrive. */}
            <div className="mt-4 min-h-[36rem]">
              {slots.loading ? (
                <div className="space-y-2 motion-safe:animate-pulse">
                  <div className="h-6 w-32 rounded bg-surface" />
                  {Array.from({ length: 7 }, (_, i) => (
                    <div key={i} className="h-16 rounded-xl bg-surface" />
                  ))}
                </div>
              ) : !slots.data && slots.error ? (
                <SlotsError
                  error={slots.error}
                  restaurant={restaurant}
                  hub={hub}
                  campus={campus}
                  onRetry={slots.retry}
                  onChooseHub={(next) => {
                    setHubId(next);
                    resetSelection();
                  }}
                  onChooseRestaurant={() => restaurantSelect.current?.focus()}
                />
              ) : (
                <>
                  {slots.error ? (
                    <p role="status" className="mb-3 text-sm text-secondary">
                      Couldn&apos;t refresh capacity. Showing the last windows we loaded.
                    </p>
                  ) : null}
                  <fieldset>
                    <legend className="text-[15px] font-semibold">In your break</legend>
                    {within.length > 0 && !within.some(bookable) ? (
                      <p className="mt-1 text-sm text-secondary">
                        No open windows in your break. The nearby times below are outside it.
                      </p>
                    ) : null}
                    <SlotOptions name={`${id}-slot`} slots={within} selectedId={selected?.id ?? null} onSelect={setSelectedSlotId} />
                    {within.length === 0 ? <p className="mt-1 text-sm text-secondary">This break is too short for a pickup window.</p> : null}
                  </fieldset>
                  {nearby.length > 0 ? (
                    <fieldset className="mt-5">
                      <legend className="text-[15px] font-semibold">Nearby times, outside your break</legend>
                      <SlotOptions name={`${id}-slot`} slots={nearby} selectedId={selected?.id ?? null} onSelect={setSelectedSlotId} />
                    </fieldset>
                  ) : null}
                </>
              )}
            </div>
          </section>

          <section aria-labelledby={`${id}-order`} className="rounded-2xl border border-border p-5 sm:p-6">
            <h3 id={`${id}-order`} className="text-lg font-semibold tracking-tight">
              Your scheduled order
            </h3>
            <p className="mt-1 text-sm text-secondary">
              {fromCart && draft === null
                ? "Started from your cart. Changes here don't change your cart."
                : "Choose what you'd like ready for this window."}
            </p>
            {items.length === 0 ? (
              <p className="mt-4 text-[15px] text-secondary">This restaurant&apos;s menu isn&apos;t available right now.</p>
            ) : (
              <ul className="mt-4 divide-y divide-border">
                {items.map((item) => {
                  const quantity = lines.find((l) => l.itemId === item.id)?.quantity ?? 0;
                  return (
                    <li key={item.id} className="flex items-center gap-3 py-3">
                      <div className="min-w-0 flex-1">
                        <p className="font-medium">{item.name}</p>
                        <p className="text-sm text-secondary tabular-nums">
                          {item.available ? formatRupees(item.pricePaise) : "Unavailable right now"}
                        </p>
                      </div>
                      <QuantityStepper
                        itemName={item.name}
                        quantity={quantity}
                        size="sm"
                        disabled={!item.available || pending !== null}
                        onChange={(q) => {
                          const base = lines.filter((l) => l.itemId !== item.id);
                          setDraft(q > 0 ? [...base, { itemId: item.id, quantity: q }] : base);
                        }}
                      />
                    </li>
                  );
                })}
              </ul>
            )}
            {quote ? (
              <div className="mt-4 border-t border-border pt-4">
                <PriceBreakdown quote={quote} />
                <p className="text-sm text-secondary">Prices come from the menu and are rechecked when you reserve.</p>
              </div>
            ) : null}
          </section>

          <div className="space-y-3">
            <NoticeBanner notice={notice} onDismiss={() => setNotice(null)} />
            <button
              type="button"
              disabled={!canReserve || pending !== null}
              onClick={() =>
                selected && restaurant && quote
                  ? setConfirming({
                      slot: selected,
                      day,
                      hub,
                      restaurant,
                      quote,
                      lines: entries.map((e) => ({ itemId: e.item.id, quantity: e.quantity })),
                    })
                  : undefined
              }
              className="inline-flex h-12 w-full items-center justify-center rounded-xl bg-foreground px-5 text-[15px] font-semibold text-background hover:bg-foreground/85 disabled:cursor-not-allowed disabled:opacity-40 sm:w-auto"
            >
              Reserve this window
            </button>
            {!canReserve ? (
              <p className="text-sm text-secondary">
                {!selected ? "Choose an available pickup window" : "Add at least one item"} to continue.
              </p>
            ) : (
              <p className="text-sm text-secondary">
                {slotWindow(selected!)} at {hubLabel(campus, hub)}. You&apos;ll review it before anything is reserved.
              </p>
            )}
          </div>
        </div>
      </div>

      <ConfirmDialog
        open={confirming !== null}
        title="Reserve this window?"
        confirmLabel="Reserve this window"
        pendingLabel="Reserving…"
        cancelLabel="Go back"
        pending={pending !== null}
        onCancel={() => setConfirming(null)}
        onConfirm={() => void reserve()}
      >
        <dl className="space-y-1 text-foreground">
          <div className="flex justify-between gap-4">
            <dt className="text-secondary">Pickup window</dt>
            <dd className="font-semibold tabular-nums">
              {confirming ? `${formatCampusDay(confirming.day)}, ${slotWindow(confirming.slot)}` : null}
            </dd>
          </div>
          <div className="flex justify-between gap-4">
            <dt className="text-secondary">Estimated arrival</dt>
            <dd className="tabular-nums">{confirming ? slotArrival(confirming.slot) : null}</dd>
          </div>
          <div className="flex justify-between gap-4">
            <dt className="text-secondary">Hub</dt>
            <dd>{confirming ? hubLabel(campus, confirming.hub) : null}</dd>
          </div>
          <div className="flex justify-between gap-4">
            <dt className="text-secondary">From</dt>
            <dd>{confirming?.restaurant.name}</dd>
          </div>
          <div className="flex justify-between gap-4">
            <dt className="text-secondary">Estimated total</dt>
            <dd className="font-semibold tabular-nums">{confirming ? formatRupees(confirming.quote.totalPaise) : null}</dd>
          </div>
        </dl>
        <p>
          Arrival is an estimate and can change. If it does, we&apos;ll show the new estimate and ask before moving your
          window or hub.
        </p>
        {owned.simulated ? <p>This is a simulated reservation. Nothing is charged.</p> : null}
      </ConfirmDialog>
    </section>
  );
}

function TimeField({ label, value, onChange }: { label: string; value: number; onChange: (minutes: number) => void }) {
  const id = useId();
  return (
    <div>
      <label htmlFor={id} className="text-sm font-medium">
        {label} ({CAMPUS_TIME_LABEL})
      </label>
      <input
        id={id}
        type="time"
        step={600}
        value={toHHmm(value)}
        onChange={(e) => {
          const minutes = parseHHmm(e.target.value);
          if (minutes !== null) onChange(minutes);
        }}
        className="mt-1 h-12 w-full rounded-xl border border-border-strong bg-background px-3 text-base tabular-nums"
      />
    </div>
  );
}

function SlotOptions({
  name,
  slots,
  selectedId,
  onSelect,
}: {
  name: string;
  slots: Slot[];
  selectedId: string | null;
  onSelect: (id: string) => void;
}) {
  if (slots.length === 0) return null;
  return (
    <ul className="mt-2 space-y-2">
      {slots.map((s) => {
        const disabled = s.status === "full" || s.status === "expired";
        return (
          <li key={s.id}>
            <label
              className={`option-card relative flex min-h-16 items-center gap-3 rounded-xl border px-4 py-3 ${
                disabled
                  ? "cursor-not-allowed border-border bg-surface text-secondary"
                  : "cursor-pointer border-border has-[:checked]:border-foreground has-[:checked]:bg-elevated"
              }`}
            >
              <input
                type="radio"
                name={name}
                value={s.id}
                disabled={disabled}
                checked={selectedId === s.id}
                onChange={() => onSelect(s.id)}
                aria-label={`${slotWindow(s)}, ${s.status === "expired" ? "closed for new orders" : `estimated at hub ${slotArrival(s)}`}, ${SLOT_STATUS_LABEL[s.status]}`}
                className="absolute inset-0 cursor-[inherit] opacity-0"
              />
              <span className="min-w-0 flex-1">
                <span className="block font-semibold tabular-nums">{slotWindow(s)}</span>
                <span className="block text-sm text-secondary tabular-nums">
                  {s.status === "expired" ? "Closed for new orders" : `Est. at hub ${slotArrival(s)}`}
                </span>
              </span>
              <SlotStatusTag status={s.status} />
            </label>
          </li>
        );
      })}
    </ul>
  );
}

function SlotsError({
  error,
  restaurant,
  hub,
  campus,
  onRetry,
  onChooseHub,
  onChooseRestaurant,
}: {
  error: { code: string; message: string; status: number };
  restaurant: Restaurant | null;
  hub: Hub;
  campus: Campus;
  onRetry: () => void;
  onChooseHub: (hubId: string) => void;
  onChooseRestaurant: () => void;
}) {
  if (error.status === 401 || error.status === 403) return <AccessErrorPanel error={error} />;
  if (error.code === "restaurant_unavailable") {
    return (
      <StatePanel
        title="Not taking scheduled orders"
        body={`${error.message} Choose another restaurant.`}
        action={{ label: "Choose another restaurant", onClick: onChooseRestaurant }}
      />
    );
  }
  if (error.code === "hub_not_served") {
    const served = campus.hubs.filter((h) => h.id !== hub.id && restaurant?.hubIds.includes(h.id));
    return (
      <section className="max-w-xl rounded-2xl border border-border p-6">
        <h4 className="text-lg font-semibold tracking-tight">Not delivered to {hubLabelById(hub.id)}</h4>
        <p className="mt-2 text-[15px] text-secondary">{error.message} Your hub stays as chosen until you pick another.</p>
        <div className="mt-4 flex flex-wrap gap-2">
          {served.map((h) => (
            <button
              key={h.id}
              type="button"
              onClick={() => onChooseHub(h.id)}
              className="inline-flex h-11 items-center rounded-xl border border-border-strong px-4 text-[15px] font-semibold hover:border-foreground"
            >
              Pick up at {h.name}
            </button>
          ))}
          <button
            type="button"
            onClick={onChooseRestaurant}
            className="inline-flex h-11 items-center px-1 text-[15px] font-medium underline underline-offset-4"
          >
            Choose another restaurant
          </button>
        </div>
      </section>
    );
  }
  return (
    <StatePanel
      tone="error"
      title="Couldn't load pickup windows"
      body={error.message}
      action={{ label: "Try again", onClick: onRetry }}
    />
  );
}
