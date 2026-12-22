/**
 * Original, project-owned character avatars (flat vector, drawn for Quad).
 * Characters are picked by index, never generated from a photo or a name.
 */

type Hair = "short" | "quiff" | "curly" | "long" | "bun" | "ponytail" | "bob" | "buzz";

type Character = {
  skin: string;
  hair: Hair;
  hairColor: string;
  shirt: string;
  backdrop: string;
  glasses?: boolean;
};

const SKIN = ["#F6D3B3", "#E8B48F", "#C98E62", "#A0673F", "#6E452A"];
const HAIR = { black: "#1F1A17", brown: "#3B2A20", chestnut: "#6B4A2F", auburn: "#8C3B1E" };
// Backdrops and the ink shirt read from custom properties set on the <svg>
// (THEME) so the circles sit quietly on dark surfaces instead of glowing.
const SHIRT = { orange: "#FC8019", ink: "var(--avatar-ink)", slate: "#4B5563", stone: "#9A9A9A", teal: "#2F5D62", plum: "#6D4C63" };
const BACKDROP = { warm: "var(--avatar-warm)", grey: "var(--avatar-grey)", sand: "var(--avatar-sand)" };
const THEME =
  "[--avatar-warm:#fde7d3] [--avatar-grey:#ededed] [--avatar-sand:#f4eadf] [--avatar-ink:#141414] " +
  "dark:[--avatar-warm:#3d2e24] dark:[--avatar-grey:#2f3137] dark:[--avatar-sand:#38322b] dark:[--avatar-ink:#0b0b0c]";

export const CHARACTERS: readonly Character[] = [
  { skin: SKIN[1], hair: "short", hairColor: HAIR.black, shirt: SHIRT.orange, backdrop: BACKDROP.grey },
  { skin: SKIN[2], hair: "long", hairColor: HAIR.black, shirt: SHIRT.ink, backdrop: BACKDROP.warm },
  { skin: SKIN[3], hair: "curly", hairColor: HAIR.black, shirt: SHIRT.teal, backdrop: BACKDROP.sand },
  { skin: SKIN[0], hair: "bun", hairColor: HAIR.chestnut, shirt: SHIRT.slate, backdrop: BACKDROP.warm, glasses: true },
  { skin: SKIN[4], hair: "buzz", hairColor: HAIR.black, shirt: SHIRT.stone, backdrop: BACKDROP.warm },
  { skin: SKIN[2], hair: "ponytail", hairColor: HAIR.brown, shirt: SHIRT.orange, backdrop: BACKDROP.grey },
  { skin: SKIN[1], hair: "quiff", hairColor: HAIR.brown, shirt: SHIRT.plum, backdrop: BACKDROP.sand, glasses: true },
  { skin: SKIN[3], hair: "bob", hairColor: HAIR.black, shirt: SHIRT.teal, backdrop: BACKDROP.grey },
  { skin: SKIN[0], hair: "short", hairColor: HAIR.auburn, shirt: SHIRT.ink, backdrop: BACKDROP.warm },
  { skin: SKIN[4], hair: "long", hairColor: HAIR.black, shirt: SHIRT.orange, backdrop: BACKDROP.sand },
  { skin: SKIN[2], hair: "quiff", hairColor: HAIR.black, shirt: SHIRT.slate, backdrop: BACKDROP.warm },
  { skin: SKIN[1], hair: "bob", hairColor: HAIR.chestnut, shirt: SHIRT.stone, backdrop: BACKDROP.grey, glasses: true },
];

export const CHARACTER_COUNT = CHARACTERS.length;

/** Stable index for a seed string (account id, pool seat). */
export function characterFor(seed: string): number {
  let hash = 2166136261;
  for (let i = 0; i < seed.length; i++) hash = Math.imul(hash ^ seed.charCodeAt(i), 16777619);
  return (hash >>> 0) % CHARACTER_COUNT;
}

