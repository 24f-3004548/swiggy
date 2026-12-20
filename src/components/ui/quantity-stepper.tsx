"use client";

import { Minus, Plus, Trash2 } from "lucide-react";
import { MAX_LINE_QUANTITY } from "@/lib/client/cart";

type Props = {
  itemName: string;
  quantity: number;
  disabled?: boolean;
  onChange: (quantity: number) => void;
  size?: "sm" | "md";
};

/** Add button at zero, stepper above. Each control is a 44px target. */
export function QuantityStepper({ itemName, quantity, disabled, onChange, size = "md" }: Props) {
  const height = size === "sm" ? "h-10" : "h-11";
  if (quantity === 0) {
    return (
      <button
        type="button"
        disabled={disabled}
        onClick={() => onChange(1)}
        aria-label={`Add ${itemName}`}
        className={`inline-flex ${height} min-w-11 items-center justify-center gap-1.5 rounded-xl border border-border-strong bg-background px-4 text-[15px] font-semibold transition-colors hover:border-foreground active:bg-surface disabled:cursor-not-allowed disabled:opacity-50`}
      >
        <Plus aria-hidden="true" className="size-4" strokeWidth={2.5} />
        Add
      </button>
    );
  }
  const atMax = quantity >= MAX_LINE_QUANTITY;
  return (
    <div
      role="group"
      aria-label={`${itemName} quantity`}
      className={`inline-flex ${height} items-center rounded-xl border border-foreground bg-background`}
    >
      <button
        type="button"
        disabled={disabled}
        onClick={() => onChange(quantity - 1)}
        aria-label={quantity === 1 ? `Remove ${itemName}` : `Decrease ${itemName}`}
        className="flex h-full w-11 items-center justify-center rounded-l-xl transition-colors hover:bg-elevated active:bg-surface disabled:cursor-not-allowed disabled:opacity-50"
      >
        {quantity === 1 ? (
          <Trash2 aria-hidden="true" className="size-4" />
        ) : (
          <Minus aria-hidden="true" className="size-4" strokeWidth={2.5} />
        )}
      </button>
      <output aria-live="polite" className="min-w-6 text-center text-[15px] font-semibold tabular-nums">
        {quantity}
      </output>
      <button
        type="button"
        disabled={disabled || atMax}
        onClick={() => onChange(quantity + 1)}
        aria-label={`Increase ${itemName}`}
        title={atMax ? `Up to ${MAX_LINE_QUANTITY} per item` : undefined}
        className="flex h-full w-11 items-center justify-center rounded-r-xl transition-colors hover:bg-elevated active:bg-surface disabled:cursor-not-allowed disabled:opacity-50"
      >
        <Plus aria-hidden="true" className="size-4" strokeWidth={2.5} />
      </button>
    </div>
  );
}
