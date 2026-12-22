"use client";

import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { ArrowRight, Check, ExternalLink, MapPin, UtensilsCrossed } from "lucide-react";
import { CampusArt } from "@/components/onboarding/campus-illustrations";
import { DEMO_MEAL_SPECS, DEMO_ROUTINE_SPECS } from "@/lib/demo/tiss-scenario";
import { formatMinutes, parseHHmm } from "@/lib/client/zero-wait-api";
import { DemoBadge } from "@/components/demo-badge";
import { usePools } from "@/components/pools/pools-provider";
import { usePreferences } from "@/components/use-preferences";
import { TISS_DEFAULT } from "@/lib/client/campus";
import { CampusMap } from "./campus-map";
import {
  MAPPED_CAMPUS_IDS,
  TISS_DIRECTIONS_URL,
  campusName,
  findCampusInfo,
  hubDescription,
  labelFor,
  locate,
  type CampusInfo,
  type HubInfo,
} from "./campus-data";
import { SwitchImpactNotice, useSwitchImpact } from "./switch-impact";

const mapped = (hubId: string | null | undefined) => {
  const found = hubId ? locate(hubId) : null;
  return found && (MAPPED_CAMPUS_IDS as readonly string[]).includes(found.campus.id) ? found : null;
};

export function CampusView() {
  const { state } = usePreferences();
  const params = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const currentHubId = state.status === "ready" ? state.preferences.hubId : null;

  const fromUrl = mapped(params.get("hub"))?.hub.id ?? null;
  const [picked, setPicked] = useState<string | null>(null);
  const selectedId = picked ?? fromUrl ?? mapped(currentHubId)?.hub.id ?? TISS_DEFAULT.hubId;
  const selected = mapped(selectedId);
  const panelHeadingRef = useRef<HTMLHeadingElement>(null);
  const focusPanel = useRef(false);

  useEffect(() => {
    if (focusPanel.current) {
      focusPanel.current = false;
      panelHeadingRef.current?.focus();
    }
  }, [selectedId]);

  const select = (hubId: string, moveFocus: boolean) => {
    focusPanel.current = moveFocus;
    setPicked(hubId);
    router.replace(`${pathname}?hub=${encodeURIComponent(hubId)}`, { scroll: false });
  };

  const campuses = MAPPED_CAMPUS_IDS.map((id) => findCampusInfo(id)).filter((c): c is CampusInfo => Boolean(c));

  if (campuses.length === 0) {
    return (
      <div className="max-w-xl">
        <h1 className="text-3xl font-semibold tracking-tight">Campus map</h1>
        <p className="mt-3 text-[15px] text-secondary">The TISS campus map isn&apos;t available right now.</p>
      </div>
    );
  }

  return (
    <div>
      <header className="max-w-3xl">
        <h1 className="flex flex-wrap items-center gap-3 text-3xl font-semibold tracking-tight sm:text-4xl">
          Campus map
          <DemoBadge label="Schematic" />
        </h1>
        <p className="mt-2 text-[17px] leading-relaxed text-secondary">
          Eleven proposed pickup points across TISS Mumbai&apos;s Main Campus and New Campus. No one&apos;s location is shown.
        </p>
        <a
          href={TISS_DIRECTIONS_URL}
          target="_blank"
          rel="noopener noreferrer"
          className="mt-3 inline-flex min-h-11 items-center gap-1.5 text-[15px] font-medium underline underline-offset-4 hover:text-secondary"
        >
          Directions to TISS (institution address)
          <ExternalLink aria-hidden="true" className="size-4" />
          <span className="sr-only">, opens Google Maps in a new tab</span>
        </a>
      </header>

      <CampusChooser
        campuses={campuses}
        selectedCampusId={selected?.campus.id ?? null}
        onSelect={(campus) => {
          const first = campus.hubs[0];
          if (first) select(first.id, false);
        }}
      />

      <div className="mt-6 grid gap-6 lg:grid-cols-[minmax(0,3fr)_minmax(320px,2fr)] lg:items-start">
        <CampusMap
          campusIds={MAPPED_CAMPUS_IDS}
          selectedHubId={selected?.hub.id ?? null}
          currentHubId={currentHubId}
          onSelect={(id) => select(id, false)}
          label="TISS Mumbai campus map, schematic, not to scale. Pickup points"
        />
        {selected ? (
          <HubPanel key={selected.hub.id} campus={selected.campus} hub={selected.hub} headingRef={panelHeadingRef} />
        ) : null}
      </div>

      <PublicDining />

      <section aria-labelledby="hub-list-title" className="mt-10 max-w-3xl">
        <h2 id="hub-list-title" className="text-2xl font-semibold tracking-tight">
          All pickup points
        </h2>
        <p className="mt-1 text-[15px] text-secondary">The same points as the map, as a list.</p>
        {campuses.map((campus) => (
          <section key={campus.id} aria-labelledby={`list-${campus.id}`} className="mt-6">
            <h3 id={`list-${campus.id}`} className="text-lg font-semibold">
              {campusName(campus)}
              {campus.officialName && campus.officialName !== campusName(campus) ? (
                <span className="ml-2 text-sm font-normal text-secondary">{campus.officialName}</span>
              ) : null}
            </h3>
            <ul className="mt-2 divide-y divide-border rounded-xl border border-border">
              {campus.hubs.map((hub) => {
                const isSelected = hub.id === selected?.hub.id;
                return (
                  <li key={hub.id}>
                    <button
                      type="button"
                      aria-pressed={isSelected}
                      onClick={() => select(hub.id, true)}
                      className={`flex w-full items-start gap-3 px-4 py-3 text-left transition-colors hover:bg-elevated ${isSelected ? "bg-elevated" : ""}`}
                    >
                      <MapPin aria-hidden="true" className={`mt-0.5 size-5 shrink-0 ${isSelected ? "text-brand" : "text-secondary"}`} />
                      <span className="min-w-0 flex-1">
                        <span className="block text-base font-semibold">{labelFor(campus, hub)}</span>
                        <span className="mt-0.5 block text-sm text-secondary">{hubDescription(hub)}</span>
                      </span>
                      {hub.id === currentHubId ? (
                        <span className="mt-0.5 flex shrink-0 items-center gap-1 text-sm font-medium">
                          <Check aria-hidden="true" className="size-4 text-brand" strokeWidth={2.5} />
                          Yours
                        </span>
                      ) : null}
                    </button>
                  </li>
                );
              })}
            </ul>
          </section>
        ))}
      </section>
    </div>
  );
}

