"use client";

import { useEffect, useId, useRef, type ReactNode } from "react";

type Props = {
  open: boolean;
  title: string;
  body: ReactNode;
  confirmLabel: string;
  cancelLabel?: string;
  /** Destructive actions use the error colour, with text carrying the meaning. */
  destructive?: boolean;
  busy?: boolean;
  error?: string | null;
  onCancel: () => void;
  onConfirm: () => void;
};

export const DIALOG_CLASS =
  "m-0 mt-auto w-full max-w-none rounded-t-2xl bg-raised p-0 text-foreground backdrop:bg-(--color-scrim) sm:m-auto sm:max-w-md sm:rounded-2xl";

export const PRIMARY_BUTTON =
  "inline-flex h-12 items-center justify-center gap-2 rounded-xl bg-foreground px-5 text-[15px] font-semibold text-background transition-colors hover:bg-foreground/85 active:bg-foreground/75 disabled:cursor-not-allowed disabled:opacity-60";
export const SECONDARY_BUTTON =
  "inline-flex h-12 items-center justify-center gap-2 rounded-xl border border-border-strong px-5 text-[15px] font-semibold transition-colors hover:bg-elevated active:bg-surface disabled:cursor-not-allowed disabled:opacity-60";
export const DESTRUCTIVE_BUTTON =
  "inline-flex h-12 items-center justify-center gap-2 rounded-xl bg-error px-5 text-[15px] font-semibold text-white dark:text-[#141414] transition-colors hover:bg-error/90 active:bg-error/80 disabled:cursor-not-allowed disabled:opacity-60";

/** Modal confirmation for consequential actions. Focus returns to the opener on close. */
export function ConfirmDialog({
  open,
  title,
  body,
  confirmLabel,
  cancelLabel = "Cancel",
  destructive = false,
  busy = false,
  error = null,
  onCancel,
  onConfirm,
}: Props) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const returnFocusRef = useRef<HTMLElement | null>(null);
  const id = useId();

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

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={`${id}-title`}
      aria-describedby={`${id}-body`}
      onCancel={(event) => {
        if (busy) event.preventDefault();
      }}
      onClose={() => {
        if (open) onCancel();
        returnFocusRef.current?.focus();
      }}
      className={DIALOG_CLASS}
    >
      <div className="px-5 pt-6 pb-2">
        <h2 id={`${id}-title`} className="text-xl font-semibold tracking-tight">
          {title}
        </h2>
        <div id={`${id}-body`} className="mt-2 text-[15px] leading-relaxed text-secondary">
          {body}
        </div>
        {error ? (
          <p role="alert" className="mt-3 text-sm font-medium text-error">
            {error}
          </p>
        ) : null}
      </div>
      <div className="flex flex-col-reverse gap-2 px-5 pt-4 pb-[max(1.25rem,env(safe-area-inset-bottom))] sm:flex-row sm:justify-end">
        <button type="button" autoFocus onClick={onCancel} disabled={busy} className={SECONDARY_BUTTON}>
          {cancelLabel}
        </button>
        <button
          type="button"
          onClick={onConfirm}
          disabled={busy}
          aria-busy={busy}
          className={destructive ? DESTRUCTIVE_BUTTON : PRIMARY_BUTTON}
        >
          {busy ? "Working…" : confirmLabel}
        </button>
      </div>
    </dialog>
  );
}
