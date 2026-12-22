"use client";

import { useEffect, useId, useRef, type ReactNode } from "react";
import { Info, TriangleAlert, X } from "lucide-react";
import { StatePanel } from "@/components/ui/state-panel";

type Props = {
  open: boolean;
  title: string;
  children: ReactNode;
  confirmLabel: string;
  cancelLabel: string;
  pendingLabel?: string;
  pending?: boolean;
  destructive?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
};

/**
 * Modal confirmation for consequential actions. Focus starts on the safe
 * choice and returns to the opener when the dialog closes.
 */
export function ConfirmDialog({
  open,
  title,
  children,
  confirmLabel,
  cancelLabel,
  pendingLabel,
  pending = false,
  destructive = false,
  onConfirm,
  onCancel,
}: Props) {
  const id = useId();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const returnFocus = useRef<HTMLElement | null>(null);

  useEffect(() => {
    const dialog = dialogRef.current;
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
      ref={dialogRef}
      aria-labelledby={`${id}-title`}
      aria-describedby={`${id}-body`}
      onCancel={(event) => {
        // Escape is a cancel, but not while the request is in flight.
        if (pending) event.preventDefault();
      }}
      onClose={() => {
        if (open) onCancel();
        returnFocus.current?.focus();
      }}
      className="m-0 mt-auto w-full max-w-none rounded-t-2xl bg-background p-0 text-foreground backdrop:bg-foreground/40 sm:m-auto sm:max-w-md sm:rounded-2xl"
    >
      <div className="px-5 pt-6 pb-2">
        <h2 id={`${id}-title`} className="text-xl font-semibold tracking-tight">
          {title}
        </h2>
        <div id={`${id}-body`} className="mt-2 space-y-3 text-[15px] leading-relaxed text-secondary">
          {children}
        </div>
      </div>
      <div className="flex flex-col-reverse gap-2 px-5 pt-4 pb-[max(1.25rem,env(safe-area-inset-bottom))] sm:flex-row sm:justify-end">
        <button
          type="button"
          autoFocus
          disabled={pending}
          onClick={onCancel}
          className="inline-flex h-12 items-center justify-center rounded-xl border border-border-strong px-5 text-[15px] font-semibold hover:bg-elevated active:bg-surface disabled:opacity-50"
        >
          {cancelLabel}
        </button>
        <button
          type="button"
          disabled={pending}
          onClick={onConfirm}
          className={`inline-flex h-12 items-center justify-center rounded-xl px-5 text-[15px] font-semibold text-background disabled:opacity-60 ${
            destructive ? "bg-error hover:bg-error/90" : "bg-foreground hover:bg-foreground/85 active:bg-foreground/75"
          }`}
        >
          {pending ? (pendingLabel ?? "Working…") : confirmLabel}
        </button>
      </div>
    </dialog>
  );
}

export type Notice = { tone: "info" | "error"; text: string } | null;

export function NoticeBanner({ notice, onDismiss }: { notice: Notice; onDismiss?: () => void }) {
  if (!notice) return null;
  return (
    <div
      role={notice.tone === "error" ? "alert" : "status"}
      className="flex items-start gap-3 rounded-xl border border-border-strong bg-elevated py-2 pr-1 pl-4 text-[15px]"
    >
      {notice.tone === "error" ? (
        <TriangleAlert aria-hidden="true" className="mt-2.5 size-5 shrink-0 text-error" />
      ) : (
        <Info aria-hidden="true" className="mt-2.5 size-5 shrink-0 text-secondary" />
      )}
      <p className="flex-1 py-2">{notice.text}</p>
      {onDismiss ? (
        <button
          type="button"
          onClick={onDismiss}
          className="flex size-11 shrink-0 items-center justify-center rounded-lg text-secondary hover:bg-surface hover:text-foreground"
        >
          <X aria-hidden="true" className="size-4" />
          <span className="sr-only">Dismiss</span>
        </button>
      ) : null}
    </div>
  );
}

/**
 * Session and permission failures in account mode: 401 asks to sign in, 403
 * explains the access issue. Returns null for other errors.
 */
export function AccessErrorPanel({ error, headingLevel = 2 }: { error: { status: number }; headingLevel?: 1 | 2 }) {
  if (error.status === 401) {
    return (
      <StatePanel
        headingLevel={headingLevel}
        title="Sign in to continue"
        body="Your session ended. Sign in again to see your scheduled pickups and routines."
        action={{ label: "Sign in", href: "/login" }}
      />
    );
  }
  if (error.status === 403) {
    return (
      <StatePanel
        headingLevel={headingLevel}
        title="You don't have access to this"
        body="This belongs to another account or isn't available for your campus."
        action={{ label: "Go home", href: "/" }}
      />
    );
  }
  return null;
}
