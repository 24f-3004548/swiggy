"use client";

import { Info, TriangleAlert, X } from "lucide-react";
import { useMarketplace } from "./marketplace-provider";

/** Cart save failures and stale-version refreshes, shown near the controls that caused them. */
export function CartNotice() {
  const { notice, dismissNotice } = useMarketplace();
  if (!notice) return null;
  const Icon = notice.tone === "error" ? TriangleAlert : Info;
  return (
    <div
      role={notice.tone === "error" ? "alert" : "status"}
      className="flex items-start gap-3 rounded-xl border border-border-strong bg-elevated py-3 pr-2 pl-4 text-[15px]"
    >
      <Icon
        aria-hidden="true"
        className={`mt-0.5 size-5 shrink-0 ${notice.tone === "error" ? "text-error" : "text-secondary"}`}
      />
      <p className="flex-1 py-0.5">{notice.text}</p>
      <button
        type="button"
        onClick={dismissNotice}
        className="-my-1 flex size-9 shrink-0 items-center justify-center rounded-lg text-secondary hover:bg-surface hover:text-foreground"
      >
        <X aria-hidden="true" className="size-4" />
        <span className="sr-only">Dismiss</span>
      </button>
    </div>
  );
}
