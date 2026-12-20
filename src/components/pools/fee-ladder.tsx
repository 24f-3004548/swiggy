import { getDeliveryFeePerStudent } from "@/lib/pricing";
import { formatRupees, ordinalWord } from "@/lib/demo/format";

const TIERS = [1, 2, 3, 4] as const;

/**
 * Delivery fee per student at one to four-plus members. This is the savings
 * threshold, shown separately from the pool's real capacity.
 */
export function FeeLadder({ participants }: { participants: number }) {
  const current = Math.min(Math.max(participants, 0), 4);
  const progress = current <= 1 ? 0 : ((current - 1) / (TIERS.length - 1)) * 100;
  return (
    <div>
      <div aria-hidden="true" className="relative mx-[12.5%] h-1 rounded-full bg-surface">
        <div
          className="absolute inset-y-0 left-0 rounded-full bg-brand transition-[width] duration-500 ease-out [transition-delay:120ms]"
          style={{ width: `${progress}%` }}
        />
      </div>
      <ol className="mt-3 grid grid-cols-4 text-center" aria-label="Delivery each by number of students">
        {TIERS.map((count) => {
          const reached = current === count;
          return (
            <li key={count} aria-current={reached ? "step" : undefined}>
              <span
                className={`block text-[15px] tabular-nums transition-colors duration-300 ${
                  reached ? "font-semibold text-foreground" : "text-secondary"
                }`}
              >
                {formatRupees(getDeliveryFeePerStudent(count))}
              </span>
              <span className="block text-xs text-secondary">
                {count === 4 ? "4+ students" : `${count} ${count === 1 ? "student" : "students"}`}
              </span>
            </li>
          );
        })}
      </ol>
    </div>
  );
}

/** "Join as the third student for est. ₹10 delivery", or nothing when no saving is left. */
export function nextFeeLine(participants: number, deliveryFeePaise: number | null, projectedFeePaise: number | null) {
  if (projectedFeePaise === null) return null;
  if (deliveryFeePaise !== null && projectedFeePaise >= deliveryFeePaise) return null;
  return `Join as the ${ordinalWord(participants + 1)} student for est. ${formatRupees(projectedFeePaise)} delivery`;
}
