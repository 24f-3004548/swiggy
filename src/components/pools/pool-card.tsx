"use client";

import Link from "next/link";
import { Check, Info } from "lucide-react";
import { DemoBadge } from "@/components/demo-badge";
import type { Pool } from "@/lib/client/pool-types";
import { formatRupees } from "@/lib/demo/format";
import { Countdown } from "./countdown";
import { nextFeeLine } from "./fee-ladder";
import { ParticipantStack } from "./participant-stack";

type Props = {
  pool: Pool;
  restaurantName: string;
  hubName: string;
  simulated: boolean;
  reasons?: string[];
  blockers?: string[];
  headingLevel?: 2 | 3;
};

export const STATUS_LABEL: Record<Pool["status"], string> = {
  OPEN: "Open",
  LOCKED: "Locked",
  EXPIRED: "Expired",
  CANCELLED: "Cancelled",
};

/** Where, how many, what it costs now, what changes next and when joining closes. */
export function PoolCard({ pool, restaurantName, hubName, simulated: browserDemo, reasons, blockers, headingLevel = 3 }: Props) {
  // Seeded demo pools in account mode are simulated too, and never joinable.
  const simulated = browserDemo || pool.simulated === true;
  const Heading = headingLevel === 2 ? "h2" : "h3";
  const headingId = `pool-${pool.id}`;
  const next = nextFeeLine(pool.participants, pool.deliveryFeePaise, pool.projectedFeePaise);
  return (
    <div
      aria-labelledby={headingId}
      role="group"
      className={`relative flex h-full flex-col rounded-2xl border p-5 transition-colors hover:border-foreground ${
        pool.joined ? "border-foreground" : "border-border"
      }`}
    >
      <div className="flex items-start justify-between gap-3">
        <Heading id={headingId} className="text-lg leading-snug font-semibold tracking-tight">
          {simulated ? <span className="font-normal text-secondary">Demo · </span> : null}
          <Link href={`/pools/${pool.id}`} className="after:absolute after:inset-0">
            {restaurantName}
          </Link>
        </Heading>
        <span className="shrink-0 text-sm text-secondary">{hubName}</span>
      </div>

      <div className="mt-3 flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <div className="flex items-center gap-3">
          <ParticipantStack poolId={pool.id} participants={pool.participants} capacity={pool.capacity} joined={pool.joined} />
          <span className="text-[15px] font-semibold tabular-nums">
            {pool.participants} joined
            <span className="font-normal text-secondary"> · up to {pool.capacity}</span>
          </span>
        </div>
        {pool.status === "OPEN" ? (
          <Countdown closesAt={pool.closesAt} className="text-sm text-secondary" />
        ) : (
          <span className="text-sm font-medium">{STATUS_LABEL[pool.status]}</span>
        )}
      </div>

      <p className="mt-3 text-[15px]">
        {pool.deliveryFeePaise !== null ? (
          <>
            <span className="font-semibold tabular-nums">{formatRupees(pool.deliveryFeePaise)}</span> delivery each
            now
          </>
        ) : (
          <span className="text-secondary">No delivery estimate</span>
        )}
      </p>
      {next ? <p className="mt-0.5 text-[15px] text-secondary">{next}</p> : null}

      {pool.joined ? (
        <p className="mt-3 inline-flex items-center gap-1.5 text-sm font-medium">
          <Check aria-hidden="true" className="size-4 text-brand" strokeWidth={2.5} />
          You&apos;re in this pool
        </p>
      ) : null}

      {reasons && reasons.length > 0 ? (
        <ul aria-label="Why this matches" className="mt-3 space-y-1 border-t border-border pt-3 text-sm text-secondary">
          {reasons.map((reason) => (
            <li key={reason} className="flex gap-2">
              <Check aria-hidden="true" className="mt-0.5 size-3.5 shrink-0 text-success" strokeWidth={2.5} />
              {reason}
            </li>
          ))}
        </ul>
      ) : null}
      {blockers && blockers.length > 0 ? (
        <ul aria-label="Why this doesn't fit" className="mt-3 space-y-1 border-t border-border pt-3 text-sm text-secondary">
          {blockers.map((blocker) => (
            <li key={blocker} className="flex gap-2">
              <Info aria-hidden="true" className="mt-0.5 size-3.5 shrink-0" />
              {blocker}
            </li>
          ))}
        </ul>
      ) : null}

      <div className="mt-auto flex items-center justify-between gap-3 pt-4">
        <span aria-hidden="true" className="text-[15px] font-semibold underline underline-offset-4">
          View pool
        </span>
        {simulated ? <DemoBadge /> : null}
      </div>
    </div>
  );
}
