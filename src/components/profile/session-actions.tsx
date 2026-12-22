"use client";

import { useCallback, useId, useRef, useState, type ReactNode } from "react";
import { clearDemoData, enterDemo } from "@/components/onboarding/demo-session";
import { useSession } from "@/components/session/session-provider";

type Kind = "reset" | "exit";

const COPY: Record<Kind, { title: string; body: ReactNode; confirm: string; cancel: string }> = {
  reset: {
    title: "Reset the demo?",
    body: (
      <>
        <p>
          This clears the demo carts, simulated orders, pools, plans and meetups in this browser, then starts the Quick
          Demo again at TISS Main Campus · Main Gate.
        </p>
        <p>Your appearance, language and character stay as they are.</p>
      </>
    ),
    confirm: "Reset demo",
    cancel: "Cancel",
  },
  exit: {
    title: "Exit the demo?",
    body: (
      <>
        <p>This clears the browser demo data stored on this device, including the demo campus and pickup point.</p>
        <p>Your Quad account, if you have one, isn&apos;t affected. Nothing from the demo is copied into it.</p>
      </>
    ),
    confirm: "Clear demo data and exit",
    cancel: "Stay in demo",
  },
};

/**
 * Reset demo, Exit demo and Sign out, shared by the profile menu and Settings.
 * Consequential actions ask first in a modal dialog; focus returns to `returnFocus`.
 */
export function useSessionActions(returnFocus?: () => HTMLElement | null) {
  const { signOut: endSession } = useSession();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [kind, setKind] = useState<Kind>("reset");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const id = useId();

  const open = useCallback((next: Kind) => {
    setKind(next);
    setError(null);
    dialogRef.current?.showModal();
  }, []);

  const close = () => dialogRef.current?.close();

  const confirm = () => {
    try {
      // Clears quad:demo-* and the demo campus only; theme, language and avatar
      // (PRESERVED_ON_RESET in tiss-scenario.ts) are kept.
      clearDemoData();
      // A full reload drops provider state; reset starts the Quick Demo again.
      if (kind === "reset") enterDemo("/");
      // eslint-disable-next-line @next/next/no-location-assign-relative-destination
      else window.location.assign("/login");
    } catch {
      setError("Couldn't update browser storage. Try again.");
    }
  };

  const signOut = useCallback(async () => {
    setBusy(true);
    const result = await endSession();
    setBusy(false);
    // eslint-disable-next-line @next/next/no-location-assign-relative-destination
    if (result.ok) window.location.assign("/login");
    return result;
  }, [endSession]);

  const copy = COPY[kind];
  const dialog = (
    <dialog
      ref={dialogRef}
      aria-labelledby={`${id}-title`}
      aria-describedby={`${id}-body`}
      onClose={() => returnFocus?.()?.focus()}
      onClick={(event) => {
        if (event.target === event.currentTarget) close();
      }}
      className="m-0 mt-auto w-full max-w-none rounded-t-2xl bg-raised p-0 text-foreground sm:m-auto sm:max-w-md sm:rounded-2xl"
    >
      <div className="px-5 pt-5 pb-4">
        <h2 id={`${id}-title`} className="text-xl font-semibold tracking-tight">
          {copy.title}
        </h2>
        <div id={`${id}-body`} className="mt-2 space-y-2 text-[15px] leading-relaxed text-secondary">
          {copy.body}
        </div>
        {error ? (
          <p role="alert" className="mt-3 text-sm text-error">
            {error}
          </p>
        ) : null}
      </div>
      <div className="flex flex-wrap gap-3 border-t border-border px-5 py-4 pb-[max(1rem,env(safe-area-inset-bottom))]">
        <button
          type="button"
          onClick={confirm}
          className="inline-flex h-12 flex-1 items-center justify-center rounded-xl bg-foreground px-5 text-base font-semibold whitespace-nowrap text-background hover:bg-foreground/85"
        >
          {copy.confirm}
        </button>
        <button
          type="button"
          onClick={close}
          className="inline-flex h-12 flex-1 items-center justify-center rounded-xl border border-border-strong px-5 text-base font-semibold whitespace-nowrap hover:border-foreground"
        >
          {copy.cancel}
        </button>
      </div>
    </dialog>
  );

  return {
    requestReset: () => open("reset"),
    requestExit: () => open("exit"),
    signOut,
    signingOut: busy,
    dialog,
  };
}
