import { Flame, UtensilsCrossed } from "lucide-react";
import type { FeaturedMeal } from "@/lib/demo/fixture";
import { formatRupees } from "@/lib/demo/format";
import { DIETARY_OPTIONS, satisfiesDietary, type DietaryPreference } from "@/lib/demo/preferences";

const DIETARY_LABEL: Record<FeaturedMeal["item"]["dietary"], string> = {
  vegetarian: "Veg",
  eggetarian: "Egg",
  vegan: "Vegan",
  jain: "Jain",
  "non-vegetarian": "Non-veg",
};

type Props = { meal: FeaturedMeal; dietaryPreference: DietaryPreference | null };

export function MealCard({ meal: { item, restaurant }, dietaryPreference }: Props) {
  const isVeg = item.dietary !== "non-vegetarian" && item.dietary !== "eggetarian";
  const preferenceLabel = DIETARY_OPTIONS.find((o) => o.id === dietaryPreference)?.label;
  const matches = dietaryPreference ? satisfiesDietary(item.dietary, dietaryPreference) : null;

  return (
    <article aria-labelledby={`meal-${item.id}`} className="flex flex-col">
      {/* Stable-ratio slot for licensed food photography; neutral until assets exist. */}
      <div className="flex aspect-[16/10] items-center justify-center rounded-2xl bg-surface sm:aspect-[2/1]">
        <UtensilsCrossed aria-hidden="true" className="size-10 text-muted" strokeWidth={1.25} />
      </div>

      <div className="mt-4 flex items-start justify-between gap-4">
        <div className="min-w-0">
          <p className="text-sm text-secondary">
            {restaurant.name} · {restaurant.cuisines.join(", ")}
          </p>
          <h3 id={`meal-${item.id}`} className="mt-1 text-xl font-semibold tracking-tight">
            {item.name}
          </h3>
        </div>
        <p className="shrink-0 text-xl font-semibold tabular-nums">
          <span className="sr-only">Price </span>
          {formatRupees(item.pricePaise)}
        </p>
      </div>

      <p className="mt-1.5 text-[15px] leading-relaxed text-secondary">{item.description}</p>

      <ul className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2 text-sm">
        <li className="flex items-center gap-1.5">
          <span
            aria-hidden="true"
            className={`flex size-3.5 items-center justify-center rounded-[3px] border ${
              isVeg ? "border-success" : "border-error"
            }`}
          >
            <span className={`size-1.5 rounded-full ${isVeg ? "bg-success" : "bg-error"}`} />
          </span>
          {DIETARY_LABEL[item.dietary]}
        </li>
        {item.spicy ? (
          <li className="flex items-center gap-1.5">
            <Flame aria-hidden="true" className="size-4 text-warning" />
            Spicy
          </li>
        ) : null}
        <li className="text-secondary tabular-nums">
          Packaging {formatRupees(item.packagingPaise)} · Tax {formatRupees(item.taxPaise)}
        </li>
      </ul>

      {matches !== null && preferenceLabel ? (
        <p className={`mt-3 text-sm ${matches ? "text-success" : "text-warning"}`}>
          {matches
            ? `Fits your ${preferenceLabel.toLowerCase()} preference`
            : `Not marked ${preferenceLabel.toLowerCase()}`}
        </p>
      ) : null}
    </article>
  );
}