// ---------------------------------------------------------------------------

type PanelProps = { campus: CampusInfo; hub: HubInfo; headingRef: React.Ref<HTMLHeadingElement> };

function HubPanel({ campus, hub, headingRef }: PanelProps) {
  const label = labelFor(campus, hub);
  const { state, mode, save } = usePreferences();
  const isCurrent = state.status === "ready" && state.preferences.hubId === hub.id;
  const impact = useSwitchImpact(hub.id);
  const [confirming, setConfirming] = useState(false);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<{ tone: "ok" | "error"; text: string } | null>(null);
  const confirmRef = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    if (confirming) confirmRef.current?.focus();
  }, [confirming]);

  const canSave = mode === "demo" || mode === "account";

  const apply = async () => {
    const base = state.status === "ready" ? state.preferences : { dietary: null, budgetPaise: null };
    setSaving(true);
    setMessage(null);
    const result = await save({ dietary: base.dietary, budgetPaise: base.budgetPaise, campusId: campus.id, hubId: hub.id });
    setSaving(false);
    setConfirming(false);
    setMessage(result.ok ? { tone: "ok", text: `Pickup point set to ${label}.` } : { tone: "error", text: result.message });
  };

  return (
    <section aria-labelledby={`panel-${hub.id}`} className="rounded-2xl border border-border p-5 lg:sticky lg:top-24">
      <p className="text-[13px] font-medium text-secondary">Selected pickup point</p>
      <h2 id={`panel-${hub.id}`} ref={headingRef} tabIndex={-1} className="mt-1 text-2xl font-semibold tracking-tight focus:outline-none">
        {label}
      </h2>
      <p className="mt-1 text-[15px] text-secondary">{hubDescription(hub)}</p>
      {isCurrent ? (
        <p className="mt-2 inline-flex items-center gap-1.5 text-[15px] font-medium">
          <Check aria-hidden="true" className="size-4 text-brand" strokeWidth={2.5} />
          Your pickup point
        </p>
      ) : null}

      <dl className="mt-5 divide-y divide-border border-y border-border text-[15px]">
        <div className="py-3">
          <dt className="font-semibold">Active pools</dt>
          <dd className="mt-0.5 text-secondary">
            <PoolCount hubId={hub.id} />
          </dd>
        </div>
        <div className="py-3">
          <dt className="font-semibold">Zero-Wait windows</dt>
          <dd className="mt-0.5 text-secondary">
            Plan a pickup around your break.{" "}
            <Link href={`/zero-wait?hub=${encodeURIComponent(hub.id)}`} className="inline-flex min-h-11 items-center font-medium text-foreground underline underline-offset-4">
              See windows at {hub.name}
            </Link>
          </dd>
        </div>
        {routinesAt(hub.id).length > 0 ? (
          <div className="py-3">
            <dt className="flex items-center gap-2 font-semibold">
              Scheduled opportunities <DemoBadge label="Simulated" />
            </dt>
            <dd className="mt-1 text-secondary">
              <ul className="space-y-0.5">
                {routinesAt(hub.id).map((r) => (
                  <li key={r.id}>
                    {r.name} · <span className="tabular-nums">{formatMinutes(parseHHmm(r.time) ?? 0)}</span>
                  </li>
                ))}
              </ul>
              <Link href="/routines" className="inline-flex min-h-11 items-center font-medium text-foreground underline underline-offset-4">
                Set up a routine
              </Link>
            </dd>
          </div>
        ) : null}
        <div className="py-3">
            <dt className="font-semibold">DineTogether</dt>
            <dd className="mt-0.5 text-secondary">
              {mealsAt(hub.id).length > 0
                ? `${mealsAt(hub.id).map((m) => m.title).join(", ")} nearby, at a public venue.`
                : "Meetups are hosted only at public venues such as dining halls."}{" "}
              <Link href="/dine-together" className="inline-flex min-h-11 items-center font-medium text-foreground underline underline-offset-4">
                Browse DineTogether
              </Link>
            </dd>
          </div>
      </dl>

      <div className="mt-5">
        {isCurrent ? null : !canSave ? (
          <Link
            href="/login?next=/campus"
            className="inline-flex h-12 items-center gap-2 rounded-xl bg-foreground px-5 text-base font-semibold text-background hover:bg-foreground/85"
          >
            Sign in or try demo to choose <ArrowRight aria-hidden="true" className="size-4" />
          </Link>
        ) : confirming ? (
          <div className="space-y-3">
            <h3 ref={confirmRef} tabIndex={-1} className="text-lg font-semibold focus:outline-none">
              Switch to {label}?
            </h3>
            <SwitchImpactNotice impact={impact} />
            <div className="flex flex-wrap gap-3">
              <button
                type="button"
                disabled={saving}
                onClick={() => void apply()}
                className="inline-flex h-12 items-center rounded-xl bg-foreground px-5 text-base font-semibold text-background hover:bg-foreground/85 disabled:cursor-wait disabled:opacity-70"
              >
                {saving ? "Saving…" : "Switch and save"}
              </button>
              <button
                type="button"
                onClick={() => setConfirming(false)}
                className="inline-flex h-12 items-center rounded-xl border border-border-strong px-5 text-base font-semibold hover:border-foreground"
              >
                Keep {impact.fromLabel}
              </button>
            </div>
          </div>
        ) : (
          <button
            type="button"
            disabled={saving}
            onClick={() => (impact.hasConflict ? setConfirming(true) : void apply())}
            className="inline-flex h-12 w-full items-center justify-center rounded-xl bg-foreground px-5 text-base font-semibold text-background hover:bg-foreground/85 disabled:cursor-wait disabled:opacity-70 sm:w-auto"
          >
            {saving ? "Saving…" : "Set as my pickup point"}
          </button>
        )}
        <p role="status" className={`mt-3 text-sm empty:hidden ${message?.tone === "error" ? "text-error" : "text-foreground"}`}>
          {message?.text ?? ""}
        </p>
      </div>
    </section>
  );
}

