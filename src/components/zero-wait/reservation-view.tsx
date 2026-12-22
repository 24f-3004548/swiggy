"use client";

import Link from "next/link";
import { useCallback, useState } from "react";
import { Check, ChevronLeft, Eye, EyeOff, MapPin, TriangleAlert } from "lucide-react";
import { DemoBadge } from "@/components/demo-badge";
import { PriceBreakdown } from "@/components/cart/price-breakdown";
import { RequireHub } from "@/components/marketplace/require-hub";
import { StatePanel } from "@/components/ui/state-panel";
import { ApiError } from "@/lib/client/api";
import { DEMO_ZERO_WAIT_EVENT, campusDate, formatCampusClock, formatCampusDay, formatCampusRange } from "@/lib/client/zero-wait-api";
import type { Reservation, ReservationStatus } from "@/lib/client/zero-wait-types";
import { formatRupees } from "@/lib/demo/format";
import { AccessErrorPanel, ConfirmDialog, NoticeBanner, type Notice } from "./confirm-dialog";
import { RESERVATION_COPY, slotArrival, slotWindow } from "./slot-parts";
import { mutationMessage, useMutation, useResource, userTopic, useZeroWaitAdapter } from "./use-scheduling";

const RESERVATION_KINDS = ["reservation"] as const;

export function ReservationSkeleton() {
  return (
    <div aria-busy="true" aria-label="Loading reservation" className="motion-safe:animate-pulse">
      <div className="h-10 w-64 rounded-lg bg-surface" />
      <div className="mt-8 grid gap-6 lg:grid-cols-2">
        <div className="h-72 rounded-2xl bg-surface" />
        <div className="h-72 rounded-2xl bg-surface" />
      </div>
    </div>
  );
}

export function ReservationView({ id }: { id: string }) {
  return <RequireHub fallback={<ReservationSkeleton />}>{() => <ReservationPage id={id} />}</RequireHub>;
}

