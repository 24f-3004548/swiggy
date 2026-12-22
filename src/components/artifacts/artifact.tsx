import type { ReactNode } from "react";

/**
 * Original flat campus artifacts for empty states and small illustrations.
 * One style: a 64 × 64 grid, 2.5 px ink outlines with round joins, flat fills
 * from a small palette (ink, Swiggy orange, cream and greys) and no gradients.
 * Every colour except orange and tea adapts to the light and dark themes.
 */
export type ArtifactName =
  | "takeaway-bag"
  | "chai-glass"
  | "lunch-tray"
  | "receipt"
  | "pickup-ticket"
  | "campus-gate"
  | "notebook"
  | "alarm-clock"
  | "scooter"
  | "food-container";

export type ArtifactProps = { name: ArtifactName; size?: number; className?: string; label?: string };

/*
 * Theme-aware palette. Ink and greys follow the semantic tokens; paper and
 * cream are local custom properties set on the <svg> (see THEME below) so the
 * light panels become warm charcoal in dark mode. Orange stays Swiggy orange.
 */
const INK = "var(--color-foreground)";
const ORANGE = "#FC8019";
const CREAM = "var(--art-cream)";
const GREY = "var(--color-border)";
const GREY_2 = "var(--color-border-strong)";
const MUTED = "var(--color-muted)";
const WHITE = "var(--art-paper)";
const TEA = "#C98446";
const THEME = "[--art-paper:#ffffff] [--art-cream:#fff1e0] dark:[--art-paper:#2c2e34] dark:[--art-cream:#3a2c20]";

const line = { stroke: INK, strokeWidth: 2.5, strokeLinecap: "round", strokeLinejoin: "round" } as const;

