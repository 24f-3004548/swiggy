"use client";

import { useEffect, useId, useRef, useState } from "react";
import { Flag, ShieldCheck } from "lucide-react";
import { newRequestId, type SocialAdapter } from "@/lib/client/social-api";
import {
  REPORT_CATEGORY_LABEL,
  REPORT_DETAILS_MAX,
  type ReportCategory,
  type ReportTargetType,
} from "@/lib/client/social-types";
import { DIALOG_CLASS, PRIMARY_BUTTON, SECONDARY_BUTTON } from "./confirm-dialog";
import { errorText } from "./social-provider";

export type ReportTarget = { type: ReportTargetType; id: string; label: string };

const CATEGORIES = Object.keys(REPORT_CATEGORY_LABEL) as ReportCategory[];

const TARGET_NOUN: Record<ReportTargetType, string> = { user: "person", event: "meal", circle: "circle" };

/** Opens the report dialog. Small, visible and labelled with what it reports. */
export function ReportButton({
  target,
  onOpen,
  compact = false,
}: {
  target: ReportTarget;
  onOpen: (target: ReportTarget) => void;
  compact?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={() => onOpen(target)}
      aria-label={compact ? `Report ${target.label}` : undefined}
      className="inline-flex h-11 items-center gap-1.5 rounded-xl px-3 text-sm font-medium text-secondary transition-colors hover:bg-elevated hover:text-foreground"
    >
      <Flag aria-hidden="true" className="size-4" />
      {compact ? "Report" : `Report this ${TARGET_NOUN[target.type]}`}
    </button>
  );
}

type Props = {
  target: ReportTarget | null;
  adapter: SocialAdapter | null;
  onClose: () => void;
  /** Offered on the confirmation screen when reporting a person. */
  onBlock?: (target: ReportTarget) => void;
};

type Step = { kind: "form" } | { kind: "sending" } | { kind: "sent" };

