/**
 * Original campus-inspired line illustrations for the campus cards. They are
 * decorative impressions, not depictions of real buildings or layouts.
 */

// Theme tokens, so the drawings follow light and dark mode.
const INK = "var(--color-foreground)";
const LINE = "var(--color-border-strong)";
const FILL = "var(--color-surface)";
const PAPER = "var(--color-background)";
const LEAF = "color-mix(in srgb, var(--color-success) 22%, var(--color-background))";
const BRAND = "var(--color-brand)";

export function MainCampusArt({ className = "" }: { className?: string }) {
  return (
    <svg viewBox="0 0 320 140" className={className} aria-hidden="true" focusable="false">
      <rect x="0" y="118" width="320" height="22" fill={FILL} />
      <line x1="0" y1="118" x2="320" y2="118" stroke={LINE} strokeWidth="2" />
      {/* Long academic block behind the lawn. */}
      <rect x="120" y="40" width="170" height="64" rx="6" fill={PAPER} stroke={INK} strokeWidth="2" />
      <path d="M114 42 L205 14 L296 42" fill="none" stroke={INK} strokeWidth="2" strokeLinejoin="round" />
      {[136, 160, 184, 208, 232, 256].map((x) => (
        <rect key={x} x={x} y="56" width="14" height="18" rx="2" fill={FILL} stroke={INK} strokeWidth="1.5" />
      ))}
      <rect x="196" y="80" width="20" height="24" rx="2" fill={FILL} stroke={INK} strokeWidth="1.5" />
      {/* Quadrangle lawn. */}
      <ellipse cx="205" cy="114" rx="96" ry="8" fill={LEAF} />
      {/* Gate pillars and arch. */}
      <rect x="22" y="52" width="16" height="66" rx="3" fill={PAPER} stroke={INK} strokeWidth="2" />
      <rect x="82" y="52" width="16" height="66" rx="3" fill={PAPER} stroke={INK} strokeWidth="2" />
      <path d="M30 52 Q60 22 90 52" fill="none" stroke={INK} strokeWidth="2" />
      <rect x="44" y="34" width="32" height="10" rx="2" fill={BRAND} />
      {/* Trees. */}
      {[
        [112, 92, 14],
        [300, 96, 12],
        [10, 98, 10],
      ].map(([cx, cy, r]) => (
        <g key={cx}>
          <line x1={cx} y1={cy} x2={cx} y2={118} stroke={INK} strokeWidth="2" />
          <circle cx={cx} cy={cy - r / 2} r={r} fill={LEAF} stroke={INK} strokeWidth="1.5" />
        </g>
      ))}
    </svg>
  );
}

export function NewCampusArt({ className = "" }: { className?: string }) {
  return (
    <svg viewBox="0 0 320 140" className={className} aria-hidden="true" focusable="false">
      <rect x="0" y="118" width="320" height="22" fill={FILL} />
      <line x1="0" y1="118" x2="320" y2="118" stroke={LINE} strokeWidth="2" />
      {/* Modern block with a flat roof. */}
      <rect x="196" y="26" width="104" height="92" rx="6" fill={PAPER} stroke={INK} strokeWidth="2" />
      {[38, 60, 82].map((y) =>
        [208, 232, 256, 280].map((x) => (
          <rect key={`${x}-${y}`} x={x} y={y} width="12" height="12" rx="2" fill={FILL} stroke={INK} strokeWidth="1.5" />
        )),
      )}
      {/* Open-air amphitheatre steps. */}
      {[0, 1, 2, 3].map((i) => (
        <path
          key={i}
          d={`M ${28 + i * 14} ${118 - i * 2} A ${80 - i * 14} ${44 - i * 8} 0 0 1 ${188 - i * 14} ${118 - i * 2}`}
          fill="none"
          stroke={i === 3 ? INK : LINE}
          strokeWidth={i === 3 ? 2 : 3}
        />
      ))}
      <rect x="92" y="100" width="32" height="8" rx="2" fill={BRAND} />
      {/* Trees. */}
      {[
        [20, 96, 12],
        [184, 92, 10],
      ].map(([cx, cy, r]) => (
        <g key={cx}>
          <line x1={cx} y1={cy} x2={cx} y2={118} stroke={INK} strokeWidth="2" />
          <circle cx={cx} cy={cy - r / 2} r={r} fill={LEAF} stroke={INK} strokeWidth="1.5" />
        </g>
      ))}
    </svg>
  );
}

export function CampusArt({ campusId, className }: { campusId: string; className?: string }) {
  if (campusId === "tiss-new") return <NewCampusArt className={className} />;
  if (campusId === "tiss-main") return <MainCampusArt className={className} />;
  return null;
}
