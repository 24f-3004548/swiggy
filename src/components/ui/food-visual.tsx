import { createElement } from "react";
import {
  Coffee,
  CookingPot,
  CupSoda,
  IceCreamCone,
  Pizza,
  Sandwich,
  Soup,
  UtensilsCrossed,
  Wheat,
  type LucideIcon,
} from "lucide-react";

const ICONS: [RegExp, LucideIcon][] = [
  [/biryani|rice|curry|thali/i, CookingPot],
  [/pizza|italian/i, Pizza],
  [/momo|dumpling|chinese|noodle|soup/i, Soup],
  [/burger|sandwich|wrap|roll|fast/i, Sandwich],
  [/chai|coffee|tea|cafe|café/i, Coffee],
  [/juice|shake|beverage|drink|lassi/i, CupSoda],
  [/dessert|ice|sweet/i, IceCreamCone],
  [/dosa|idli|south|paratha|bread/i, Wheat],
];

export function iconFor(...hints: string[]): LucideIcon {
  const text = hints.join(" ");
  return ICONS.find(([pattern]) => pattern.test(text))?.[1] ?? UtensilsCrossed;
}

type Props = {
  hints: string[];
  className?: string;
  size?: "sm" | "md" | "lg";
};

/**
 * Stable-ratio slot for licensed food photography. Until assets with source
 * credits exist, it renders a neutral, project-owned cuisine mark instead of
 * stock or generated imagery.
 */
export function FoodVisual({ hints, className = "", size = "md" }: Props) {
  const iconSize = size === "sm" ? "size-6" : size === "lg" ? "size-12" : "size-9";
  return (
    <div aria-hidden="true" className={`flex items-center justify-center bg-surface ${className}`}>
      {createElement(iconFor(...hints), { className: `${iconSize} text-muted`, strokeWidth: 1.25 })}
    </div>
  );
}