function ReservationPage({ id }: { id: string }) {
  const owned = useZeroWaitAdapter();
  const adapter = owned?.adapter ?? null;
  const fetcher = useCallback(
    async () => (adapter ? adapter.get(id) : Promise.reject(new Error("no adapter"))),
    [adapter, id],
  );
  const res = useResource<Reservation>(owned ? `${owned.scope}:reservation:${id}` : null, adapter ? fetcher : null, {
    pollMs: 15_000,
    events: [DEMO_ZERO_WAIT_EVENT],
    fallback: "Couldn't load this reservation.",
    realtime: { topic: userTopic(owned), kinds: RESERVATION_KINDS },
  });
  const { pending, run } = useMutation(owned?.scope ?? "");
  const [notice, setNotice] = useState<Notice>(null);
  const [confirmCancel, setConfirmCancel] = useState(false);
  const r = res.data;

  if (!owned || !r) {
    if (res.error) {
      const access = <AccessErrorPanel error={res.error} headingLevel={1} />;
      if (res.error.status === 401 || res.error.status === 403) return access;
      const missing = res.error.code === "unknown_reservation" || res.error.status === 404;
      return (
        <StatePanel
          tone={missing ? "neutral" : "error"}
          headingLevel={1}
          title={missing ? "This reservation isn't available" : "Couldn't load this reservation"}
          body={res.error.message}
          action={missing ? { label: "Zero-Wait", href: "/zero-wait" } : { label: "Try again", onClick: res.retry }}
        />
      );
    }
    return <ReservationSkeleton />;
  }

  const act = async (key: string, call: (requestId: string) => Promise<Reservation>, lost: string) => {
    setNotice(null);
    const result = await run(key, call);
    if (result.ok) {
      res.setData(result.value);
      return true;
    }
    if (result.error) {
      setNotice({ tone: "error", text: mutationMessage(result.error, lost) });
      if (result.error instanceof ApiError && result.error.status === 409) await res.load();
    }
    return false;
  };

  const cancel = async () => {
    const ok = await act(
      "cancel",
      (requestId) => owned.adapter.cancel(r.id, { version: r.version, requestId }),
      "Couldn't reach Quad, so we can't tell if this was cancelled. Try again.",
    );
    setConfirmCancel(false);
    if (ok) setNotice({ tone: "info", text: "Reservation cancelled. Your window was released for other students." });
  };

  const respond = (accept: boolean) =>
    act(
      accept ? "accept" : "decline",
      (requestId) => owned.adapter.respond(r.id, { accept, version: r.version, requestId }),
      "Couldn't reach Quad, so your answer may not have saved. Try again.",
    );

  const cancellable = r.status === "reserved" || r.status === "delayed";
  const day = formatCampusDay(campusDate(Date.parse(r.slot.startsAt)));

  return (
    <div>
      <Link
        href="/zero-wait"
        className="-ml-2 inline-flex h-11 items-center gap-1 rounded-lg px-2 text-[15px] text-secondary hover:text-foreground"
      >
        <ChevronLeft aria-hidden="true" className="size-4" />
        Zero-Wait
      </Link>
      <header className="mt-2">
        <p className="flex flex-wrap items-center gap-2 text-sm text-secondary">
          {r.restaurant.name} · {day}
          {owned.simulated || r.simulated ? <DemoBadge label="Simulated reservation" /> : null}
        </p>
        <h1 aria-live="polite" className="mt-1.5 text-3xl font-semibold tracking-tight sm:text-4xl">
          {RESERVATION_COPY[r.status]}
        </h1>
        {r.status !== "cancelled" ? (
          <p className="mt-1 text-[15px] text-secondary tabular-nums">
            Pickup window {slotWindow(r.slot)} · estimated arrival{" "}
            {r.delay ? formatCampusRange(r.delay.revisedArrival.from, r.delay.revisedArrival.to) : slotArrival(r.slot)}
          </p>
        ) : null}
      </header>

      {res.error ? (
        <p role="status" className="mt-5 rounded-xl bg-elevated px-4 py-3 text-[15px] text-secondary">
          Couldn&apos;t refresh. Showing the last status we loaded.
        </p>
      ) : null}

      <div className="mt-6 max-w-3xl space-y-3">
        <NoticeBanner notice={notice} onDismiss={() => setNotice(null)} />
      </div>

      {r.delay && r.status !== "cancelled" ? (
        <section
          aria-labelledby="delay-title"
          className="mt-6 max-w-3xl rounded-2xl border border-warning/50 bg-elevated p-5 sm:p-6"
        >
          <h2 id="delay-title" className="flex items-center gap-2 text-lg font-semibold tracking-tight">
            <TriangleAlert aria-hidden="true" className="size-5 text-warning" />
            Running about {r.delay.minutes} minutes late
          </h2>
          <p className="mt-1 text-[15px] text-secondary">
            {r.delay.reason} Revised estimate at {r.hub.name}:{" "}
            <span className="font-semibold text-foreground tabular-nums">
              {formatCampusRange(r.delay.revisedArrival.from, r.delay.revisedArrival.to)}
            </span>
            .
          </p>
          {r.proposedChange ? (
            <div className="mt-4 rounded-xl border border-border bg-background p-4">
              <p className="font-semibold">
                Move your pickup to {slotWindow(r.proposedChange.slot)}?
              </p>
              <p className="mt-1 text-[15px] text-secondary">
                {r.proposedChange.reason} Estimated arrival {slotArrival(r.proposedChange.slot)} at {r.hub.name}. Your hub
                stays the same. If you keep
                your window, your order may wait at the hub after it arrives.
              </p>
              <div className="mt-4 flex flex-wrap gap-2">
                <button
                  type="button"
                  disabled={pending !== null}
                  onClick={() => void respond(true)}
                  className="inline-flex h-11 items-center rounded-xl bg-foreground px-4 text-[15px] font-semibold text-background hover:bg-foreground/85 disabled:opacity-50"
                >
                  {pending === "accept" ? "Moving…" : `Move to ${slotWindow(r.proposedChange.slot)}`}
                </button>
                <button
                  type="button"
                  disabled={pending !== null}
                  onClick={() => void respond(false)}
                  className="inline-flex h-11 items-center rounded-xl border border-border-strong px-4 text-[15px] font-semibold hover:border-foreground disabled:opacity-50"
                >
                  {pending === "decline" ? "Saving…" : "Keep my window"}
                </button>
              </div>
            </div>
          ) : (
            <p className="mt-3 text-[15px]">You kept your original window. You can still cancel while it&apos;s running late.</p>
          )}
        </section>
      ) : null}

      <div className="mt-6 grid gap-6 lg:grid-cols-2 lg:items-start">
        <div className="space-y-6">
          <section aria-labelledby="hub-title" className="rounded-2xl border border-foreground p-5 sm:p-6">
            <h2 id="hub-title" className="text-sm font-medium text-secondary">
              Pick up at
            </h2>
            <p className="mt-1 flex items-start gap-2 text-2xl font-semibold tracking-tight">
              <MapPin aria-hidden="true" className="mt-1 size-5 shrink-0" />
              {r.hub.name}
            </p>
            {r.hub.location ? (
              <p className="mt-1 text-[15px] text-secondary">
                {r.hub.location}. {r.hub.access}.
              </p>
            ) : null}
            {r.pickupCode ? <PickupCode code={r.pickupCode} /> : null}
          </section>
          <Timeline reservation={r} />
          {r.status === "cancelled" ? (
            <StatePanel
              title="This pickup is cancelled"
              body="Your window was released and nothing was charged. Plan another pickup when you're ready."
              action={{ label: "Plan another pickup", href: "/zero-wait" }}
            />
          ) : cancellable ? (
            <button
              type="button"
              onClick={() => setConfirmCancel(true)}
              disabled={pending !== null}
              className="inline-flex h-11 items-center rounded-xl border border-error/60 px-4 text-[15px] font-semibold text-error hover:bg-error/5 disabled:opacity-50"
            >
              Cancel reservation
            </button>
          ) : r.status === "preparing" ? (
            <p className="text-sm text-secondary">The restaurant has started on this order, so it can&apos;t be cancelled here.</p>
          ) : null}
        </div>

        <section aria-labelledby="order-title" className="rounded-2xl border border-border p-5 sm:p-6">
          <h2 id="order-title" className="text-lg font-semibold tracking-tight">
            Your order
          </h2>
          <ul className="mt-3 space-y-1.5 text-[15px]">
            {r.lines.map((line) => (
              <li key={line.itemId} className="flex justify-between gap-4">
                <span>
                  {line.quantity} × {line.name}
                </span>
                <span className="tabular-nums">{formatRupees(line.pricePaise * line.quantity)}</span>
              </li>
            ))}
          </ul>
          <div className="mt-4 border-t border-border pt-4">
            <PriceBreakdown quote={r.totals} />
          </div>
        </section>
      </div>

      <ConfirmDialog
        open={confirmCancel}
        title="Cancel this reservation?"
        confirmLabel="Cancel reservation"
        pendingLabel="Cancelling…"
        cancelLabel="Keep reservation"
        destructive
        pending={pending === "cancel"}
        onCancel={() => setConfirmCancel(false)}
        onConfirm={() => void cancel()}
      >
        <p>
          Your {slotWindow(r.slot)} window at {r.hub.name} will be released for other students. Nothing has been charged.
        </p>
      </ConfirmDialog>
    </div>
  );
}