type CountState = { status: "loading" } | { status: "error" } | { status: "ready"; count: number };

/** Aggregate count only: no names, carts or positions. */
function PoolCount({ hubId }: { hubId: string }) {
  const { adapter } = usePools();
  const [result, setResult] = useState<{ hubId: string; state: CountState } | null>(null);

  useEffect(() => {
    if (!adapter) return;
    let cancelled = false;
    adapter.list(hubId).then(
      ({ pools }) => {
        if (!cancelled) setResult({ hubId, state: { status: "ready", count: pools.filter((p) => p.status === "OPEN").length } });
      },
      () => {
        if (!cancelled) setResult({ hubId, state: { status: "error" } });
      },
    );
    return () => {
      cancelled = true;
    };
  }, [adapter, hubId]);

  if (!adapter) return <>Sign in or try the demo to see pools.</>;
  const state: CountState = result?.hubId === hubId ? result.state : { status: "loading" };
  if (state.status === "loading") return <span aria-busy="true">Checking pools…</span>;
  if (state.status === "error") return <>Couldn&apos;t load pools right now.</>;
  const simulated = adapter.kind === "demo" ? " (simulated)" : "";
  return (
    <>
      {state.count === 0 ? "No active pools right now" : `${state.count} active ${state.count === 1 ? "pool" : "pools"}`}
      {simulated}
    </>
  );
}

