"use client";

import { useEffect, useId, useRef, type ReactNode } from "react";

type Props = {
  open: boolean;
  title: string;
  description?: ReactNode;
  onClose: () => void;
  children?: ReactNode;
  footer?: ReactNode;
};

/** Modal dialog: contains focus, closes on Escape and returns focus to the opener. */
export function OpsDialog({ open, title, description, onClose, children, footer }: Props) {
  const ref = useRef<HTMLDialogElement>(null);
  const returnFocus = useRef<HTMLElement | null>(null);
  const id = useId();

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) {
      returnFocus.current = document.activeElement as HTMLElement | null;
      dialog.showModal();
    } else if (!open && dialog.open) {
      dialog.close();
    }
  }, [open]);

  return (
    <dialog
      ref={ref}
      aria-labelledby={`${id}-title`}
      aria-describedby={description ? `${id}-body` : undefined}
      onClose={() => {
        if (open) onClose();
        returnFocus.current?.focus();
      }}
      className="m-0 mt-auto max-h-[90dvh] w-full max-w-none overflow-y-auto rounded-t-2xl bg-background p-0 text-foreground backdrop:bg-foreground/40 sm:m-auto sm:max-w-lg sm:rounded-2xl"
    >
      <div className="px-5 pt-6 pb-2">
        <h2 id={`${id}-title`} className="text-xl font-semibold tracking-tight">
          {title}
        </h2>
        {description ? (
          <div id={`${id}-body`} className="mt-2 text-[15px] leading-relaxed text-secondary">
            {description}
          </div>
        ) : null}
        {children ? <div className="mt-4">{children}</div> : null}
      </div>
      {footer ? (
        <div className="flex flex-col-reverse gap-2 px-5 pt-4 pb-[max(1.25rem,env(safe-area-inset-bottom))] sm:flex-row sm:justify-end">
          {footer}
        </div>
      ) : null}
    </dialog>
  );
}

export const buttonClass = {
  primary:
    "inline-flex h-11 items-center justify-center gap-2 rounded-xl bg-foreground px-5 text-[15px] font-semibold text-background transition-colors hover:bg-foreground/85 active:bg-foreground/75 disabled:cursor-not-allowed disabled:opacity-50",
  secondary:
    "inline-flex h-11 items-center justify-center gap-2 rounded-xl border border-border-strong px-5 text-[15px] font-semibold transition-colors hover:bg-elevated active:bg-surface disabled:cursor-not-allowed disabled:opacity-50",
  danger:
    "inline-flex h-11 items-center justify-center gap-2 rounded-xl bg-error px-5 text-[15px] font-semibold text-background transition-colors hover:bg-error/85 active:bg-error/75 disabled:cursor-not-allowed disabled:opacity-50",
  text: "inline-flex h-11 items-center gap-1.5 px-1 text-[15px] font-medium underline underline-offset-4 hover:text-secondary disabled:opacity-50",
} as const;

export const fieldClass =
  "h-11 w-full rounded-xl border border-border-strong bg-background px-3 text-[15px] focus:border-foreground aria-[invalid=true]:border-error";

type ConfirmProps = {
  open: boolean;
  title: string;
  description: ReactNode;
  confirmLabel: string;
  tone?: "default" | "danger";
  busy?: boolean;
  error?: string | null;
  onCancel: () => void;
  onConfirm: () => void;
};

/** Explicit confirmation for destructive, bulk or consequential changes. */
export function ConfirmDialog({ open, title, description, confirmLabel, tone = "default", busy, error, onCancel, onConfirm }: ConfirmProps) {
  return (
    <OpsDialog
      open={open}
      title={title}
      description={description}
      onClose={onCancel}
      footer={
        <>
          <button type="button" autoFocus onClick={onCancel} className={buttonClass.secondary}>
            Cancel
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={onConfirm}
            className={tone === "danger" ? buttonClass.danger : buttonClass.primary}
          >
            {busy ? "Saving…" : confirmLabel}
          </button>
        </>
      }
    >
      {error ? (
        <p role="alert" className="text-[15px] text-error">
          {error}
        </p>
      ) : null}
    </OpsDialog>
  );
}
