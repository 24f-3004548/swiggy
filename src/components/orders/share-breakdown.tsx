import type { Share, SplitMode } from "@/lib/client/order-types";
import { formatRupees } from "@/lib/demo/format";

type Props = {
  share: Share;
  splitMode: SplitMode;
  participants: number;
  orderTotalPaise?: number;
  discountLabel?: string | null;
  stale?: boolean;
};

function Row({ label, value, sub, strong }: { label: string; value: string; sub?: string; strong?: boolean }) {
  return (
    <div className="flex items-baseline justify-between gap-4">
      <dt className={strong ? "font-semibold" : "text-secondary"}>
        {label}
        {sub ? <span className="block text-xs text-secondary">{sub}</span> : null}
      </dt>
      <dd className={`shrink-0 whitespace-nowrap tabular-nums ${strong ? "text-lg font-semibold" : ""}`}>{value}</dd>
    </div>
  );
}

/**
 * One student's allocation in aligned rows. Amounts come from the server's
 * quote (or B's AutoSplit in the demo); nothing is recomputed here.
 */
export function ShareBreakdown({ share, splitMode, participants, orderTotalPaise, discountLabel, stale }: Props) {
  const own = share.lines.filter((l) => l.kind === "OWN");
  const shared = share.lines.filter((l) => l.kind === "SHARED");
  return (
    <div aria-busy={stale || undefined} className={stale ? "opacity-60 transition-opacity" : "transition-opacity"}>
      {own.length + shared.length > 0 ? (
        <ul aria-label="Your dishes" className="space-y-1.5 border-b border-border pb-3 text-[15px]">
          {own.map((l) => (
            <li key={`own-${l.itemId}`} className="flex justify-between gap-3">
              <span>
                {l.quantity} × {l.name}
              </span>
              <span className="tabular-nums text-secondary">{formatRupees(l.amountPaise)}</span>
            </li>
          ))}
          {shared.map((l) => (
            <li key={`shared-${l.itemId}`} className="flex justify-between gap-3">
              <span>
                {l.name}
                <span className="text-secondary">
                  {" "}
                  · shared, {l.portions} of {l.totalPortions} {l.totalPortions === 1 ? "portion" : "portions"}
                </span>
              </span>
              <span className="tabular-nums text-secondary">{formatRupees(l.amountPaise)}</span>
            </li>
          ))}
        </ul>
      ) : null}
      <dl className="mt-3 space-y-2 text-[15px]">
        {splitMode === "EQUAL" ? (
          <Row label="Food" value={formatRupees(share.itemsPaise + share.sharedPaise)} sub="Equal part of the whole order" />
        ) : (
          <>
            <Row label="Your items" value={formatRupees(share.itemsPaise)} />
            {share.sharedPaise > 0 ? <Row label="Shared portions" value={formatRupees(share.sharedPaise)} /> : null}
          </>
        )}
        {share.discountPaise > 0 ? (
          <Row label="Discount" sub={discountLabel ?? undefined} value={`−${formatRupees(share.discountPaise)}`} />
        ) : null}
        <Row label="Packaging" value={formatRupees(share.packagingPaise)} />
        <Row label="Tax" value={formatRupees(share.taxPaise)} />
        <Row
          label="Delivery"
          sub={`Your part of one trip for ${participants} ${participants === 1 ? "student" : "students"}`}
          value={formatRupees(share.deliveryPaise)}
        />
        <div className="border-t border-border pt-3">
          <Row label="Your total" value={formatRupees(share.totalPaise)} strong />
        </div>
      </dl>
      <div className="mt-3 space-y-1 text-sm text-secondary">
        {splitMode === "EQUAL" ? (
          <p>
            Equal split: {orderTotalPaise !== undefined ? `the ${formatRupees(orderTotalPaise)} order` : "the order"}{" "}
            divided by {participants}. Shares differ by at most 1 paisa.
          </p>
        ) : (
          <p>Itemized: your dishes, your portions of shared dishes and one delivery share.</p>
        )}
        {share.roundingPaise > 0 ? (
          <p>
            Includes {formatRupees(share.roundingPaise)} from rounding, so every share adds up exactly to the order total.
          </p>
        ) : null}
      </div>
    </div>
  );
}