const STEPS: { status: ReservationStatus; title: string }[] = [
  { status: "reserved", title: "Window reserved" },
  { status: "preparing", title: "Preparing at the restaurant" },
  { status: "ready", title: "Estimated at the hub" },
  { status: "collected", title: "Collected by you" },
];

function Timeline({ reservation: r }: { reservation: Reservation }) {
  const doneCount = { reserved: 1, preparing: 1, delayed: 1, ready: 3, collected: 4, cancelled: 0 }[r.status];
  const currentIndex = r.status === "preparing" || r.status === "delayed" ? 1 : -1;
  return (
    <section aria-labelledby="timeline-title" className="rounded-2xl border border-border p-5 sm:p-6">
      <h2 id="timeline-title" className="text-lg font-semibold tracking-tight">
        Progress
      </h2>
      {r.status === "cancelled" ? (
        <p className="mt-2 text-[15px] text-secondary">
          Cancelled{r.cancelledAt ? ` at ${formatCampusClock(r.cancelledAt)}` : ""}.
        </p>
      ) : (
        <ol className="mt-4 space-y-4">
          {STEPS.map((step, i) => {
            const done = i < doneCount;
            const current = i === currentIndex;
            const late = current && r.status === "delayed";
            return (
              <li key={step.status} className="flex items-start gap-3" aria-current={current ? "step" : undefined}>
                <span
                  aria-hidden="true"
                  className={`mt-0.5 flex size-6 shrink-0 items-center justify-center rounded-full border ${
                    done ? "border-foreground bg-foreground text-background" : current ? "border-brand" : "border-border-strong"
                  }`}
                >
                  {done ? <Check className="size-3.5" strokeWidth={3} /> : current ? <span className="size-2 rounded-full bg-brand" /> : null}
                </span>
                <span>
                  <span className={`block text-[15px] ${done || current ? "font-medium" : "text-secondary"}`}>
                    {late ? "Preparing, running late" : step.title}
                  </span>
                  <span className="sr-only">{done ? "Done" : current ? "Current step" : "Not yet"}</span>
                </span>
              </li>
            );
          })}
        </ol>
      )}
    </section>
  );
}

/** The owner's private collection code. Hidden until asked, never in shared views. */
function PickupCode({ code }: { code: string }) {
  const [shown, setShown] = useState(false);
  return (
    <div className="mt-5 border-t border-border pt-4">
      <p className="text-sm text-secondary">Pickup code</p>
      <p className="mt-1 text-3xl font-semibold tracking-[0.2em] tabular-nums">{shown ? code : "••••"}</p>
      <button
        type="button"
        aria-pressed={shown}
        onClick={() => setShown((v) => !v)}
        className="mt-3 inline-flex h-11 items-center gap-2 rounded-xl border border-border-strong px-4 text-[15px] font-semibold hover:border-foreground"
      >
        {shown ? <EyeOff aria-hidden="true" className="size-4" /> : <Eye aria-hidden="true" className="size-4" />}
        {shown ? "Hide code" : "Show code"}
      </button>
      <p className="mt-2 text-sm text-secondary">Only you can see this. Show it to hub staff when you collect.</p>
    </div>
  );
}
