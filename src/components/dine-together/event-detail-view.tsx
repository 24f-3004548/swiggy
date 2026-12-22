"use client";

import Link from "next/link";
import { useRef, useState } from "react";
import { Ban, CalendarClock, ChevronLeft, Eye, EyeOff, MapPin, ShieldCheck, UsersRound } from "lucide-react";
import { RequireHub } from "@/components/marketplace/require-hub";
import { ConfirmDialog, PRIMARY_BUTTON, SECONDARY_BUTTON } from "@/components/social/confirm-dialog";
import { formatMealTime, seatsLabel } from "@/components/social/format";
import { ReportButton, ReportDialog, type ReportTarget } from "@/components/social/report-dialog";
import { accessPanel, SocialGate, SocialHeader } from "@/components/social/social-gate";
import { errorText, SocialProvider, useSocial } from "@/components/social/social-provider";
import { useSocialResource } from "@/components/social/use-social-resource";
import { StatePanel } from "@/components/ui/state-panel";
import { ApiError } from "@/lib/client/api";
import { newRequestId } from "@/lib/client/social-api";
import {
  HOST_KIND_LABEL,
  VENUE_KIND_LABEL,
  type DineEvent,
  type OpenSeatAttendee,
  type SocialSettings,
} from "@/lib/client/social-types";

export function EventDetailSkeleton() {
  return (
    <div aria-busy="true" aria-label="Loading meal" className="motion-safe:animate-pulse">
      <div className="h-5 w-24 rounded bg-surface" />
      <div className="mt-4 h-10 w-72 max-w-full rounded-lg bg-surface" />
      <div className="mt-8 grid gap-6 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <div className="h-72 rounded-2xl bg-surface" />
        <div className="h-48 rounded-2xl bg-surface" />
      </div>
    </div>
  );
}

const backLink = (
  <Link
    href="/dine-together"
    className="mb-3 inline-flex h-11 items-center gap-1 text-[15px] font-medium text-secondary hover:text-foreground"
  >
    <ChevronLeft aria-hidden="true" className="size-4" />
    All meals
  </Link>
);

export function EventDetailView({ id }: { id: string }) {
  return (
    <SocialProvider>
      <RequireHub fallback={<EventDetailSkeleton />}>
        {() => (
          <SocialGate feature="DineTogether" headingLevel={1} skeleton={<EventDetailSkeleton />}>
            {(settings) => <EventDetail id={id} settings={settings} />}
          </SocialGate>
        )}
      </RequireHub>
    </SocialProvider>
  );
}

