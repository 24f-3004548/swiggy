"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useId, useRef, useState } from "react";
import { ArrowRight, CalendarClock, MapPin, TriangleAlert, UsersRound } from "lucide-react";
import { DemoBadge } from "@/components/demo-badge";
import { useMarketplace } from "@/components/marketplace/marketplace-provider";
import { Countdown } from "@/components/pools/countdown";
import { usePools } from "@/components/pools/pools-provider";
import { usePreferences } from "@/components/use-preferences";
import { campusShortName, hubLabel, hubLabelById, locateHub } from "@/lib/client/campus";
import type { GuideResponse } from "@/lib/client/guide-types";
import { findCampus, type Campus, type Hub } from "@/lib/demo/fixture";
import { DEMO_RESTAURANTS } from "@/lib/marketplace/demo-catalog";
import {
  formatCampusRange,
  formatMinutes,
  parseHHmm,
  suggestDemoWindows,
  type DemoWindowSuggestion,
} from "@/lib/client/zero-wait-api";

/**
 * Campus intelligence from the Food Guide response. Worker B is adding these
 * fields; every read is optional so the UI lights up when they land and stays
 * quiet until then.
 */
type CampusMismatch = { mentionedCampusId: string; mentionedHubId: string | null; currentCampusId: string };
type HubMatch = { hubId: string; campusId?: string; reason?: string };
type CampusIntent = {
  campusId?: string | null;
  hubId?: string | null;
  mentionedHubIds?: string[];
  mealTime?: string | null;
  wantsSchedule?: boolean;
  desiredTime?: string | null;
};
type CampusExtras = {
  campusMismatch?: CampusMismatch | null;
  matchingHubs?: (HubMatch | string)[];
  hubs?: (HubMatch | string)[];
  campusSuggestions?: { label: string; query: string }[];
};

function extrasOf(response: GuideResponse) {
  const r = response as GuideResponse & CampusExtras;
  const intent = response.intent as GuideResponse["intent"] & CampusIntent;
  const rawHubs = r.matchingHubs ?? r.hubs ?? (intent.mentionedHubIds ?? []).map((hubId) => ({ hubId }));
  const hubs = rawHubs
    .map((h) => (typeof h === "string" ? { hubId: h } : h))
    .filter((h): h is HubMatch => Boolean(h && typeof h.hubId === "string" && locateHub(h.hubId)));
  // Server windows are open or limited by contract; guard the shape only.
  const windows = (Array.isArray(r.zeroWaitWindows) ? r.zeroWaitWindows : []).filter(
    (w) => w && typeof w.startsAt === "string" && typeof w.hubId === "string",
  );
  return {
    mismatch: r.campusMismatch ?? null,
    hubs,
    windows,
    suggestions: r.campusSuggestions ?? [],
    wantsSchedule: intent.wantsSchedule === true,
    mealTime: intent.mealTime ?? null,
    desiredTime: typeof intent.desiredTime === "string" ? intent.desiredTime : null,
  };
}

const CAMPUS_TZ = "Asia/Kolkata";

function campusParts(iso: string) {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return null;
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: CAMPUS_TZ,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(date);
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? "";
  return {
    date: `${get("year")}-${get("month")}-${get("day")}`,
    time: `${get("hour")}:${get("minute")}`,
    label: new Intl.DateTimeFormat("en-IN", { timeZone: CAMPUS_TZ, hour: "numeric", minute: "2-digit" }).format(date),
    day: new Intl.DateTimeFormat("en-IN", { timeZone: CAMPUS_TZ, weekday: "short", day: "numeric", month: "short" }).format(date),
  };
}

const MEAL_TIMES: Record<string, string> = { breakfast: "08:30", lunch: "13:00", dinner: "20:00", late: "22:30" };

function zeroWaitHref(params: Record<string, string | null | undefined>) {
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) if (value) query.set(key, value);
  const s = query.toString();
  return s ? `/zero-wait?${s}` : "/zero-wait";
}

