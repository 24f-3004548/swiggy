"use client";

import Link from "next/link";
import { sessionMode, useSession } from "@/components/session/session-provider";

/** Sidebar footer: which mode this browser is in, with sign-in or sign-out. */
export function AccountStatus() {
  const { state } = useSession();
  const mode = sessionMode(state);

  if (mode === "account") {
    return (
      <div className="px-3 text-[13px] leading-snug text-secondary">
        <p className="font-medium text-foreground">Signed in with a test account</p>
        <p className="mt-1">Restaurants and prices are simulated. Nothing is ordered or charged.</p>
        <Link href="/login" className="mt-2 inline-block font-medium text-foreground underline underline-offset-4">
          Account and sign out
        </Link>
      </div>
    );
  }
  if (mode === "signed-out") {
    return (
      <div className="px-3 text-[13px] leading-snug text-secondary">
        <p>Signed out.</p>
        <Link href="/login" className="mt-2 inline-block font-medium text-foreground underline underline-offset-4">
          Sign in
        </Link>
      </div>
    );
  }
  return (
    <p className="px-3 text-[13px] leading-snug text-secondary">
      Demo mode. Restaurants, pools and prices are simulated. Nothing is ordered or charged.
    </p>
  );
}
