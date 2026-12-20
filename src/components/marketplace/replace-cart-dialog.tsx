"use client";

import { useEffect, useRef } from "react";

type Props = {
  open: boolean;
  currentRestaurant: string;
  newRestaurant: string;
  itemCount: number;
  onCancel: () => void;
  onConfirm: () => void;
};

/** Confirms before a cart from one restaurant is replaced by an item from another. */
export function ReplaceCartDialog({ open, currentRestaurant, newRestaurant, itemCount, onCancel, onConfirm }: Props) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const returnFocusRef = useRef<HTMLElement | null>(null);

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
      aria-labelledby="replace-cart-title"
      aria-describedby="replace-cart-body"
      onClose={() => {
        if (open) onCancel();
        returnFocusRef.current?.focus();
      }}
      className="m-0 mt-auto w-full max-w-none rounded-t-2xl bg-background p-0 text-foreground sm:m-auto sm:max-w-md sm:rounded-2xl"
    >
      <div className="px-5 pt-6 pb-2">
        <h2 id="replace-cart-title" className="text-xl font-semibold tracking-tight">
          Start a new cart?
        </h2>
        <p id="replace-cart-body" className="mt-2 text-[15px] leading-relaxed text-secondary">
          Your cart has {itemCount} {itemCount === 1 ? "item" : "items"} from {currentRestaurant}. A
          cart holds one restaurant at a time, so adding from {newRestaurant} removes them.
        </p>
      </div>
      <div className="flex flex-col-reverse gap-2 px-5 pt-4 pb-[max(1.25rem,env(safe-area-inset-bottom))] sm:flex-row sm:justify-end">
        <button
          type="button"
          autoFocus
          onClick={onCancel}
          className="inline-flex h-12 items-center justify-center rounded-xl border border-border-strong px-5 text-[15px] font-semibold hover:bg-elevated active:bg-surface"
        >
          Keep current cart
        </button>
        <button
          type="button"
          onClick={onConfirm}
          className="inline-flex h-12 items-center justify-center rounded-xl bg-foreground px-5 text-[15px] font-semibold text-background hover:bg-foreground/85 active:bg-foreground/75"
        >
          Start new cart
        </button>
      </div>
    </dialog>
  );
}