function targetOf(mismatch: CampusMismatch): { campus: Campus; hub: Hub } | null {
  if (mismatch.mentionedHubId) {
    const found = locateHub(mismatch.mentionedHubId);
    if (found) return found;
  }
  const campus = findCampus(mismatch.mentionedCampusId);
  const hub = campus?.hubs[0];
  return campus && hub ? { campus, hub } : null;
}

const SECTION = "rounded-2xl border border-border p-4 sm:p-5";
const SECONDARY_BUTTON =
  "inline-flex h-11 items-center rounded-xl border border-border-strong px-4 text-[15px] font-semibold hover:border-foreground";
const PRIMARY_BUTTON =
  "inline-flex h-11 items-center rounded-xl bg-foreground px-4 text-[15px] font-semibold text-background hover:bg-foreground/85 disabled:opacity-60";

// ---------------------------------------------------------------------------

/** "Which Main Gate?": one button per campus option. Asking resolves it with the previous intent. */
export function HubChoice({ response, onAsk }: { response: GuideResponse; onAsk: (query: string) => boolean }) {
  const ambiguity = response.hubAmbiguity;
  if (!ambiguity || ambiguity.options.length === 0) return null;
  return (
    <div role="group" aria-labelledby="hub-choice-title" className="rounded-2xl border border-border-strong bg-elevated p-4 sm:p-5">
      <h3 id="hub-choice-title" className="font-semibold">
        Which {ambiguity.label}?
      </h3>
      <div className="mt-3 flex flex-wrap gap-2">
        {ambiguity.options.map((option) => {
          const followUp = response.followUps.find((f) => f.label === option.label);
          return (
            <button
              key={option.hubId}
              type="button"
              onClick={() => onAsk(followUp?.query ?? option.label)}
              className={SECONDARY_BUTTON}
            >
              {option.label}
            </button>
          );
        })}
      </div>
    </div>
  );
}

/** Follow-ups that HubChoice already shows as buttons. */
export function followUpsWithoutHubChoice(response: GuideResponse) {
  const labels = new Set((response.hubAmbiguity?.options ?? []).map((o) => o.label));
  return response.followUps.filter((f) => !labels.has(f.label));
}

/** Shown above the results when the question names another campus. Never switches by itself. */
export function CampusMismatchNotice({ response, query }: { response: GuideResponse; query: string }) {
  const mismatch = extrasOf(response).mismatch;
  return mismatch ? <MismatchNotice mismatch={mismatch} query={query} /> : null;
}