/** Category, optional explanation, then a confirmation that reports stay private. */
export function ReportDialog({ target, adapter, onClose, onBlock }: Props) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const returnFocusRef = useRef<HTMLElement | null>(null);
  const requestIdRef = useRef<{ key: string; id: string } | null>(null);
  const sendingRef = useRef(false);
  const doneRef = useRef<HTMLHeadingElement>(null);
  const id = useId();
  const [category, setCategory] = useState<ReportCategory | null>(null);
  const [details, setDetails] = useState("");
  const [step, setStep] = useState<Step>({ kind: "form" });
  const [error, setError] = useState<string | null>(null);
  const open = target !== null;

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open && !dialog.open) {
      returnFocusRef.current = document.activeElement as HTMLElement | null;
      dialog.showModal();
    } else if (!open && dialog.open) {
      dialog.close();
    }
  }, [open]);

  // A new target starts a fresh report.
  const targetKey = target ? `${target.type}:${target.id}` : "";
  const [lastKey, setLastKey] = useState(targetKey);
  if (targetKey !== lastKey) {
    setLastKey(targetKey);
    setCategory(null);
    setDetails("");
    setStep({ kind: "form" });
    setError(null);
  }

  useEffect(() => {
    if (step.kind === "sent") doneRef.current?.focus();
  }, [step.kind]);

  const submit = async () => {
    if (!target || !adapter || sendingRef.current) return;
    if (!category) {
      setError("Choose what's wrong.");
      return;
    }
    if (category === "other" && details.trim().length === 0) {
      setError("Tell us briefly what happened.");
      return;
    }
    sendingRef.current = true;
    setError(null);
    setStep({ kind: "sending" });
    // Same target, category and text reuse the requestId, so a retry can't file twice.
    const key = `${targetKey}|${category}|${details.trim()}`;
    if (requestIdRef.current?.key !== key) requestIdRef.current = { key, id: newRequestId() };
    try {
      await adapter.report({
        targetType: target.type,
        targetId: target.id,
        category,
        details: details.trim(),
        requestId: requestIdRef.current.id,
      });
      setStep({ kind: "sent" });
    } catch (err) {
      // Keep the draft for a retry.
      setStep({ kind: "form" });
      setError(errorText(err, "Couldn't send your report. Try again."));
    } finally {
      sendingRef.current = false;
    }
  };

  const busy = step.kind === "sending";

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={`${id}-title`}
      onCancel={(event) => {
        if (busy) event.preventDefault();
      }}
      onClose={() => {
        if (open) onClose();
        returnFocusRef.current?.focus();
      }}
      className={DIALOG_CLASS}
    >
      {target && step.kind === "sent" ? (
        <div className="px-5 pt-6 pb-[max(1.25rem,env(safe-area-inset-bottom))]">
          <ShieldCheck aria-hidden="true" className="size-7 text-success" />
          <h2 id={`${id}-title`} ref={doneRef} tabIndex={-1} className="mt-3 text-xl font-semibold tracking-tight outline-none">
            Report sent
          </h2>
          <div className="mt-2 space-y-2 text-[15px] leading-relaxed text-secondary">
            <p>
              <strong className="font-semibold text-foreground">Reports are private.</strong> Only campus moderators
              can read it. {target.type === "user" ? `${target.label} won't` : "The host won't"} be told who reported.
            </p>
            <p>If you feel unsafe right now, leave and contact campus security.</p>
          </div>
          <div className="mt-6 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            {target.type === "user" && onBlock ? (
              <button type="button" onClick={() => onBlock(target)} className={SECONDARY_BUTTON}>
                Block {target.label}
              </button>
            ) : null}
            <button type="button" onClick={onClose} className={PRIMARY_BUTTON}>
              Done
            </button>
          </div>
        </div>
      ) : target ? (
        <form
          noValidate
          onSubmit={(event) => {
            event.preventDefault();
            void submit();
          }}
        >
          <div className="max-h-[70dvh] overflow-y-auto px-5 pt-6 pb-2">
            <h2 id={`${id}-title`} className="text-xl font-semibold tracking-tight">
              Report {target.label}
            </h2>
            <p className="mt-1 text-[15px] text-secondary">Reports are private and go only to campus moderators.</p>

            <fieldset className="mt-5" aria-describedby={error ? `${id}-error` : undefined}>
              <legend className="text-[15px] font-semibold">What&apos;s wrong?</legend>
              <div className="mt-2 space-y-1">
                {CATEGORIES.map((c) => (
                  <label
                    key={c}
                    className="flex min-h-11 cursor-pointer items-start gap-3 rounded-xl px-2 py-2 hover:bg-elevated has-checked:bg-surface"
                  >
                    <input
                      type="radio"
                      name={`${id}-category`}
                      value={c}
                      checked={category === c}
                      onChange={() => setCategory(c)}
                      disabled={busy}
                      className="mt-1 size-4 accent-foreground"
                    />
                    <span>
                      <span className="block text-[15px] font-medium">{REPORT_CATEGORY_LABEL[c].label}</span>
                      <span className="block text-sm text-secondary">{REPORT_CATEGORY_LABEL[c].hint}</span>
                    </span>
                  </label>
                ))}
              </div>
            </fieldset>

            <label htmlFor={`${id}-details`} className="mt-4 block text-[15px] font-semibold">
              What happened? {category === "other" ? null : <span className="font-normal text-secondary">(optional)</span>}
            </label>
            <textarea
              id={`${id}-details`}
              value={details}
              onChange={(event) => setDetails(event.target.value.slice(0, REPORT_DETAILS_MAX))}
              maxLength={REPORT_DETAILS_MAX}
              rows={4}
              disabled={busy}
              aria-describedby={`${id}-count`}
              className="mt-2 block w-full rounded-xl border border-border-strong bg-background px-3 py-2 text-[15px] focus:border-foreground focus:outline-none"
            />
            <p id={`${id}-count`} className="mt-1 text-right text-xs text-secondary tabular-nums">
              {details.length}/{REPORT_DETAILS_MAX}
            </p>

            {error ? (
              <p id={`${id}-error`} role="alert" className="mt-2 text-sm font-medium text-error">
                {error}
              </p>
            ) : null}
          </div>
          <div className="flex flex-col-reverse gap-2 px-5 pt-4 pb-[max(1.25rem,env(safe-area-inset-bottom))] sm:flex-row sm:justify-end">
            <button type="button" onClick={onClose} disabled={busy} className={SECONDARY_BUTTON}>
              Cancel
            </button>
            <button type="submit" disabled={busy || !adapter} aria-busy={busy} className={PRIMARY_BUTTON}>
              {busy ? "Sending…" : "Send report"}
            </button>
          </div>
        </form>
      ) : null}
    </dialog>
  );
}
