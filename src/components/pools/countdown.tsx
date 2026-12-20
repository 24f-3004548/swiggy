"use client";

import { usePools } from "./pools-provider";
import { useNow } from "./use-now";

/** Milliseconds until `closesAt` on the server's clock. Null before hydration. */
export function useRemaining(closesAt: string): number | null {
  const now = useNow();
  const { serverNow } = usePools();
  if (now === null) return null;
  return Math.max(0, Date.parse(closesAt) - serverNow(now));
}

export function formatRemaining(ms: number) {
  const total = Math.ceil(ms / 1000);
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const seconds = total % 60;
  const mm = String(minutes).padStart(hours ? 2 : 2, "0");
  const ss = String(seconds).padStart(2, "0");
  return hours ? `${hours}:${mm}:${ss}` : `${mm}:${ss}`;
}

export function closingClock(closesAt: string) {
  return new Intl.DateTimeFormat("en-IN", { hour: "numeric", minute: "2-digit" }).format(new Date(closesAt));
}

/**
 * Derived from the actual closing time. Not announced every second; the
 * accessible label states the closing clock time instead.
 */
export function Countdown({ closesAt, className = "" }: { closesAt: string; className?: string }) {
  const remaining = useRemaining(closesAt);
  const clock = closingClock(closesAt);
  if (remaining === null) {
    return <span className={className}>Closes at {clock}</span>;
  }
  if (remaining === 0) return <span className={className}>Joining closed</span>;
  return (
    <span className={className}>
      <span aria-hidden="true">
        Closes in <span className="tabular-nums">{formatRemaining(remaining)}</span>
      </span>
      <span className="sr-only">Joining closes at {clock}</span>
    </span>
  );
}
