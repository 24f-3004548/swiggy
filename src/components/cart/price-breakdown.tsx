import type { Quote } from "@/lib/pricing";
import { formatRupees } from "@/lib/demo/format";

type Props = { quote: Quote; stale?: boolean };

function Row({ label, value, strong }: { label: string; value: string; strong?: boolean }) {
  return (
    <div className={`flex items-baseline justify-between gap-4 ${strong ? "text-foreground" : "text-secondary"}`}>
      <dt className={strong ? "font-semibold" : undefined}>{label}</dt>
      <dd className={`tabular-nums ${strong ? "text-lg font-semibold" : "text-foreground"}`}>{value}</dd>
    </div>
  );
}

/** Estimate rows from a Quote. Never recomputes; the quote is the single source. */
export function PriceBreakdown({ quote, stale }: Props) {
  return (
    <div aria-busy={stale || undefined}>
      <dl className={`space-y-2 text-[15px] transition-opacity ${stale ? "opacity-60" : ""}`}>
        <Row label="Items" value={formatRupees(quote.subtotalPaise)} />
        {quote.discountPaise > 0 ? (
          <Row label="Discount" value={`−${formatRupees(quote.discountPaise)}`} />
        ) : null}
        <Row label="Packaging" value={formatRupees(quote.packagingPaise)} />
        <Row label="Tax" value={formatRupees(quote.taxPaise)} />
        <Row label="Delivery, solo" value={formatRupees(quote.deliveryFeePaise)} />
        <div className="border-t border-border pt-3">
          <Row label="Estimated total" value={formatRupees(quote.totalPaise)} strong />
        </div>
      </dl>
      <p aria-live="polite" className="mt-2 min-h-5 text-sm text-secondary">
        {stale ? "Updating estimate…" : null}
      </p>
    </div>
  );
}
