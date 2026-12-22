"use client";

import Link from "next/link";
import { CalendarClock, Check, MapPin, UsersRound } from "lucide-react";
import { formatMealTime, seatsLabel } from "@/components/social/format";
import { HOST_KIND_LABEL, VENUE_KIND_LABEL, type DineEvent } from "@/lib/client/social-types";

export function EventStatus({ event }: { event: DineEvent }) {
  if (event.status === "ended") return <span className="font-medium text-secondary">Ended</span>;
  if (event.status === "cancelled") return <span className="font-medium text-error">Cancelled by host</span>;
  if (event.status === "full") return <span className="font-medium">Full</span>;
  return <span className="font-medium tabular-nums">{seatsLabel(event.seatsLeft)}</span>;
}

/** Public venue, host type, time and seats. Details and joining live on the meal page. */
export function EventCard({ event }: { event: DineEvent }) {
  const headingId = `meal-${event.id}`;
  return (
    <article
      aria-labelledby={headingId}
      className={`relative flex h-full flex-col rounded-2xl border p-5 transition-colors hover:border-foreground ${
        event.joined && event.status !== "cancelled" ? "border-foreground" : "border-border"
      } ${event.status === "cancelled" ? "bg-elevated" : ""}`}
    >
      <p className="text-sm text-secondary">
        {HOST_KIND_LABEL[event.host.kind]} · {event.host.displayName}
      </p>
      <h3 id={headingId} className="mt-1 text-lg leading-snug font-semibold tracking-tight">
        <Link href={`/dine-together/${encodeURIComponent(event.id)}`} className="after:absolute after:inset-0">
          {event.title}
        </Link>
      </h3>
      <ul className="mt-3 space-y-1.5 text-[15px]">
        <li className="flex gap-2">
          <MapPin aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-secondary" />
          <span>
            {event.venue.name}
            <span className="text-secondary">
              {" "}
              · {VENUE_KIND_LABEL[event.venue.kind]}, {event.venue.area}
            </span>
          </span>
        </li>
        <li className="flex gap-2">
          <CalendarClock aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-secondary" />
          <span className={event.status === "cancelled" ? "line-through decoration-secondary" : undefined}>
            {formatMealTime(event.startsAt, event.endsAt)}
          </span>
        </li>
        <li className="flex gap-2">
          <UsersRound aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-secondary" />
          <EventStatus event={event} />
        </li>
      </ul>
      <div className="mt-auto flex items-center justify-between gap-3 pt-4">
        {event.joined && event.status !== "cancelled" ? (
          <span className="inline-flex items-center gap-1.5 text-sm font-medium">
            <Check aria-hidden="true" className="size-4 text-brand" strokeWidth={2.5} />
            You&apos;re going
          </span>
        ) : (
          <span aria-hidden="true" className="text-[15px] font-semibold underline underline-offset-4">
            View meal
          </span>
        )}
      </div>
    </article>
  );
}
