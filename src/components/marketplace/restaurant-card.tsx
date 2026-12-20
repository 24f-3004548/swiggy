import Link from "next/link";
import { FoodVisual } from "@/components/ui/food-visual";
import type { Restaurant } from "@/lib/demo/fixture";
import { formatRupees } from "@/lib/demo/format";

type Props = {
  restaurant: Restaurant;
  /** Lowest complete solo estimate among available items, if any. */
  fromPaise: number | null;
  availableCount: number;
  matchLabel?: string;
};

export function RestaurantCard({ restaurant, fromPaise, availableCount, matchLabel }: Props) {
  return (
    <article
      aria-labelledby={`restaurant-${restaurant.id}`}
      className="group relative flex items-center gap-4 sm:block"
    >
      {/* Compact row on phones so dishes stay close; tile from sm up. */}
      <FoodVisual
        hints={[...restaurant.cuisines, restaurant.name]}
        size="sm"
        className="size-20 shrink-0 rounded-xl transition-colors group-hover:bg-border sm:hidden"
      />
      <FoodVisual
        hints={[...restaurant.cuisines, restaurant.name]}
        className="hidden aspect-[16/9] rounded-xl transition-colors group-hover:bg-border sm:flex"
      />
      <div className="min-w-0">
      <h3 id={`restaurant-${restaurant.id}`} className="text-lg font-semibold tracking-tight sm:mt-3">
        <Link href={`/restaurant/${restaurant.id}`} className="after:absolute after:inset-0">
          {restaurant.name}
        </Link>
      </h3>
      <p className="mt-0.5 text-sm text-secondary">{restaurant.cuisines.join(" · ")}</p>
      <p className="mt-1 text-sm tabular-nums">
        {availableCount === 0 ? (
          <span className="text-secondary">Nothing available right now</span>
        ) : fromPaise !== null ? (
          <>
            From {formatRupees(fromPaise)} <span className="text-secondary">est. with solo delivery</span>
          </>
        ) : (
          <span className="text-secondary">
            {availableCount} {availableCount === 1 ? "item" : "items"} available
          </span>
        )}
      </p>
      {matchLabel ? <p className="mt-1 text-sm font-medium">{matchLabel}</p> : null}
      </div>
    </article>
  );
}
