"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useRef, useState } from "react";
import { Check, ChevronDown, MapPin, X } from "lucide-react";
import { findCampus, findHub } from "@/lib/demo/fixture";
import { useMarketplace } from "@/components/marketplace/marketplace-provider";
import { usePreferences } from "@/components/use-preferences";

/** Header control showing the active pickup hub, with a dialog to change it. */
export function HubSwitcher() {
  const pathname = usePathname();
  const { state, setHub } = usePreferences();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const { cart } = useMarketplace();

  if (state.status === "loading") {
    return <div aria-hidden="true" className="h-10 w-36 rounded-lg bg-surface" />;
  }
  // The onboarding form edits the hub itself; a second control there would compete with it.
  if (state.status !== "ready" || pathname.startsWith("/onboarding")) return null;

  const { campusId, hubId } = state.preferences;
  const campus = findCampus(campusId);
  const hub = findHub(campusId, hubId);
  if (!campus || !hub) return null;

  const open = () => {
    setSaveError(null);
    dialogRef.current?.showModal();
  };
  const close = () => {
    dialogRef.current?.close();
    triggerRef.current?.focus();
  };
  const choose = async (id: string) => {
    if (id === hubId) return close();
    setSaving(true);
    const result = await setHub(id);
    setSaving(false);
    if (!result.ok) return setSaveError(result.message);
    close();
  };
  const cartCount = cart.status === "ready" ? cart.itemCount : 0;

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        onClick={open}
        className="flex h-11 min-w-0 items-center gap-2 rounded-lg px-2 text-left transition-colors hover:bg-surface active:bg-surface sm:px-3"
        aria-haspopup="dialog"
      >
        <MapPin aria-hidden="true" className="size-5 shrink-0 text-foreground" />
        <span className="min-w-0 leading-tight">
          <span className="block text-xs text-secondary">Pickup hub</span>
          <span className="block truncate text-[15px] font-semibold">{hub.name}</span>
        </span>
        <ChevronDown aria-hidden="true" className="size-4 shrink-0 text-secondary" />
        <span className="sr-only">, change pickup hub</span>
      </button>

      <dialog
        ref={dialogRef}
        aria-labelledby="hub-dialog-title"
        onClose={() => triggerRef.current?.focus()}
        onClick={(event) => {
          // Clicking the backdrop (the dialog element itself) dismisses it.
          if (event.target === event.currentTarget) close();
        }}
        className="m-0 mt-auto w-full max-w-none rounded-t-2xl bg-background p-0 text-foreground sm:m-auto sm:max-w-md sm:rounded-2xl"
      >
        <div className="flex items-start justify-between gap-4 border-b border-border px-5 pt-5 pb-4">
          <div>
            <h2 id="hub-dialog-title" className="text-xl font-semibold tracking-tight">
              Change pickup hub
            </h2>
            <p className="mt-1 text-sm text-secondary">{campus.name} · simulated</p>
          </div>
          <button
            type="button"
            onClick={close}
            className="-mr-2 flex size-11 items-center justify-center rounded-lg text-secondary hover:bg-surface hover:text-foreground"
          >
            <X aria-hidden="true" className="size-5" />
            <span className="sr-only">Close</span>
          </button>
        </div>

        <ul className="px-2 py-2">
          {campus.hubs.map((option) => {
            const current = option.id === hubId;
            return (
              <li key={option.id}>
                <button
                  type="button"
                  onClick={() => void choose(option.id)}
                  disabled={saving}
                  aria-current={current ? "true" : undefined}
                  className="flex w-full items-start gap-3 rounded-xl px-3 py-3 text-left transition-colors hover:bg-elevated active:bg-surface disabled:cursor-wait disabled:opacity-60"
                >
                  <span className="min-w-0 flex-1">
                    <span className="block text-base font-semibold">{option.name}</span>
                    <span className="mt-0.5 block text-sm text-secondary">{option.location}</span>
                    <span className="mt-0.5 block text-sm text-secondary">{option.access}</span>
                  </span>
                  {current ? (
                    <span className="mt-0.5 flex items-center gap-1 text-sm font-medium">
                      <Check aria-hidden="true" className="size-4 text-brand" strokeWidth={2.5} />
                      Current
                    </span>
                  ) : null}
                </button>
              </li>
            );
          })}
        </ul>

        {cartCount > 0 ? (
          <p className="px-5 pb-2 text-sm text-secondary">
            Each hub keeps its own cart. Your {cartCount} {cartCount === 1 ? "item" : "items"} at {hub.name}{" "}
            will be here when you switch back.
          </p>
        ) : null}
        {saveError ? (
          <p role="alert" className="px-5 pb-2 text-sm text-error">
            {saveError}
          </p>
        ) : null}

        <div className="border-t border-border px-5 py-4 pb-[max(1rem,env(safe-area-inset-bottom))]">
          <Link
            href="/onboarding"
            onClick={() => dialogRef.current?.close()}
            className="text-sm font-medium underline underline-offset-4 hover:text-secondary"
          >
            Edit campus and preferences
          </Link>
        </div>
      </dialog>
    </>
  );
}