/** Hair drawn behind the head (long styles). */
function BackHair({ hair, color }: { hair: Hair; color: string }) {
  if (hair === "long") return <path d="M18 31c0-11 6-17 14-17s14 6 14 17v17h-7V36H25v12h-7z" fill={color} />;
  if (hair === "bob") return <path d="M19 30c0-10 6-15 13-15s13 5 13 15v10h-6v-8H25v8h-6z" fill={color} />;
  if (hair === "ponytail") return <ellipse cx="45.5" cy="32" rx="4" ry="8" fill={color} />;
  if (hair === "bun") return <circle cx="32" cy="13.5" r="5.5" fill={color} />;
  return null;
}

/** Hair drawn over the top of the head. */
function FrontHair({ hair, color }: { hair: Hair; color: string }) {
  switch (hair) {
    case "short":
      return <path d="M21 28c-1-8 4-13 11-13s12 5 11 13c-2-4-6-6-11-6s-9 2-11 6z" fill={color} />;
    case "quiff":
      return <path d="M21 28c-1-9 5-14 12-14 6 0 10 3 11 9 0 2-1 4-1 5-1-4-4-6-9-6-3 2-9 2-13 6z" fill={color} />;
    case "curly":
      return (
        <g fill={color}>
          <circle cx="24" cy="21" r="5" />
          <circle cx="30" cy="17" r="5.5" />
          <circle cx="36" cy="17" r="5.5" />
          <circle cx="41" cy="22" r="5" />
          <circle cx="21.5" cy="27" r="3.5" />
          <circle cx="42.5" cy="27" r="3.5" />
        </g>
      );
    case "buzz":
      return <path d="M21.5 27c0-7 4.5-11 10.5-11s10.5 4 10.5 11c-3-3-6-4-10.5-4s-7.5 1-10.5 4z" fill={color} opacity="0.85" />;
    case "long":
    case "bob":
    case "ponytail":
      return <path d="M21 28c0-8 5-13 11-13s11 5 11 13c-4-2-8-5-10-8-2 4-7 7-12 8z" fill={color} />;
    case "bun":
      return <path d="M21 28c0-8 5-12 11-12s11 4 11 12c-3-3-7-5-11-5s-8 2-11 5z" fill={color} />;
  }
}

type Props = {
  index: number;
  /** Pixel size; the artwork scales. */
  size?: number;
  className?: string;
  /** Empty for decorative use (the default). */
  label?: string;
};

export function Avatar({ index, size = 32, className = "", label }: Props) {
  const c = CHARACTERS[((index % CHARACTER_COUNT) + CHARACTER_COUNT) % CHARACTER_COUNT];
  const decorative = !label;
  return (
    <svg
      viewBox="0 0 64 64"
      width={size}
      height={size}
      className={`shrink-0 rounded-full ${THEME} ${className}`}
      role={decorative ? undefined : "img"}
      aria-hidden={decorative ? true : undefined}
      aria-label={label}
    >
      <circle cx="32" cy="32" r="32" fill={c.backdrop} />
      <BackHair hair={c.hair} color={c.hairColor} />
      <path d="M11 64c0-11 9-19 21-19s21 8 21 19z" fill={c.shirt} />
      <path d="M27 38h10v8c-1.5 2-3.2 3-5 3s-3.5-1-5-3z" fill={c.skin} />
      <circle cx="20.5" cy="30" r="2.6" fill={c.skin} />
      <circle cx="43.5" cy="30" r="2.6" fill={c.skin} />
      <circle cx="32" cy="29" r="11.5" fill={c.skin} />
      <FrontHair hair={c.hair} color={c.hairColor} />
      <circle cx="27.8" cy="30" r="1.3" fill="#1F1A17" />
      <circle cx="36.2" cy="30" r="1.3" fill="#1F1A17" />
      <path d="M28.8 34.4q3.2 2.6 6.4 0" fill="none" stroke="#1F1A17" strokeWidth="1.4" strokeLinecap="round" />
      {c.glasses ? (
        <g fill="none" stroke="#1F1A17" strokeWidth="1.2">
          <circle cx="27.8" cy="30" r="3.2" />
          <circle cx="36.2" cy="30" r="3.2" />
          <path d="M31 30h2" />
        </g>
      ) : null}
    </svg>
  );
}
