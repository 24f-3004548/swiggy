"use client";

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

/**
 * Photos in `public/food/photos/<slug>.webp` (1200x900) and `<slug>-600.webp`
 * (600x450). Slugs match catalog restaurant and menu item IDs. Credits and
 * licences: docs/asset-credits.md.
 */
const ITEM_PHOTOS = new Set([
  "spicy-paneer-rice-bowl",
  "veg-dum-biryani",
  "chicken-dum-biryani",
  "mutton-biryani",
  "masala-dosa",
  "ghee-podi-idli",
  "jain-plain-dosa",
  "egg-kathi-roll",
  "paneer-tikka-roll",
  "chicken-tikka-roll",
  "vegan-buddha-bowl",
  "chana-chaat-salad",
  "veg-steamed-momos",
  "paneer-fried-momos",
  "chicken-tandoori-momos",
  "veg-hakka-noodles",
  "masala-chai",
  "cold-coffee",
  "sweet-lassi",
  "vada-pav",
  "samosa-plate",
  "gulab-jamun",
  "chocolate-brownie",
  "coconut-ladoo",
  "veg-thali",
  "rajma-chawal",
  "chole-bhature",
  "egg-curry-rice",
  "chicken-thali",
  "jain-dal-khichdi",
]);

const RESTAURANT_PHOTOS = new Set([
  "midnight-biryani",
  "campus-dosa-co",
  "night-owl-rolls",
  "green-tiffin",
  "momo-junction",
  "tapri-chai-corner",
  "sweet-tooth",
  "desi-thali-house",
]);

/** Category fallbacks for dishes and cuisines without their own photo. */
const CATEGORY_PHOTOS: [RegExp, string][] = [
  [/gulab|jamun/i, "gulab-jamun"],
  [/brownie|chocolate/i, "chocolate-brownie"],
  [/ladoo|laddu/i, "coconut-ladoo"],
  [/samosa/i, "samosa-plate"],
  [/vada pav/i, "vada-pav"],
  [/lassi/i, "sweet-lassi"],
  [/coffee/i, "cold-coffee"],
  [/chai|tea\b/i, "masala-chai"],
  [/noodle|chinese|hakka/i, "veg-hakka-noodles"],
  [/momo|dumpling/i, "veg-steamed-momos"],
  [/idli/i, "ghee-podi-idli"],
  [/dosa|south indian|breakfast/i, "masala-dosa"],
  [/khichdi/i, "jain-dal-khichdi"],
  [/rajma/i, "rajma-chawal"],
  [/chole|bhature/i, "chole-bhature"],
  [/egg curry/i, "egg-curry-rice"],
  [/paneer.*(rice|bowl)|rice bowl/i, "spicy-paneer-rice-bowl"],
  [/biryani/i, "midnight-biryani"],
  [/roll|wrap|kathi|street food/i, "night-owl-rolls"],
  [/buddha|bowl/i, "vegan-buddha-bowl"],
  [/salad|chaat|healthy/i, "green-tiffin"],
  [/beverage|drink|snack/i, "tapri-chai-corner"],
  [/dessert|sweet|mithai/i, "sweet-tooth"],
  [/thali|north indian/i, "desi-thali-house"],
  [/curry|rice/i, "desi-thali-house"],
];

function slugify(text: string): string {
  return text
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

/**
 * Resolves the photo slug for a dish or restaurant. Order: explicit `id`, an
 * exact menu item name, an exact restaurant name, then category keywords.
 */
export function photoSlugFor(hints: string[], id?: string): string | undefined {
  if (id && (ITEM_PHOTOS.has(id) || RESTAURANT_PHOTOS.has(id))) return id;
  const slugs = hints.map(slugify);
  const item = slugs.find((slug) => ITEM_PHOTOS.has(slug));
  if (item) return item;
  const restaurant = slugs.find((slug) => RESTAURANT_PHOTOS.has(slug));
  if (restaurant) return restaurant;
  const text = hints.join(" ");
  return CATEGORY_PHOTOS.find(([pattern]) => pattern.test(text))?.[1];
}

export function iconFor(...hints: string[]): LucideIcon {
  const text = hints.join(" ");
  return ICONS.find(([pattern]) => pattern.test(text))?.[1] ?? UtensilsCrossed;
}

type Size = "sm" | "rail" | "md" | "lg";

type Props = {
  hints: string[];
  className?: string;
  size?: Size;
  /** Catalog restaurant or menu item ID. Takes precedence over `hints`. */
  id?: string;
  /**
   * Omit or pass "" for a decorative image (hidden from assistive tech, the
   * default). Pass a description to expose the visual as an image.
   */
  alt?: string;
  /** Preload an above-the-fold image. Images are lazy-loaded otherwise. */
  priority?: boolean;
};

const SIZES: Record<Size, string> = {
  sm: "96px",
  /** Fixed-width rail tiles on Home (160–208 CSS px). */
  rail: "(min-width: 640px) 208px, 160px",
  md: "(min-width: 1024px) 33vw, (min-width: 640px) 50vw, 100vw",
  lg: "(min-width: 768px) 40vw, 100vw",
};

export function FoodVisual({ hints, className = "", size = "md", id, alt, priority = false }: Props) {
  const slug = photoSlugFor(hints, id);
  const art = ART.find(([pattern]) => pattern.test(hints.join(" ")))?.[1];
  const sources = [
    slug ? `/food/photos/${slug}${size === "sm" || size === "rail" ? "-600" : ""}.webp` : undefined,
    art,
  ].filter((src): src is string => Boolean(src));
  const informative = Boolean(alt);
  // Callers usually size the frame. Default to 4:3 so the image never shifts layout.
  const sized = /(^|\s)(aspect-|size-|h-)/.test(className);

  return (
    <div
      role={informative ? "img" : undefined}
      aria-label={informative ? alt : undefined}
      aria-hidden={informative ? undefined : true}
      className={`relative flex items-center justify-center overflow-hidden bg-surface ${sized ? "" : "aspect-[4/3]"} ${className}`}
    >
      {sources.length > 0 ? (
        <FoodImage key={sources.join("|")} sources={sources} sizes={SIZES[size]} priority={priority} hints={hints} size={size} />
      ) : (
        <FallbackIcon hints={hints} size={size} />
      )}
    </div>
  );
}

function FallbackIcon({ hints, size }: { hints: string[]; size: Size }) {
  const iconSize = size === "sm" || size === "rail" ? "size-6" : size === "lg" ? "size-12" : "size-9";
  return createElement(iconFor(...hints), { className: `${iconSize} text-muted`, strokeWidth: 1.25 });
}

function FoodImage({
  sources,
  sizes,
  priority,
  hints,
  size,
}: {
  sources: string[];
  sizes: string;
  priority: boolean;
  hints: string[];
  size: Size;
}) {
  // Step through photo -> illustration -> icon when a file fails to load.
  const [index, setIndex] = useState(0);
  const src = sources[index];
  if (!src) {
    return (
      <span className="flex size-full items-center justify-center">
        <FallbackIcon hints={hints} size={size} />
      </span>
    );
  }
  return (
    <Image
      key={src}
      src={src}
      // The wrapper carries the accessible name; the image itself is presentational.
      alt=""
      fill
      sizes={sizes}
      preload={priority}
      loading={priority ? "eager" : "lazy"}
      className="object-cover"
      onError={() => setIndex((current) => current + 1)}
    />
  );
}