/** Matching hubs, pools and Zero-Wait windows for one answer. No <article>s or status roles. */
export function CampusIntel({
  response,
  currentHubId,
  onAsk,
  demoScope = null,
}: {
  response: GuideResponse;
  currentHubId: string;
  onAsk: (query: string) => boolean;
  /** Owner scope of the browser demo ("demo"); windows are then computed in the browser. Null for accounts. */
  demoScope?: string | null;
}) {
  const extras = extrasOf(response);
  const { list } = usePools();
  const pools = list.status === "ready" ? list.pools : [];
  const resultPools = response.results.flatMap((r) =>
    r.pool ? [{ ...r.pool, restaurantName: r.restaurant.name }] : [],
  );
  const uniquePools = resultPools.filter((p, i) => resultPools.findIndex((q) => q.poolId === p.poolId) === i).slice(0, 3);
  // An ambiguous name ("Main Gate") is answered by HubChoice instead.
  // The mismatch notice already offers the hub it names.
  const otherHubs = response.hubAmbiguity
    ? []
    : extras.hubs.filter((h) => h.hubId !== currentHubId && h.hubId !== extras.mismatch?.mentionedHubId);
  const timed = extras.wantsSchedule || extras.desiredTime !== null || extras.mealTime !== null;
  const showSchedule = extras.windows.length > 0 || (timed && !response.hubAmbiguity);

  if (otherHubs.length === 0 && uniquePools.length === 0 && !showSchedule && extras.suggestions.length === 0) {
    return null;
  }

  return (
    <div className="mt-6 space-y-4">
      {otherHubs.length > 0 ? (
        <section aria-labelledby="guide-hubs-title" className={SECTION}>
          <h3 id="guide-hubs-title" className="flex items-center gap-2 font-semibold">
            <MapPin aria-hidden="true" className="size-4" />
            Pickup hubs that match
          </h3>
          <ul className="mt-2 divide-y divide-border">
            {otherHubs.map((h) => {
              const found = locateHub(h.hubId)!;
              return (
                <li key={h.hubId} className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 py-2 text-[15px]">
                  <span>
                    <span className="font-medium">{hubLabel(found.campus, found.hub)}</span>
                    {h.hubId === currentHubId ? <span className="text-secondary"> · your hub</span> : null}
                  </span>
                  <span className="text-sm text-secondary">
                    {h.reason ?? (found.hub.proposed ? "Proposed pickup point" : found.hub.location)}
                  </span>
                </li>
              );
            })}
          </ul>
        </section>
      ) : null}

      {uniquePools.length > 0 ? (
        <section aria-labelledby="guide-pools-title" className={SECTION}>
          <h3 id="guide-pools-title" className="flex items-center gap-2 font-semibold">
            <UsersRound aria-hidden="true" className="size-4" />
            Pools you can join at {hubLabelById(currentHubId)}
          </h3>
          <ul className="mt-2 divide-y divide-border">
            {uniquePools.map((p) => {
              const live = pools.find((pool) => pool.id === p.poolId);
              return (
                <li key={p.poolId}>
                  <Link
                    href={`/pools/${p.poolId}`}
                    className="group flex min-h-11 flex-wrap items-center gap-x-3 gap-y-1 py-2 text-[15px]"
                  >
                    <span className="font-medium">{p.restaurantName}</span>
                    <span className="text-secondary tabular-nums">
                      {p.participants} joined{p.joined ? " · you're in" : ""}
                    </span>
                    {live?.status === "OPEN" ? <Countdown closesAt={live.closesAt} className="text-sm text-secondary" /> : null}
                    <span className="ml-auto inline-flex items-center gap-1 font-medium group-hover:underline">
                      Review pool
                      <ArrowRight aria-hidden="true" className="size-4" />
                    </span>
                  </Link>
                </li>
              );
            })}
          </ul>
        </section>
      ) : null}

      {showSchedule ? (
        <ScheduleWindows key={response.queryId} response={response} currentHubId={currentHubId} demoScope={demoScope} />
      ) : null}

      {extras.suggestions.length > 0 ? (
        <div role="group" aria-label="Around campus" className="flex flex-wrap gap-2">
          {extras.suggestions.map((s) => (
            <button
              key={s.query}
              type="button"
              onClick={() => onAsk(s.query)}
              className="inline-flex h-10 items-center rounded-full border border-border px-4 text-[15px] hover:border-foreground"
            >
              {s.label}
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
}

/**
 * "You're set to Main Campus · Main Gate. Hostel 5 is on New Campus." Switching
 * needs a second, explicit confirmation and explains what happens to the cart and pool.
 */
function MismatchNotice({ mismatch, query }: { mismatch: CampusMismatch; query: string }) {
  const id = useId();
  const router = useRouter();
  const { state, save } = usePreferences();
  const { cart, catalog } = useMarketplace();
  const { membership } = usePools();
  const [step, setStep] = useState<"ask" | "confirm" | "kept">("ask");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const confirmRef = useRef<HTMLButtonElement>(null);
  const switchRef = useRef<HTMLButtonElement>(null);

  if (state.status !== "ready") return null;
  const current = locateHub(state.preferences.hubId);
  const target = targetOf(mismatch);
  const mentionedCampus = findCampus(mismatch.mentionedCampusId);
  if (!current || !target || !mentionedCampus) return null;

  const currentText = hubLabel(current.campus, current.hub);
  const targetText = `${campusShortName(target.campus)} · ${target.hub.name}`;
  const currentCampusText = campusShortName(current.campus);
  const hasCart = cart.status === "ready" && cart.lines.length > 0;
  const cartRestaurant =
    hasCart && cart.restaurantId && catalog.status === "ready" ? catalog.restaurantsById.get(cart.restaurantId)?.name : null;

  if (step === "kept") {
    return (
      <p className="rounded-xl bg-elevated px-4 py-3 text-[15px]">
        Keeping {currentText}. Results here are for pickup there.
      </p>
    );
  }

  const confirm = async () => {
    setBusy(true);
    setError(null);
    const result = await save({ ...state.preferences, campusId: target.campus.id, hubId: target.hub.id });
    setBusy(false);
    if (!result.ok) {
      setError(result.message);
      return;
    }
    // Ask the same question at the new hub. Food Guide reads ?q= once on mount.
    router.replace(`/food-guide?q=${encodeURIComponent(query)}`);
  };

  return (
    <section aria-labelledby={`${id}-title`} className="rounded-2xl border border-border-strong bg-elevated p-4 sm:p-5">
      <h3 id={`${id}-title`} className="font-semibold">
        {mismatch.mentionedHubId
          ? `${target.hub.name} is on ${campusShortName(mentionedCampus)}`
          : `You asked about ${campusShortName(mentionedCampus)}`}
      </h3>
      <p className="mt-1 text-[15px]">
        You&apos;re set to {currentText}.
        {mismatch.mentionedHubId ? ` ${target.hub.name} is on ${campusShortName(mentionedCampus)}.` : ""} Results below are for
        pickup at {currentText}.
      </p>

      {step === "ask" ? (
        <div className="mt-3 flex flex-wrap gap-2">
          <button
            ref={switchRef}
            type="button"
            onClick={() => {
              setStep("confirm");
              requestAnimationFrame(() => confirmRef.current?.focus());
            }}
            className={PRIMARY_BUTTON}
          >
            Switch to {targetText}
          </button>
          <button type="button" onClick={() => setStep("kept")} className={SECONDARY_BUTTON}>
            Keep {currentCampusText}
          </button>
        </div>
      ) : (
        <div className="mt-3 rounded-xl border border-border bg-background p-4">
          <p className="font-medium">Switch your pickup to {targetText}?</p>
          <ul className="mt-2 list-disc space-y-1 pl-5 text-[15px] text-secondary">
            <li>Menus, prices and pools will refresh for {targetText}.</li>
            {hasCart ? (
              <li>
                Your cart{cartRestaurant ? ` from ${cartRestaurant}` : ""} stays saved at {currentText}. Each hub keeps its own
                cart, so you&apos;ll start a new one there.
              </li>
            ) : null}
            {membership ? (
              <li>
                You&apos;re still in a pool at {currentText}. Switching doesn&apos;t leave it; switch back to manage it or
                collect that order.
              </li>
            ) : null}
            <li>You can change your hub again at any time.</li>
          </ul>
          <div className="mt-3 flex flex-wrap gap-2">
            <button ref={confirmRef} type="button" disabled={busy} onClick={() => void confirm()} className={PRIMARY_BUTTON}>
              {busy ? "Switching…" : `Confirm switch`}
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => {
                setStep("ask");
                requestAnimationFrame(() => switchRef.current?.focus());
              }}
              className={SECONDARY_BUTTON}
            >
              Cancel
            </button>
          </div>
          {error ? (
            <p role="alert" className="mt-2 text-sm text-error">
              {error}
            </p>
          ) : null}
        </div>
      )}
    </section>
  );
}

/** TISS starter prompts, shown only when the viewer's campus is a TISS campus. */
export const TISS_STARTERS: { label: string; query: string }[] = [
  { label: "Lunch before my next lecture", query: "Lunch before my next lecture" },
  { label: "Hostel 3 under ₹150", query: "Hostel 3 ke liye ₹150 mein kuch bata" },
  { label: "Chai on New Campus", query: "New Campus mein chai" },
  { label: "Pool near the Amphitheatre", query: "Amphitheatre ke paas pool hai?" },
  { label: "Schedule lunch at 1 PM", query: "Schedule lunch at 1 PM" },
  { label: "Veg at Main Gate", query: "Something vegetarian at Main Gate" },
];

// ---------------------------------------------------------------------------
// Zero-Wait windows. Read-only: Food Guide never reserves; the student
// reviews and confirms on /zero-wait.

type WindowRow = {
  key: string;
  restaurantId: string;
  restaurantName: string;
  hubId: string;
  startsAt: string;
  endsAt: string;
  arrival: { from: string; to: string } | null;
  state: "open" | "limited" | "full";
};

type WindowPlan = {
  rows: WindowRow[];
  full: WindowRow | null;
  unavailable: string[];
  delayed: { id: string; restaurantName: string; from: string; to: string }[];
  simulated: boolean;
  desiredTime: string | null;
};

function demoPlan(response: GuideResponse, hubId: string, scope: string, desiredTime: string | null): WindowPlan {
  const fromResults = response.results.map((r) => r.restaurant.id);
  const fromIntent = response.intent.restaurantIds ?? [];
  const atHub = DEMO_RESTAURANTS.filter((r) => r.hubIds.includes(hubId)).map((r) => r.id);
  const restaurantIds = fromResults.length > 0 ? fromResults : fromIntent.length > 0 ? fromIntent : atHub;
  const plan = suggestDemoWindows({ scope, hubId, restaurantIds, desiredTime });
  const toRow = (w: DemoWindowSuggestion): WindowRow => ({
    key: w.slotId,
    restaurantId: w.restaurantId,
    restaurantName: w.restaurantName,
    hubId: w.hubId,
    startsAt: w.startsAt,
    endsAt: w.endsAt,
    arrival: w.estimatedArrival,
    state: w.state,
  });
  return {
    rows: plan.windows.map(toRow),
    full: plan.full ? toRow(plan.full) : null,
    unavailable: plan.unavailable.map((u) => u.restaurantName),
    delayed: plan.delayed.map((d) => ({ id: d.reservationId, restaurantName: d.restaurantName, from: d.revisedFrom, to: d.revisedTo })),
    simulated: true,
    desiredTime: plan.desiredTime,
  };
}

function serverPlan(response: GuideResponse, desiredTime: string | null): WindowPlan {
  return {
    rows: response.zeroWaitWindows.slice(0, 3).map((w) => ({
      key: w.id ?? w.slotId,
      restaurantId: w.restaurantId,
      restaurantName: w.restaurantName,
      hubId: w.hubId,
      startsAt: w.startsAt,
      endsAt: w.endsAt,
      arrival: w.estimatedArrival ?? null,
      state: w.status === "limited" ? "limited" : "open",
    })),
    full: null,
    unavailable: [],
    delayed: [],
    simulated: response.zeroWaitWindows.some((w) => w.simulated),
    desiredTime,
  };
}

function rowHref(row: WindowRow) {
  const start = campusParts(row.startsAt);
  return zeroWaitHref({ restaurant: row.restaurantId, hub: row.hubId, time: start?.time, date: start?.date });
}

function StateTag({ state }: { state: WindowRow["state"] }) {
  if (state === "open") return null;
  return (
    <span
      className={`inline-flex h-6 items-center rounded-md border px-1.5 text-xs font-semibold ${
        state === "full" ? "border-border-strong text-secondary" : "border-warning/40 text-warning"
      }`}
    >
      {state === "full" ? "Full" : "Few left"}
    </span>
  );
}

function ScheduleWindows({
  response,
  currentHubId,
  demoScope,
}: {
  response: GuideResponse;
  currentHubId: string;
  demoScope: string | null;
}) {
  const extras = extrasOf(response);
  const desired = extras.desiredTime ?? (extras.mealTime ? (MEAL_TIMES[extras.mealTime] ?? null) : null);
  // Computed once per answer, so windows don't shuffle while the student reads them.
  const [plan] = useState<WindowPlan | null>(() => {
    if (extras.windows.length > 0) return serverPlan(response, desired);
    if (!demoScope) return null;
    try {
      return demoPlan(response, currentHubId, demoScope, desired);
    } catch {
      return null;
    }
  });
  const hubText = hubLabelById(currentHubId);
  const desiredLabel = plan?.desiredTime ? formatMinutesLabel(plan.desiredTime) : null;

  return (
    <section aria-labelledby="guide-windows-title" className={SECTION}>
      <div className="flex flex-wrap items-center gap-2">
        <h3 id="guide-windows-title" className="flex items-center gap-2 font-semibold">
          <CalendarClock aria-hidden="true" className="size-4" />
          Zero-Wait windows at {hubText}
        </h3>
        {plan?.simulated ? <DemoBadge label="Estimated" /> : null}
      </div>
      <p className="mt-0.5 text-sm text-secondary">
        {desiredLabel ? `Closest to ${desiredLabel}. ` : ""}Nothing is reserved until you confirm on Zero-Wait.
      </p>

      {plan === null ? (
        <>
          <p className="mt-2 text-[15px] text-secondary">Choose your break on Zero-Wait to see estimated arrival windows.</p>
          <Link href={zeroWaitHref({ hub: currentHubId, time: desired })} className={`mt-3 ${SECONDARY_BUTTON}`}>
            Plan on Zero-Wait
          </Link>
        </>
      ) : (
        <>
          {plan.delayed.map((d) => (
            <p key={d.id} className="mt-3 flex gap-2 rounded-xl bg-elevated px-3 py-2 text-[15px]">
              <TriangleAlert aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-warning" />
              <span>
                Your pickup from {d.restaurantName} is running late, now estimated {formatCampusRange(d.from, d.to)}.{" "}
                <Link href="/zero-wait" className="font-medium underline underline-offset-4">
                  Review on Zero-Wait
                </Link>
              </span>
            </p>
          ))}

          {plan.rows.length > 0 || plan.full ? (
            <ul className="mt-2 divide-y divide-border">
              {plan.full ? <WindowItem row={plan.full} /> : null}
              {plan.rows.map((row) => (
                <WindowItem key={row.key} row={row} />
              ))}
            </ul>
          ) : (
            <div className="mt-2">
              <p className="text-[15px]">No pickup windows are free near that time.</p>
              <Link href={zeroWaitHref({ hub: currentHubId, time: desired })} className={`mt-3 ${SECONDARY_BUTTON}`}>
                See other times on Zero-Wait
              </Link>
            </div>
          )}

          {plan.unavailable.length > 0 ? (
            <p className="mt-2 text-sm text-secondary">
              {plan.unavailable.join(", ")} {plan.unavailable.length === 1 ? "isn't" : "aren't"} taking scheduled orders today.
            </p>
          ) : null}
        </>
      )}
    </section>
  );
}

function WindowItem({ row }: { row: WindowRow }) {
  const start = campusParts(row.startsAt);
  const end = campusParts(row.endsAt);
  if (!start) return null;
  const full = row.state === "full";
  return (
    <li className="flex flex-wrap items-center gap-x-4 gap-y-1 py-3">
      <div className="min-w-0 flex-1">
        <p className="flex flex-wrap items-center gap-2">
          <span className="font-semibold">{row.restaurantName}</span>
          <StateTag state={row.state} />
        </p>
        <p className="mt-0.5 text-[15px] tabular-nums">
          {start.day}, {start.label}
          {end ? `–${end.label}` : ""}
        </p>
        {row.arrival && !full ? (
          <p className="text-sm text-secondary tabular-nums">Estimated arrival {formatCampusRange(row.arrival.from, row.arrival.to)}</p>
        ) : full ? (
          <p className="text-sm text-secondary">This window is full. Zero-Wait shows the nearest free times.</p>
        ) : null}
      </div>
      <Link href={rowHref(row)} className={SECONDARY_BUTTON}>
        {full ? "See nearby times" : "Review and reserve"}
        <ArrowRight aria-hidden="true" className="ml-1.5 size-4" />
      </Link>
    </li>
  );
}

function formatMinutesLabel(hhmm: string): string | null {
  const minutes = parseHHmm(hhmm);
  return minutes === null ? null : formatMinutes(minutes);
}
