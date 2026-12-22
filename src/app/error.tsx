"use client";

import Link from "next/link";
import { QuadBag } from "@/components/shell/wordmark";

export default function RouteError({ reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <div role="alert" className="flex min-h-[60dvh] flex-col items-center justify-center gap-3 px-4 text-center">
      <QuadBag className="h-12 w-auto" />
      <h1 className="mt-2 text-2xl font-bold tracking-tight">Something went wrong</h1>
      <p className="max-w-sm text-[15px] text-secondary">This page couldn&apos;t load. Your cart and demo data are safe.</p>
      <div className="mt-2 flex flex-wrap justify-center gap-3">
        <button
          type="button"
          onClick={reset}
          className="inline-flex h-12 items-center rounded-xl bg-foreground px-5 text-base font-semibold text-background hover:bg-foreground/85"
        >
          Try again
        </button>
        <Link
          href="/"
          className="inline-flex h-12 items-center rounded-xl border border-border-strong px-5 text-base font-semibold hover:border-foreground"
        >
          Home
        </Link>
      </div>
    </div>
  );
}
