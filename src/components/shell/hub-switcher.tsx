"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useId, useRef, useState } from "react";
import { Check, ChevronDown, MapPin, X } from "lucide-react";
import { findCampus, findHub, TISS_INSTITUTION } from "@/lib/demo/fixture";
import { campusShortName, hubLabel } from "@/lib/client/campus";
import { hubDescription } from "@/components/campus/campus-data";
import { SwitchImpactNotice, useSwitchImpact } from "@/components/campus/switch-impact";
import { usePreferences } from "@/components/use-preferences";

/**
 * Shows the active pickup hub, with a dialog to change it. The header variant
 * is the compact mobile control; the sidebar variant leads with the
 * institution ("TISS Mumbai") and the campus and hub beneath it.
 */
export function HubSwitcher({ variant = "header" }: { variant?: "header" | "sidebar" }) {
  const titleId = useId();
  const pathname = usePathname();
  const { state, setHub } = usePreferences();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  // Any other hub works as the target: it only decides whether leaving this hub has effects.
  const impact = useSwitchImpact("__other__");

  if (state.status === "loading") {
    return (
      <div aria-hidden="true" className={variant === "sidebar" ? "h-[52px] w-full rounded-xl bg-surface" : "h-10 w-36 rounded-lg bg-surface"} />
    );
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

  return (
    <>
      {variant === "sidebar" ? (
        <button
          ref={triggerRef}
          type="button"
          onClick={open}
          aria-haspopup="dialog"
          className="flex min-h-[52px] w-full min-w-0 items-center gap-2.5 rounded-xl px-3 py-1.5 text-left transition-colors hover:bg-surface active:bg-surface"
        >
          <MapPin aria-hidden="true" className="size-[18px] shrink-0 text-brand-text" />
          <span className="min-w-0 flex-1 leading-tight">
            <span className="block truncate text-[15px] font-semibold">
              {campus.institutionId === TISS_INSTITUTION.id ? TISS_INSTITUTION.name : campus.name}
            </span>
            <span className="mt-0.5 block truncate text-[13px] text-secondary">
              {campus.institutionId ? `${campusShortName(campus)} · ${hub.name}` : hub.name}
            </span>
          </span>
          <ChevronDown aria-hidden="true" className="size-4 shrink-0 text-secondary" />
          <span className="sr-only">, change pickup hub</span>
        </button>
      ) : (
        <button
          ref={triggerRef}
          type="button"
          onClick={open}
          className="flex h-11 min-w-0 items-center gap-2 rounded-lg px-2 text-left transition-colors hover:bg-surface active:bg-surface sm:px-3"
          aria-haspopup="dialog"
        >
          <MapPin aria-hidden="true" className="size-5 shrink-0 text-foreground" />
          <span className="min-w-0 leading-tight">
            <span className="block truncate text-xs text-secondary">
              {campus.institutionId ? campusShortName(campus) : "Pickup hub"}
            </span>
            <span className="block truncate text-[15px] font-semibold">{hub.name}</span>
          </span>
          <ChevronDown aria-hidden="true" className="size-4 shrink-0 text-secondary" />
          <span className="sr-only">, change pickup hub</span>
        </button>
      )}

      <dialog
        ref={dialogRef}
        aria-labelledby={titleId}
        onClose={() => triggerRef.current?.focus()}
        onClick={(event) => {
          // Clicking the backdrop (the dialog element itself) dismisses it.
          if (event.target === event.currentTarget) close();
        }}
        className="m-0 mt-auto w-full max-w-none rounded-t-2xl bg-raised p-0 text-foreground sm:m-auto sm:max-w-md sm:rounded-2xl"
      >
        <div className="flex items-start justify-between gap-4 border-b border-border px-5 pt-5 pb-4">
          <div>
            <h2 id={titleId} className="text-xl font-semibold tracking-tight">
              Change pickup hub
            </h2>
            <p className="mt-1 text-sm text-secondary">
              {campus.institutionId ? `${campusShortName(campus)} · ${campus.name}` : campus.name} · simulated
            </p>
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
                    <span className="block text-base font-semibold">{hubLabel(campus, option)}</span>
                    {option.proposed ? (
                      <span className="mt-0.5 block text-sm text-secondary">{hubDescription(option)}</span>
                    ) : (
                      <>
                        <span className="mt-0.5 block text-sm text-secondary">{option.location}</span>
                        <span className="mt-0.5 block text-sm text-secondary">{option.access}</span>
                      </>
                    )}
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

        {impact.hasConflict ? (
          <div className="px-5 pb-3">
            <SwitchImpactNotice impact={impact} />
          </div>
        ) : null}
        {saveError ? (
          <p role="alert" className="px-5 pb-2 text-sm text-error">
            {saveError}
          </p>
        ) : null}

        <div className="flex flex-wrap gap-x-5 gap-y-1 border-t border-border px-5 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
          <Link
            href="/onboarding"
            onClick={() => dialogRef.current?.close()}
            className="inline-flex min-h-11 items-center text-sm font-medium underline underline-offset-4 hover:text-secondary"
          >
            Edit campus and preferences
          </Link>
          {campus.institutionId ? (
            <Link
              href="/campus"
              onClick={() => dialogRef.current?.close()}
              className="inline-flex min-h-11 items-center text-sm font-medium underline underline-offset-4 hover:text-secondary"
            >
              Campus map
            </Link>
          ) : null}
        </div>
      </dialog>
    </>
  );
}
