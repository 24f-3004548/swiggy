"use client";

import { HUB_PINS, campusName, findCampusInfo, labelFor, type CampusInfo } from "./campus-data";

/**
 * Original schematic of TISS Mumbai's two campuses. Not to scale: zones,
 * roads and pins are illustrative and never show where anyone is.
 * Pins are real buttons laid over the drawing so they keep native focus,
 * keyboard activation and 44px targets.
 */

type Rect = { x: number; y: number; w: number; h: number };
type Layout = {
  view: { w: number; h: number };
  zones: Record<"tiss-main" | "tiss-new", Rect>;
  road: Rect & { vertical: boolean };
};

/**
 * Main Campus sits north of New Campus: their public reference points
 * (docs/tiss-campus-data.md) are about 400 m apart on a north–south line.
 * Both layouts keep north up, so Main Campus is always drawn above.
 */
const WIDE: Layout = {
  view: { w: 1000, h: 760 },
  zones: {
    "tiss-main": { x: 24, y: 24, w: 952, h: 420 },
    "tiss-new": { x: 180, y: 512, w: 640, h: 224 },
  },
  road: { x: 0, y: 456, w: 1000, h: 44, vertical: false },
};

const TALL: Layout = {
  view: { w: 400, h: 840 },
  zones: {
    "tiss-main": { x: 16, y: 16, w: 368, h: 440 },
    "tiss-new": { x: 44, y: 532, w: 312, h: 292 },
  },
  road: { x: 0, y: 470, w: 400, h: 48, vertical: false },
};

type Props = {
  /** Campuses whose pins are shown. The other zone stays as dimmed context. */
  campusIds: readonly string[];
  selectedHubId: string | null;
  currentHubId?: string | null;
  onSelect: (hubId: string) => void;
  /**
   * When false the map is a pointer-only visual aid next to an accessible
   * list: hidden from assistive technology and skipped by Tab.
   */
  interactive?: boolean;
  label?: string;
};

export function CampusMap({ campusIds, selectedHubId, currentHubId = null, onSelect, interactive = true, label }: Props) {
  return (
    <figure className="m-0">
      <div
        aria-hidden={interactive ? undefined : true}
        role={interactive ? "group" : undefined}
        aria-label={interactive ? (label ?? "Campus map, schematic, not to scale") : undefined}
      >
        <MapCanvas layout={TALL} className="sm:hidden" {...{ campusIds, selectedHubId, currentHubId, onSelect, interactive }} />
        <MapCanvas layout={WIDE} className="hidden sm:block" {...{ campusIds, selectedHubId, currentHubId, onSelect, interactive }} />
      </div>
      <figcaption className="mt-2 text-[13px] leading-snug text-secondary">
        <span className="font-medium text-foreground">Schematic, not to scale.</span> Positions are illustrative.
        Exact pickup spots are being verified.
      </figcaption>
    </figure>
  );
}

type CanvasProps = Omit<Props, "label"> & { layout: Layout; className: string; interactive: boolean };