const ART: Record<ArtifactName, ReactNode> = {
  "takeaway-bag": (
    <>
      <ellipse cx="32" cy="57" rx="18" ry="2.5" fill={GREY} />
      <path d="M25 20v-4a7 7 0 0 1 14 0v4" fill="none" {...line} />
      <path d="M17 20h30l3.6 29.4a4 4 0 0 1-4 4.6H17.4a4 4 0 0 1-4-4.6z" fill={ORANGE} {...line} />
      <path d="M24 32q8 9 16 0" fill="none" {...line} />
    </>
  ),
  "chai-glass": (
    <>
      <ellipse cx="32" cy="57" rx="14" ry="2.5" fill={GREY} />
      <path d="M26 14q-2-3 0-6M32 13q2-3 0-6M38 14q-2-3 0-6" fill="none" stroke={MUTED} strokeWidth="2" strokeLinecap="round" />
      <path d="M19 19h26l-3.4 34H22.4z" fill={WHITE} {...line} />
      <path d="M20.3 27h23.4l-2.6 25H22.9z" fill={TEA} />
      <path d="M27 21l1 31M37 21l-1 31" stroke={GREY_2} strokeWidth="1.6" strokeLinecap="round" />
      <path d="M19 19h26l-3.4 34H22.4z" fill="none" {...line} />
    </>
  ),
  "lunch-tray": (
    <>
      <path d="M8 38h48l-4 12H12z" fill={GREY_2} {...line} />
      <rect x="13" y="33" width="38" height="5" rx="2.5" fill={WHITE} {...line} />
      <path d="M18 33a8 8 0 0 1 16 0" fill={CREAM} {...line} />
      <path d="M22 28l2-2m4 2l2-2" stroke={INK} strokeWidth="1.8" strokeLinecap="round" />
      <circle cx="42" cy="27" r="6" fill={ORANGE} {...line} />
      <path d="M42 21q2-4 6-3" fill="none" stroke={INK} strokeWidth="2" strokeLinecap="round" />
    </>
  ),
  receipt: (
    <>
      <path d="M17 8h30v48l-5-3-5 3-5-3-5 3-5-3-5 3z" fill={WHITE} {...line} />
      <path d="M23 18h18M23 25h12M23 32h15" stroke={GREY_2} strokeWidth="2.5" strokeLinecap="round" />
      <path d="M23 42h18" {...line} />
      <circle cx="40" cy="25" r="2" fill={ORANGE} />
    </>
  ),
  "pickup-ticket": (
    <>
      <path d="M8 18a3 3 0 0 1 3-3h42a3 3 0 0 1 3 3v8a6 6 0 0 0 0 12v8a3 3 0 0 1-3 3H11a3 3 0 0 1-3-3v-8a6 6 0 0 0 0-12z" fill={CREAM} {...line} />
      <path d="M8 15h48v7H8z" fill={ORANGE} />
      <path d="M8 18a3 3 0 0 1 3-3h42a3 3 0 0 1 3 3v8a6 6 0 0 0 0 12v8a3 3 0 0 1-3 3H11a3 3 0 0 1-3-3v-8a6 6 0 0 0 0-12z" fill="none" {...line} />
      <rect x="14" y="28" width="11" height="13" rx="2" fill={GREY_2} {...line} />
      <path d="M30 30h18M30 36h12" stroke={INK} strokeWidth="2.5" strokeLinecap="round" />
      <path d="M30 42h4M37 42h2M42 42h5" stroke={MUTED} strokeWidth="2" strokeLinecap="round" />
    </>
  ),
  "campus-gate": (
    <>
      <path d="M6 54h52" {...line} />
      <rect x="10" y="20" width="9" height="34" fill={GREY_2} {...line} />
      <rect x="45" y="20" width="9" height="34" fill={GREY_2} {...line} />
      <path d="M8 20h13M43 20h13" {...line} />
      <path d="M19 26q13-10 26 0" fill="none" {...line} />
      <rect x="25" y="14" width="14" height="7" rx="1.5" fill={ORANGE} {...line} />
      <path d="M23 54V34M28 54V31M32 54V30M36 54V31M41 54V34" stroke={INK} strokeWidth="2" strokeLinecap="round" />
    </>
  ),
  notebook: (
    <>
      <rect x="16" y="9" width="34" height="46" rx="3" fill={WHITE} {...line} />
      <path d="M16 12a3 3 0 0 1 3-3h4v46h-4a3 3 0 0 1-3-3z" fill={ORANGE} {...line} />
      <path d="M29 20h15M29 27h15M29 34h10" stroke={GREY_2} strokeWidth="2.5" strokeLinecap="round" />
      <path d="M12 16h7M12 26h7M12 36h7M12 46h7" stroke={INK} strokeWidth="2.5" strokeLinecap="round" />
    </>
  ),
  "alarm-clock": (
    <>
      <path d="M18 52l-4 5M46 52l4 5" {...line} />
      <circle cx="32" cy="34" r="19" fill={WHITE} {...line} />
      <path d="M12 18a7 7 0 0 1 10-7z" fill={ORANGE} {...line} />
      <path d="M52 18a7 7 0 0 0-10-7z" fill={ORANGE} {...line} />
      <path d="M32 23v11l7 5" fill="none" {...line} />
      <circle cx="32" cy="34" r="2" fill={INK} />
    </>
  ),
  scooter: (
    <>
      <path d="M17 44h22l5-12h5" fill="none" {...line} />
      <path d="M44 32l-3-12h-5" fill="none" {...line} />
      <path d="M12 44a10 8 0 0 1 10-9h12v9z" fill={ORANGE} {...line} />
      <rect x="9" y="24" width="16" height="11" rx="2" fill={CREAM} {...line} />
      <circle cx="17" cy="47" r="6" fill={GREY_2} {...line} />
      <circle cx="48" cy="47" r="6" fill={GREY_2} {...line} />
      <path d="M44 41l4 6" {...line} />
    </>
  ),
  "food-container": (
    <>
      <ellipse cx="32" cy="56" rx="20" ry="2.5" fill={GREY} />
      <path d="M12 28h40l-4 24H16z" fill={WHITE} {...line} />
      <path d="M10 22h44v6H10z" fill={ORANGE} {...line} />
      <path d="M27 22v-3h10v3" fill="none" {...line} />
      <path d="M20 38h24" stroke={GREY_2} strokeWidth="2.5" strokeLinecap="round" />
    </>
  ),
};

export function Artifact({ name, size = 64, className = "", label }: ArtifactProps) {
  return (
    <svg
      viewBox="0 0 64 64"
      width={size}
      height={size}
      role={label ? "img" : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
      focusable="false"
      data-artifact={name}
      className={`inline-block shrink-0 ${THEME} ${className}`}
    >
      {ART[name]}
    </svg>
  );
}

export const ARTIFACT_NAMES = Object.keys(ART) as ArtifactName[];
