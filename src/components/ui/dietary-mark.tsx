import type { DietaryTag } from "@/lib/demo/fixture";

const LABEL: Record<DietaryTag, string> = {
  vegetarian: "Veg",
  eggetarian: "Egg",
  vegan: "Vegan",
  jain: "Jain",
  "non-vegetarian": "Non-veg",
};

/** Indian veg / non-veg mark, always paired with text. */
export function DietaryMark({ tag, className = "" }: { tag: DietaryTag; className?: string }) {
  const veg = tag !== "non-vegetarian" && tag !== "eggetarian";
  return (
    <span className={`inline-flex items-center gap-1.5 ${className}`}>
      <span
        aria-hidden="true"
        className={`flex size-3.5 shrink-0 items-center justify-center rounded-[3px] border ${
          veg ? "border-success" : tag === "eggetarian" ? "border-warning" : "border-error"
        }`}
      >
        <span
          className={`size-1.5 rounded-full ${veg ? "bg-success" : tag === "eggetarian" ? "bg-warning" : "bg-error"}`}
        />
      </span>
      {LABEL[tag]}
    </span>
  );
}
