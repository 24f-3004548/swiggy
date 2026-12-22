import type { DemoPool, Hub, MenuItem, Restaurant } from "@/lib/demo/fixture";
import { formatRupees, ordinalWord } from "@/lib/demo/format";
import type { Quote } from "@/lib/pricing";
import { hubLabelById } from "@/lib/client/campus";

type PoolPreviewQuote = Pick<Quote, "participants" | "deliveryFeePaise" | "totalPaise">;

type Props = {
  pool: DemoPool;
  restaurant: Restaurant;
  hub: Hub;
  /** The sample item the totals refer to. */
  item: MenuItem;
  budgetPaise: number | null;
  current?: PoolPreviewQuote;
  /** Quote if the viewer joined as the next participant. */
  projected?: PoolPreviewQuote;
};

/**
 * Read-only preview of a simulated pool. There is no join action or countdown
 * because no real membership or closing time exists yet.
 */
export function PoolPreview({ pool, restaurant, hub, item, budgetPaise, current, projected }: Props) {
  const next = ordinalWord(pool.activeParticipants + 1);
  const hasBudget = budgetPaise !== null;

  return (
    <article
      aria-labelledby={`pool-${pool.id}`}
      className="flex flex-col rounded-2xl border border-border p-5 sm:p-6"
    >
      <div className="flex items-start justify-between gap-4">
        <h3 id={`pool-${pool.id}`} className="text-lg font-semibold tracking-tight">
          <span className="text-secondary">Demo · </span>
          {restaurant.name}
        </h3>
        <p className="shrink-0 text-sm font-medium">{hubLabelById(hub.id)}</p>
      </div>

      <div className="mt-5 flex items-center gap-3">
        <div aria-hidden="true" className="flex -space-x-1.5">
          {Array.from({ length: pool.activeParticipants }, (_, i) => (
            <span key={i} className="size-6 rounded-full border-2 border-background bg-brand" />
          ))}
        </div>
        <p className="text-2xl font-semibold tabular-nums">
          {pool.activeParticipants} joined
        </p>
      </div>

      {current && projected ? (
        <>
          <p className="mt-5 text-sm font-medium">Estimated costs per student</p>
          <dl className="mt-5 space-y-3 border-t border-border pt-5 text-[15px]">
            <div className="flex items-baseline justify-between gap-4">
              <dt className="text-secondary">Delivery each now</dt>
              <dd className="font-semibold tabular-nums">{formatRupees(current.deliveryFeePaise)}</dd>
            </div>
            <div className="flex items-baseline justify-between gap-4">
              <dt className="text-secondary">{item.name} total now</dt>
              <dd className="font-semibold tabular-nums">{formatRupees(current.totalPaise)}</dd>
            </div>
            <div className="flex items-baseline justify-between gap-4">
              <dt className="text-secondary">Total as the {next} student</dt>
              <dd className="font-semibold tabular-nums">{formatRupees(projected.totalPaise)}</dd>
            </div>
          </dl>
          <p className="mt-4 text-[15px]">
            With {projected.participants} students, delivery would be {formatRupees(projected.deliveryFeePaise)} each.
            {hasBudget && (projected.totalPaise <= budgetPaise
              ? " The projected total fits your budget."
              : " The projected total exceeds your budget.")}
          </p>
        </>
      ) : (
        <p className="mt-4 text-secondary">Price estimate unavailable.</p>
      )}

      <p className="mt-5 text-sm text-secondary">
        Sample pool for this preview. Joining isn&apos;t available in the demo yet.
      </p>
    </article>
  );
}