function MapCanvas({ layout, className, campusIds, selectedHubId, currentHubId, onSelect, interactive }: CanvasProps) {
  const { view, zones, road } = layout;
  const pct = (value: number, total: number) => `${(value / total) * 100}%`;

  const pins = (Object.keys(zones) as (keyof Layout["zones"])[]).flatMap((zoneId) => {
    const campus = findCampusInfo(zoneId);
    if (!campus || !campusIds.includes(zoneId)) return [];
    const zone = zones[zoneId];
    return campus.hubs.flatMap((hub) => {
      const pin = HUB_PINS[hub.id];
      if (!pin) return [];
      return [{ campus, hub, pin, cx: zone.x + (pin.x / 100) * zone.w, cy: zone.y + (pin.y / 100) * zone.h }];
    });
  });

  return (
    <div className={`@container relative w-full overflow-hidden rounded-2xl border border-border bg-elevated ${className}`} style={{ aspectRatio: `${view.w} / ${view.h}` }}>
      <svg viewBox={`0 0 ${view.w} ${view.h}`} className="absolute inset-0 size-full" aria-hidden="true" focusable="false">
        <Road road={road} />
        <Zone id="tiss-main" rect={zones["tiss-main"]} active={campusIds.includes("tiss-main")} />
        <Zone id="tiss-new" rect={zones["tiss-new"]} active={campusIds.includes("tiss-new")} />
      </svg>
      {pins.map(({ campus, hub, pin, cx, cy }) => {
        const selected = hub.id === selectedHubId;
        const current = hub.id === currentHubId;
        return (
          <div
            key={hub.id}
            className="absolute flex -translate-x-1/2 -translate-y-1/2 flex-col items-center"
            style={{ left: pct(cx, view.w), top: pct(cy, view.h) }}
          >
            <button
              type="button"
              tabIndex={interactive ? undefined : -1}
              aria-pressed={interactive ? selected : undefined}
              aria-label={interactive ? pinName(campus, hub.name, current) : undefined}
              onClick={() => onSelect(hub.id)}
              className={`flex size-11 items-center justify-center rounded-full border-2 text-[15px] font-semibold tabular-nums shadow-sm transition-colors ${
                selected
                  ? "border-foreground bg-brand text-foreground"
                  : "border-foreground/70 bg-background text-foreground hover:bg-surface"
              } ${current && !selected ? "ring-2 ring-brand ring-offset-2 ring-offset-elevated" : ""}`}
            >
              <span aria-hidden="true">{pin.mark}</span>
            </button>
            <span
              aria-hidden="true"
              className={`pointer-events-none mt-0.5 hidden whitespace-nowrap rounded bg-background/90 px-1 text-[12px] leading-tight @lg:block ${selected ? "font-semibold" : "text-secondary"}`}
            >
              {hub.name}
            </span>
          </div>
        );
      })}
    </div>
  );
}

function pinName(campus: CampusInfo, hubName: string, current: boolean) {
  return `${labelFor(campus, { name: hubName })}${current ? ", your pickup point" : ""}`;
}

const C = {
  ink: "var(--color-foreground)",
  secondary: "var(--color-secondary)",
  paper: "var(--color-background)",
  surface: "var(--color-surface)",
  line: "var(--color-border-strong)",
  soft: "var(--color-border)",
  leaf: "color-mix(in srgb, var(--color-success) 18%, var(--color-background))",
  leafLine: "color-mix(in srgb, var(--color-success) 35%, var(--color-background))",
  brand: "var(--color-brand)",
};

/** The gap between the campuses: a dashed connector, a north arrow and the reference distance. */
function Road({ road }: { road: Rect & { vertical: boolean } }) {
  const { x, y, w, h } = road;
  const cy = y + h / 2;
  const cx = x + w / 2 - 20;
  return (
    <g>
      <line x1={x + 24} y1={cy} x2={x + w - 64} y2={cy} stroke={C.soft} strokeWidth={2} strokeDasharray="6 8" />
      <text
        x={cx}
        y={cy}
        textAnchor="middle"
        stroke={C.paper}
        strokeWidth={8}
        paintOrder="stroke"
        dominantBaseline="central"
        fontSize={14}
        fontWeight={600}
        fill={C.secondary}
      >
        About 400 m apart

      </text>
      <g transform={`translate(${x + w - 36} ${cy})`}>
        <circle r={16} fill={C.paper} stroke={C.line} strokeWidth={2} />
        <path d="M0 -10 L6 6 L0 3 L-6 6 Z" fill={C.ink} />
        <text y={-22} textAnchor="middle" fontSize={13} fontWeight={700} fill={C.ink}>
          N
        </text>
      </g>
    </g>
  );
}

