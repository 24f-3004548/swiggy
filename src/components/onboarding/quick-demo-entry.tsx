"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { ArrowRight, MapPin } from "lucide-react";
import { Mascot } from "@/components/mascots/mascot";
import { SwiggyStatusChip } from "@/components/swiggy/swiggy-connection";
import { useSwiggy } from "@/components/swiggy/use-swiggy";
import { FoodVisual } from "@/components/ui/food-visual";
import { startQuickDemo } from "./demo-session";

/**
 * The entry screen's Quick Demo: one primary action, an Enter shortcut and a
 * few quiet alternatives. Used on /login and on a first visit to Home.
 */

const INTERACTIVE = "input, textarea, select, button, a[href], summary, [contenteditable]:not([contenteditable='false']), [role='textbox'], [role='combobox']";

/** Enter starts the demo unless the student is typing, on a control, or a dialog is open. */
export function shouldStartFromKey(event: KeyboardEvent): boolean {
  if (event.key !== "Enter" || event.defaultPrevented || event.repeat || event.isComposing) return false;
  if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return false;
  const targets = [event.target, document.activeElement];
  for (const target of targets) {
    if (target instanceof Element && target.closest(INTERACTIVE)) return false;
    if (target instanceof HTMLElement && target.isContentEditable) return false;
  }
  if (document.querySelector("dialog[open], [role='dialog']:not([hidden]), [role='alertdialog'], [aria-modal='true']")) return false;
  return true;
}

function useCapabilitySwiggy(): boolean {
  const [available, setAvailable] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    fetch("/api/capabilities", { signal: controller.signal, headers: { accept: "application/json" } })
      .then((r) => (r.ok ? r.json() : null))
      .then((data: { providers?: { swiggy?: string } } | null) => {
        const swiggy = data?.providers?.swiggy;
        setAvailable(typeof swiggy === "string" && swiggy !== "unavailable" && swiggy !== "unconfigured");
      })
      .catch(() => {});
    return () => controller.abort();
  }, []);
  return available;
}

const COLLAGE = [
  { id: "chicken-dum-biryani", hints: ["Chicken Dum Biryani"] },
  { id: "chicken-tandoori-momos", hints: ["Momos"] },
  { id: "masala-chai", hints: ["Masala Chai"] },
];

type Props = {
  /** Heading level 1 on its own page. */
  headingLevel?: 1 | 2;
  /** Where "Sign in" goes; omit to hide it (e.g. when the form is on the same page). */
  signInHref?: string | null;
  /** Rendered under the actions, e.g. a notice about the account service. */
  notice?: ReactNode;
};

export function QuickDemoEntry({ headingLevel = 1, signInHref = "/login#sign-in", notice }: Props) {
  const [failed, setFailed] = useState(false);
  const [starting, setStarting] = useState(false);
  const swiggyAvailable = useCapabilitySwiggy();
  const swiggy = useSwiggy();
  const startedRef = useRef(false);

  const start = useCallback(() => {
    // One start per page: Enter and a click never fire it twice.
    if (startedRef.current) return;
    startedRef.current = true;
    setStarting(true);
    try {
      startQuickDemo();
    } catch {
      startedRef.current = false;
      setStarting(false);
      setFailed(true);
    }
  }, []);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (!shouldStartFromKey(event)) return;
      event.preventDefault();
      start();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [start]);

  const Heading = headingLevel === 1 ? "h1" : "h2";

  return (
    <section aria-labelledby="quick-demo-title" className="grid items-center gap-8 md:grid-cols-[minmax(0,1fr)_minmax(0,1.05fr)] md:gap-10">
      <div className="order-2 md:order-1">
        <p className="inline-flex items-center gap-1.5 text-sm font-medium text-secondary">
          <MapPin aria-hidden="true" className="size-4 text-brand-text" />
          TISS Mumbai · Main Campus · Main Gate
        </p>
        <Heading id="quick-demo-title" className="mt-2 text-4xl leading-[1.05] font-semibold tracking-tight text-balance sm:text-5xl">
          What’s cooking at TISS?
        </Heading>
        <p className="mt-3 max-w-md text-[17px] leading-relaxed text-secondary">
          Eight campus kitchens, meals under ₹150 and pools with students at your gate.
        </p>

        <div className="mt-7 flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={start}
            aria-keyshortcuts="Enter"
            aria-busy={starting || undefined}
            className="inline-flex h-14 items-center gap-3 rounded-2xl bg-brand pr-3 pl-6 text-lg font-semibold text-[#141414] transition-[filter] hover:brightness-105 active:brightness-95"
          >
            {starting ? "Opening…" : "Start Quick Demo"}
            <kbd
              aria-hidden="true"
              className="inline-flex h-8 items-center gap-1 rounded-lg border border-[#141414]/25 bg-[#141414]/10 px-2 font-sans text-[13px] font-semibold"
            >
              Enter ↵
            </kbd>
          </button>
        </div>
        {failed ? (
          <p role="alert" className="mt-2 text-sm text-error">
            Allow browser storage to use the demo.
          </p>
        ) : null}
        <p className="mt-3 text-sm text-secondary">
          <span className="rounded-md border border-border-strong px-1.5 py-0.5 text-xs font-medium">Demo</span> No sign-in.
          Restaurants, prices and pools are simulated.
        </p>

        <nav aria-label="Other ways in" className="mt-6 flex flex-wrap items-center gap-x-5 gap-y-1 text-[15px]">
          {signInHref ? (
            <Link href={signInHref} className="inline-flex min-h-11 items-center font-medium underline underline-offset-4 hover:text-secondary">
              Sign in
            </Link>
          ) : null}
          <Link href="/onboarding" className="inline-flex min-h-11 items-center gap-1 font-medium underline underline-offset-4 hover:text-secondary">
            Set up campus manually
            <ArrowRight aria-hidden="true" className="size-4" />
          </Link>
          {swiggyAvailable ? <SwiggyStatusChip swiggy={swiggy} /> : null}
        </nav>
        {notice ? <div className="mt-5">{notice}</div> : null}
      </div>

      <div aria-hidden="true" className="relative order-1 md:order-2">
        <div className="grid grid-cols-[1.35fr_1fr] grid-rows-2 gap-2 sm:gap-3">
          <FoodVisual id={COLLAGE[0].id} hints={COLLAGE[0].hints} size="lg" priority className="row-span-2 h-full min-h-48 rounded-2xl sm:min-h-72" />
          <FoodVisual id={COLLAGE[1].id} hints={COLLAGE[1].hints} size="md" priority className="aspect-[4/3] rounded-2xl" />
          <FoodVisual id={COLLAGE[2].id} hints={COLLAGE[2].hints} size="md" className="aspect-[4/3] rounded-2xl" />
        </div>
        {/* Momo waves once from a reserved box, so nothing shifts when it loads. */}
        <div className="absolute -bottom-5 -left-2 size-24 overflow-hidden rounded-full bg-raised ring-4 ring-background sm:-bottom-6 sm:-left-6">
          <Mascot character="momo" mood="wave" size={96} />
        </div>
      </div>
    </section>
  );
}
