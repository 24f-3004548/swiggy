import Image from "next/image";
import { createElement, useState } from "react";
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

const ART: [RegExp, string][] = [
  [/biryani|rice|curry|rajma|khichdi/i, "/food/biryani.svg"],
  [/pizza|italian/i, "/food/thali.svg"],
  [/momo|dumpling|chinese|noodle|soup/i, "/food/momos.svg"],
  [/burger|sandwich|wrap|roll|fast/i, "/food/rolls.svg"],
  [/chai|coffee|tea|cafe|café|beverage|drink|lassi|snack|vada|samosa/i, "/food/chai.svg"],
  [/dessert|ice|sweet|gulab|brownie|ladoo/i, "/food/desserts.svg"],
  [/dosa|idli|south|paratha|bread/i, "/food/dosa.svg"],
  [/salad|healthy|buddha|chana/i, "/food/salad.svg"],
  [/thali|north indian|chole|bhature/i, "/food/thali.svg"],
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

export function FoodVisual({ hints, className = "", size = "md" }: Props) {
  const iconSize = size === "sm" ? "size-6" : size === "lg" ? "size-12" : "size-9";
  const image = ART.find(([pattern]) => pattern.test(hints.join(" ")))?.[1];
  return (
    <div aria-hidden="true" className={`relative flex items-center justify-center overflow-hidden bg-surface ${className}`}>
      {image ? (
        <FoodImage key={image} src={image} sizes={size === "sm" ? "96px" : size === "lg" ? "60vw" : "30vw"} />
      ) : (
        createElement(iconFor(...hints), { className: `${iconSize} text-muted`, strokeWidth: 1.25 })
      )}
    </div>
  );
}

function FoodImage({ src, sizes }: { src: string; sizes: string }) {
  const [failed, setFailed] = useState(false);
  if (failed) {
    return (
      <span className="flex size-full items-center justify-center">
        {createElement(UtensilsCrossed, { className: "size-9 text-muted", strokeWidth: 1.25 })}
      </span>
    );
  }
  return (
    <Image
      src={src}
      alt=""
      fill
      sizes={sizes}
      className="object-cover"
      onError={() => setFailed(true)}
    />
  );
}