function Zone({ id, rect, active }: { id: "tiss-main" | "tiss-new"; rect: Rect; active: boolean }) {
  const campus = findCampusInfo(id);
  const title = campus ? campusName(campus) : id === "tiss-main" ? "Main Campus" : "New Campus";
  const { x, y, w, h } = rect;
  // Scenery uses fractions of the zone so both layouts share one drawing.
  const at = (fx: number, fy: number) => ({ x: x + fx * w, y: y + fy * h });
  const block = (fx: number, fy: number, fw: number, fh: number, key: string) => {
    const p = at(fx, fy);
    return <rect key={key} x={p.x} y={p.y} width={fw * w} height={fh * h} rx={8} fill={C.surface} stroke={C.line} />;
  };
  const tree = (fx: number, fy: number, key: string) => {
    const p = at(fx, fy);
    return <circle key={key} cx={p.x} cy={p.y} r={Math.min(w, h) * 0.022} fill={C.leaf} stroke={C.leafLine} />;
  };

  return (
    <g opacity={active ? 1 : 0.45}>
      <rect x={x} y={y} width={w} height={h} rx={32} fill={C.paper} stroke={C.line} strokeWidth={2} />
      {id === "tiss-main" ? (
        <g>
          {/* Quadrangle lawn with paths crossing it. */}
          <rect {...at(0.34, 0.38)} width={0.32 * w} height={0.28 * h} rx={14} fill={C.leaf} stroke={C.line} />
          <line {...pair(at(0.34, 0.52), at(0.66, 0.52))} stroke={C.line} strokeWidth={3} />
          <line {...pair(at(0.5, 0.38), at(0.5, 0.66))} stroke={C.line} strokeWidth={3} />
          {/* Hostels and teaching blocks. */}
          {block(0.3, 0.07, 0.18, 0.08, "h2")}
          {block(0.53, 0.07, 0.18, 0.08, "h3")}
          {block(0.76, 0.24, 0.14, 0.09, "h4")}
          {block(0.1, 0.84, 0.2, 0.07, "h1")}
          {block(0.08, 0.38, 0.16, 0.22, "academic")}
          {block(0.72, 0.46, 0.16, 0.16, "library")}
          {/* Internal road from the main gate. */}
          <path
            d={`M ${at(0.97, 0.82).x} ${at(0.97, 0.82).y} L ${at(0.66, 0.82).x} ${at(0.66, 0.82).y} L ${at(0.5, 0.66).x} ${at(0.5, 0.66).y}`}
            fill="none"
            stroke={C.soft}
            strokeWidth={10}
            strokeLinecap="round"
          />
          {[0.2, 0.28, 0.62, 0.7, 0.88, 0.45].map((fx, i) => tree(fx, i % 2 ? 0.3 : 0.72, `t${i}`))}
        </g>
      ) : (
        <g>
          {/* Amphitheatre: stepped arcs. */}
          {[0.2, 0.15, 0.1].map((r, i) => {
            const c = at(0.52, 0.58);
            const rx = r * w;
            const ry = r * h * 0.8;
            return (
              <path
                key={i}
                d={`M ${c.x - rx} ${c.y} A ${rx} ${ry} 0 0 1 ${c.x + rx} ${c.y}`}
                fill="none"
                stroke={C.line}
                strokeWidth={4}
              />
            );
          })}
          {block(0.66, 0.1, 0.2, 0.1, "h5")}
          {block(0.66, 0.84, 0.22, 0.08, "h6")}
          {block(0.1, 0.12, 0.3, 0.14, "academic")}
          <path
            d={`M ${at(0.0, 0.7).x - 6} ${at(0, 0.7).y} L ${at(0.38, 0.7).x} ${at(0.38, 0.7).y}`}
            fill="none"
            stroke={C.soft}
            strokeWidth={10}
            strokeLinecap="round"
          />
          {[0.3, 0.86, 0.12].map((fx, i) => tree(fx, i === 1 ? 0.5 : 0.4 + i * 0.05, `t${i}`))}
        </g>
      )}
      <text x={x + 24} y={y + 36} fontSize={20} fontWeight={700} fill={C.ink}>
        {title}
      </text>
    </g>
  );
}

function pair(a: { x: number; y: number }, b: { x: number; y: number }) {
  return { x1: a.x, y1: a.y, x2: b.x, y2: b.y };
}