function EventDetail({ id, settings }: { id: string; settings: SocialSettings }) {
  const { adapter, scope } = useSocial();
  const { state, reload, set } = useSocialResource(adapter, scope, `event:${id}`, (a) => a.getEvent(id));
  const [announcement, setAnnouncement] = useState("");
  const [actionError, setActionError] = useState<string | null>(null);
  const [busy, setBusy] = useState<"join" | "leave" | "block" | null>(null);
  const [confirmLeave, setConfirmLeave] = useState(false);
  const [blockTarget, setBlockTarget] = useState<OpenSeatAttendee | null>(null);
  const [blockError, setBlockError] = useState<string | null>(null);
  const [reportTarget, setReportTarget] = useState<ReportTarget | null>(null);
  const busyRef = useRef(false);
  const requestRef = useRef<{ action: string; id: string } | null>(null);

  const requestIdFor = (action: string) => {
    if (requestRef.current?.action !== action) requestRef.current = { action, id: newRequestId() };
    return requestRef.current.id;
  };

  if (state.status === "loading") return <EventDetailSkeleton />;
  if (state.status === "error") {
    const access = accessPanel(state, "DineTogether", 1);
    if (access) return access;
    return state.code === 404 ? (
      <StatePanel
        headingLevel={1}
        title="This meal isn't available"
        body="It may be at another hub, or the host removed it."
        action={{ label: "See all meals", href: "/dine-together" }}
      />
    ) : (
      <StatePanel
        tone="error"
        headingLevel={1}
        title="Couldn't load this meal"
        body={state.message}
        action={{ label: "Try again", onClick: reload }}
        secondary={{ label: "All meals", href: "/dine-together" }}
      />
    );
  }

  const event: DineEvent = state.data.event;

  const run = async (action: "join" | "leave") => {
    if (!adapter || busyRef.current) return;
    busyRef.current = true;
    setBusy(action);
    setActionError(null);
    try {
      const requestId = requestIdFor(action);
      const result = action === "join" ? await adapter.joinEvent(event.id, { requestId }) : await adapter.leaveEvent(event.id, { requestId });
      requestRef.current = null;
      set(result);
      setConfirmLeave(false);
      setAnnouncement(action === "join" ? `You're going to ${event.title}.` : `You left ${event.title}. Your seat is free for someone else.`);
    } catch (error) {
      if (error instanceof ApiError && error.status === 409) {
        requestRef.current = null;
        setConfirmLeave(false);
        setActionError(error.message);
        reload();
      } else {
        setActionError(errorText(error, action === "join" ? "Couldn't join. Try again." : "Couldn't leave. Try again."));
        // social_disabled or a lost session: re-read so the matching panel shows.
        if (error instanceof ApiError && (error.status === 401 || error.status === 403)) reload();
      }
    } finally {
      busyRef.current = false;
      setBusy(null);
    }
  };

  const block = async (person: OpenSeatAttendee) => {
    if (!adapter || busyRef.current) return;
    busyRef.current = true;
    setBusy("block");
    setBlockError(null);
    try {
      await adapter.block({ socialId: person.socialId, requestId: requestIdFor(`block:${person.socialId}`) });
      requestRef.current = null;
      setBlockTarget(null);
      setAnnouncement(`Blocked ${person.displayName}. They won't appear in your meals or Open Seat lists.`);
      reload();
    } catch (error) {
      setBlockError(errorText(error, "Couldn't block. Try again."));
    } finally {
      busyRef.current = false;
      setBusy(null);
    }
  };

  const visible = settings.discoverable && settings.openSeatVisible;
  const ended = event.status === "ended";
  // Neither cancelled nor ended meals take joins or leaves.
  const cancelled = event.status === "cancelled" || ended;
  const attendees = event.openSeat?.attendees ?? [];

  return (
    <div className="space-y-8 pb-10">
      <SocialHeader
        back={backLink}
        title={event.title}
        intro={
          <>
            {HOST_KIND_LABEL[event.host.kind]} · {event.host.displayName}
          </>
        }
      />

      <p role="status" aria-live="polite" className="sr-only">
        {announcement}
      </p>

      <div className="grid gap-8 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <div className="min-w-0 space-y-8">
          <section aria-labelledby="meal-about">
            <h2 id="meal-about" className="sr-only">
              About this meal
            </h2>
            <p className="text-[17px] leading-relaxed">{event.description}</p>
            <dl className="mt-5 grid gap-4 sm:grid-cols-2">
              <div className="flex gap-3">
                <MapPin aria-hidden="true" className="mt-0.5 size-5 shrink-0 text-secondary" />
                <div>
                  <dt className="text-sm text-secondary">Public venue</dt>
                  <dd className="text-[15px] font-medium">{event.venue.name}</dd>
                  <dd className="text-sm text-secondary">
                    {VENUE_KIND_LABEL[event.venue.kind]}, {event.venue.area}
                  </dd>
                </div>
              </div>
              <div className="flex gap-3">
                <CalendarClock aria-hidden="true" className="mt-0.5 size-5 shrink-0 text-secondary" />
                <div>
                  <dt className="text-sm text-secondary">When</dt>
                  <dd className={`text-[15px] font-medium ${cancelled ? "line-through decoration-secondary" : ""}`}>
                    {formatMealTime(event.startsAt, event.endsAt)}
                  </dd>
                  <dd className="text-sm text-secondary">Set by the host</dd>
                </div>
              </div>
              <div className="flex gap-3">
                <UsersRound aria-hidden="true" className="mt-0.5 size-5 shrink-0 text-secondary" />
                <div>
                  <dt className="text-sm text-secondary">Seats</dt>
                  <dd className="text-[15px] font-medium tabular-nums">
                    {ended ? "Ended" : cancelled ? "Cancelled" : event.status === "full" ? `Full · ${event.capacity} seats` : `${seatsLabel(event.seatsLeft)} of ${event.capacity}`}
                  </dd>
                </div>
              </div>
            </dl>
          </section>

          {event.openSeat ? (
            <section aria-labelledby="open-seat" className="rounded-2xl border border-border p-5">
              <h2 id="open-seat" className="text-xl font-semibold tracking-tight">
                Open Seat
              </h2>
              <p className="mt-1 text-[15px] text-secondary">
                Students going who are happy to share a table. Only people who turned on Open Seat are listed.
              </p>
              {attendees.length === 0 ? (
                <p className="mt-4 text-[15px] text-secondary">No one has opted into Open Seat for this meal yet.</p>
              ) : (
                <ul aria-label="Open Seat attendees" className="mt-4 divide-y divide-border">
                  {attendees.map((person) => (
                    <li key={person.socialId} className="flex flex-wrap items-center justify-between gap-2 py-2">
                      <span className="text-[15px] font-medium">{person.displayName}</span>
                      <span className="flex items-center gap-1">
                        <ReportButton compact target={{ type: "user", id: person.socialId, label: person.displayName }} onOpen={setReportTarget} />
                        <button
                          type="button"
                          onClick={() => {
                            setBlockError(null);
                            setBlockTarget(person);
                          }}
                          aria-label={`Block ${person.displayName}`}
                          className="inline-flex h-11 items-center gap-1.5 rounded-xl px-3 text-sm font-medium text-secondary transition-colors hover:bg-elevated hover:text-foreground"
                        >
                          <Ban aria-hidden="true" className="size-4" />
                          Block
                        </button>
                      </span>
                    </li>
                  ))}
                </ul>
              )}
              <p className="mt-4 flex items-start gap-2 text-sm text-secondary">
                {visible ? (
                  <Eye aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
                ) : (
                  <EyeOff aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
                )}
                <span>
                  {visible
                    ? "You appear here as your first name and initial when you join."
                    : "You're not shown on Open Seat."}{" "}
                  <Link href="/settings/social" className="inline-flex min-h-11 items-center font-medium text-foreground underline underline-offset-4 sm:min-h-0">
                    {visible ? "Hide me" : "Change"}
                  </Link>
                </span>
              </p>
            </section>
          ) : null}
        </div>

        <aside aria-labelledby="meal-action" className="h-fit rounded-2xl border border-border p-5 lg:sticky lg:top-24">
          <h2 id="meal-action" className="text-lg font-semibold">
            {ended
              ? "This meal has ended"
              : cancelled
              ? "Cancelled by host"
              : event.joined
                ? "You're going"
                : event.status === "full"
                  ? "This meal is full"
                  : seatsLabel(event.seatsLeft)}
          </h2>
          <p className="mt-1 text-[15px] text-secondary">
            {ended
              ? "Look for another meal near your hub."
              : cancelled
              ? "The host cancelled this meal. Nothing else changes for you."
              : event.joined
                ? "Plans change. Leaving frees your seat for someone else."
                : event.status === "full"
                  ? "Seats sometimes open up when someone leaves."
                  : "Everyone pays for their own food. Joining doesn't place an order."}
          </p>

          {actionError && !confirmLeave ? (
            <p role="alert" className="mt-3 text-sm font-medium text-error">
              {actionError}
            </p>
          ) : null}

          <div className="mt-4 flex flex-col gap-2">
            {!cancelled && event.joined ? (
              <button
                type="button"
                onClick={() => {
                  setActionError(null);
                  setConfirmLeave(true);
                }}
                className={SECONDARY_BUTTON}
              >
                Leave meal
              </button>
            ) : null}
            {!cancelled && !event.joined && event.status === "upcoming" ? (
              <button
                type="button"
                onClick={() => void run("join")}
                disabled={busy !== null}
                aria-busy={busy === "join"}
                className={PRIMARY_BUTTON}
              >
                {busy === "join" ? "Joining…" : "Join meal"}
              </button>
            ) : null}
            {!cancelled && !event.joined && event.status === "full" ? (
              <button type="button" disabled className={PRIMARY_BUTTON} aria-describedby="meal-action">
                No seats left
              </button>
            ) : null}
            <Link href="/dine-together" className={SECONDARY_BUTTON}>
              {cancelled || event.status === "full" ? "Find another meal" : "Back to meals"}
            </Link>
          </div>

          <div className="mt-5 border-t border-border pt-4">
            <p className="flex items-start gap-2 text-sm text-secondary">
              <ShieldCheck aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
              Public venue. Never share your room number or exact location.
            </p>
            <div className="mt-2">
              <ReportButton target={{ type: "event", id: event.id, label: event.title }} onOpen={setReportTarget} />
            </div>
          </div>
        </aside>
      </div>

      <ConfirmDialog
        open={confirmLeave}
        title="Leave this meal?"
        body={<>Your seat at {event.venue.name} goes back to other students. You can join again if seats are still free.</>}
        confirmLabel="Leave meal"
        cancelLabel="Stay"
        destructive
        busy={busy === "leave"}
        error={confirmLeave ? actionError : null}
        onCancel={() => setConfirmLeave(false)}
        onConfirm={() => void run("leave")}
      />

      <ConfirmDialog
        open={blockTarget !== null}
        title={blockTarget ? `Block ${blockTarget.displayName}?` : "Block"}
        body="They won't appear in your meals or Open Seat lists, and you won't appear in theirs. They aren't told. You can unblock in Privacy and safety."
        confirmLabel="Block"
        destructive
        busy={busy === "block"}
        error={blockError}
        onCancel={() => setBlockTarget(null)}
        onConfirm={() => blockTarget && void block(blockTarget)}
      />

      <ReportDialog
        target={reportTarget}
        adapter={adapter}
        onClose={() => setReportTarget(null)}
        onBlock={(target) => {
          setReportTarget(null);
          const person = attendees.find((a) => a.socialId === target.id);
          if (person) setBlockTarget(person);
        }}
      />
    </div>
  );
}
