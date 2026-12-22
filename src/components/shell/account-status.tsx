"use client";

import { sessionMode, useSession } from "@/components/session/session-provider";

/** One muted line under the profile row; the demo chip and menu carry the rest. */
export function AccountStatus() {
  const { state } = useSession();
  const mode = sessionMode(state);
  const detail = mode === "demo" ? "Simulated demo, nothing is charged" : mode === "account" ? "Simulated prices, nothing is charged" : null;
  return (
    <p className="px-3 text-[11.5px] leading-snug text-muted">
      Independent competition prototype
      {detail ? <span className="sr-only">. {detail}.</span> : null}
    </p>
  );
}