// ---------------------------------------------------------------------------

const routinesAt = (hubId: string) => DEMO_ROUTINE_SPECS.filter((r) => r.hubId === hubId);
const mealsAt = (hubId: string) => DEMO_MEAL_SPECS.filter((m) => m.hubId === hubId);

/** Main Campus first, then New Campus, each with an original illustration. */
function CampusChooser({
  campuses,
  selectedCampusId,
  onSelect,
}: {
  campuses: CampusInfo[];
  selectedCampusId: string | null;
  onSelect: (campus: CampusInfo) => void;
}) {
  return (
    <div role="group" aria-label="Choose a campus" className="mt-6 grid gap-3 sm:grid-cols-2">
      {campuses.map((campus) => {
        const selected = campus.id === selectedCampusId;
        return (
          <button
            key={campus.id}
            type="button"
            aria-pressed={selected}
            onClick={() => onSelect(campus)}
            className={`grid grid-cols-[minmax(0,1fr)_8rem] items-center gap-3 rounded-2xl border p-4 text-left transition-colors sm:grid-cols-[minmax(0,1fr)_10rem] ${
              selected ? "border-foreground bg-raised" : "border-border hover:border-border-strong"
            }`}
          >
            <span className="min-w-0">
              <span className="block text-lg font-semibold tracking-tight">{campusName(campus)}</span>
              {campus.officialName && campus.officialName !== campusName(campus) ? (
                <span className="block text-sm text-secondary">{campus.officialName}</span>
              ) : null}
              <span className="mt-1 block text-sm text-secondary">
                {campus.hubs.length} pickup points · {campus.id === "tiss-main" ? "north" : "south"}
              </span>
            </span>
            <CampusArt campusId={campus.id} className="h-16 w-full sm:h-20" />
          </button>
        );
      })}
    </div>
  );
}

function startsLabel(spec: (typeof DEMO_MEAL_SPECS)[number], startedAt: string | null): string | null {
  if (!startedAt) return null;
  const start = Date.parse(startedAt) + spec.startsInMinutes * 60_000;
  if (Number.isNaN(start)) return null;
  return new Intl.DateTimeFormat("en-IN", { timeZone: "Asia/Kolkata", weekday: "short", hour: "numeric", minute: "2-digit" }).format(start);
}

/** Public dining venues from the TISS demo scenario. Venues are general areas only. */
function PublicDining() {
  const [startedAt, setStartedAt] = useState<string | null>(null);
  useEffect(() => {
    try {
      const raw = JSON.parse(window.localStorage.getItem("quad:demo-scenario") ?? "null") as { startedAt?: string } | null;
      // eslint-disable-next-line react-hooks/set-state-in-effect -- one-time read from browser storage
      if (typeof raw?.startedAt === "string") setStartedAt(raw.startedAt);
    } catch {
      // No stored scenario: show venues without times.
    }
  }, []);
  return (
    <section aria-labelledby="dining-title" className="mt-10">
      <h2 id="dining-title" className="flex flex-wrap items-center gap-2 text-2xl font-semibold tracking-tight">
        Public dining venues
        <DemoBadge label="Simulated" />
      </h2>
      <p className="mt-1 text-[15px] text-secondary">DineTogether meets only at public venues.</p>
      <ul className="mt-4 grid gap-3 sm:grid-cols-2">
        {DEMO_MEAL_SPECS.map((meal) => {
          const where = locate(meal.hubId);
          const when = startsLabel(meal, startedAt);
          return (
            <li key={meal.id}>
              <Link
                href="/dine-together"
                className="flex h-full gap-3 rounded-2xl border border-border p-4 transition-colors hover:border-border-strong"
              >
                <span aria-hidden="true" className="flex size-11 shrink-0 items-center justify-center rounded-xl bg-surface text-brand-text">
                  <UtensilsCrossed className="size-5" />
                </span>
                <span className="min-w-0">
                  <span className="block font-semibold">{meal.title}</span>
                  <span className="block text-sm text-secondary">
                    {where ? labelFor(where.campus, where.hub) : meal.venue} · {meal.venue}
                  </span>
                  <span className="mt-1 block text-sm text-secondary tabular-nums">
                    {when ? `${when} · ` : ""}
                    {meal.joined} of {meal.capacity} seats · {meal.hostName}
                  </span>
                </span>
              </Link>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
