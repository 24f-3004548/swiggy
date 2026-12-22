"use client";

import { hubLabelById } from "@/lib/client/campus";
import { useSearchParams } from "next/navigation";
import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { ArrowUp, History, RotateCcw, Search, TriangleAlert } from "lucide-react";
import { DemoBadge } from "@/components/demo-badge";
import { useMarketplace } from "@/components/marketplace/marketplace-provider";
import { RequireHub } from "@/components/marketplace/require-hub";
import { usePools } from "@/components/pools/pools-provider";
import { StatePanel } from "@/components/ui/state-panel";
import { usePreferences } from "@/components/use-preferences";
import { api } from "@/lib/client/api";
import {
  GUIDE_QUERY_MAX_LENGTH,
  type GuideAction,
  type GuideRequest,
  type GuideSuggestion,
} from "@/lib/client/guide-types";
import type { Hub } from "@/lib/demo/fixture";
import { formatRupees } from "@/lib/demo/format";
import { BUDGET_OPTIONS_PAISE, DIETARY_OPTIONS } from "@/lib/demo/preferences";
import { Mascot, type MascotMood } from "@/components/mascots/mascot";
import {
  CampusIntel,
  CampusMismatchNotice,
  HubChoice,
  TISS_STARTERS,
  followUpsWithoutHubChoice,
} from "./campus-intel";
import { GuideResultCard } from "./guide-result-card";
import { guideDraftKey, useFoodGuide, type Turn } from "./use-food-guide";
import { useKeyboardInset } from "./use-keyboard-inset";

/** Shown only if the suggestions endpoint can't be reached. Prompts, not answers. */
const FALLBACK_SUGGESTIONS: GuideSuggestion[] = [
  { label: "Filling under ₹150", query: "Find something filling under ₹150" },
  { label: "150 ke andar spicy", query: "Bhai 150 ke andar kuch spicy bata" },
  { label: "Veg under ₹200", query: "Show vegetarian meals under ₹200" },
  { label: "With my roommate", query: "What can I order with my roommate?" },
  { label: "Pool with zero delivery", query: "Find me a pool with zero delivery" },
];

export function FoodGuideSkeleton() {
  return (
    <div aria-busy="true" aria-label="Loading Food Guide" className="motion-safe:animate-pulse">
      <div className="h-9 w-48 rounded-lg bg-surface" />
      <div className="mt-6 h-14 rounded-2xl bg-surface" />
      <div className="mt-6 flex gap-2">
        {Array.from({ length: 4 }, (_, i) => (
          <div key={i} className="h-10 w-28 rounded-full bg-surface" />
        ))}
      </div>
    </div>
  );
}

export function FoodGuideView() {
  const { mode, accountId } = usePreferences();
  const storageScope = mode === "account" ? `account:${accountId ?? "unknown"}` : "demo";
  return (
    <RequireHub fallback={<FoodGuideSkeleton />}>
      {({ campus, hub }) => (
        <FoodGuide
          key={`${storageScope}:${hub.id}`}
          hub={hub}
          campusPrompts={campus.institutionId === "tiss-mumbai" ? TISS_STARTERS : []}
          mode={mode === "account" ? "account" : "demo"}
          storageScope={storageScope}
        />
      )}
    </RequireHub>
  );
}

function ResultSkeleton() {
  return (
    <div aria-hidden="true" className="grid gap-4 motion-safe:animate-pulse sm:grid-cols-2 xl:grid-cols-3">
      {Array.from({ length: 3 }, (_, i) => (
        <div key={i} className="rounded-2xl border border-border p-5">
          <div className="flex gap-4">
            <div className="size-20 rounded-xl bg-surface" />
            <div className="flex-1 space-y-2">
              <div className="h-3 w-24 rounded bg-surface" />
              <div className="h-5 w-40 rounded bg-surface" />
              <div className="h-3 w-32 rounded bg-surface" />
            </div>
          </div>
          <div className="mt-4 grid grid-cols-2 gap-2">
            <div className="h-16 rounded-xl bg-surface" />
            <div className="h-16 rounded-xl bg-surface" />
          </div>
        </div>
      ))}
    </div>
  );
}

function FoodGuide({
  hub,
  campusPrompts,
  mode,
  storageScope,
}: {
  hub: Hub;
  campusPrompts: GuideSuggestion[];
  mode: "demo" | "account";
  storageScope: string;
}) {
  const { list } = usePools();
  const { catalog, cart } = useMarketplace();
  const params = useSearchParams();
  const guideMode = mode;

  // Latest pools and cart, read at send time so hints are never stale.
  const latest = useRef({ list, cart });
  useEffect(() => {
    latest.current = { list, cart };
  }, [list, cart]);
  const demoContext = useCallback((): GuideRequest["demo"] => {
    const { list: l, cart: c } = latest.current;
    return {
      pools:
        l.status === "ready"
          ? l.pools.map((p) => ({
              id: p.id,
              restaurantId: p.restaurantId,
              hubId: p.hubId,
              status: p.status,
              participants: p.participants,
              capacity: p.capacity,
              closesAt: p.closesAt,
              joined: p.joined,
            }))
          : [],
      cartRestaurantId: c.status === "ready" && c.lines.length > 0 ? c.restaurantId : null,
    };
  }, []);

  const guide = useFoodGuide(guideMode, hub.id, storageScope, demoContext);
  const [suggestions, setSuggestions] = useState<GuideSuggestion[] | null>(null);
  const latestTurnRef = useRef<HTMLElement>(null);

  useEffect(() => {
    let cancelled = false;
    api.getGuideSuggestions(hub.id).then(
      (data) => !cancelled && setSuggestions(data.suggestions.length > 0 ? data.suggestions : FALLBACK_SUGGESTIONS),
      () => !cancelled && setSuggestions(FALLBACK_SUGGESTIONS),
    );
    return () => {
      cancelled = true;
    };
  }, [hub.id]);

  // A ?q= from another page is asked once, then removed so reloads don't repeat it.
  const askedFromUrl = useRef(false);
  const { ask, hydrated } = guide;
  useEffect(() => {
    const q = params.get("q");
    if (!hydrated || askedFromUrl.current || !q) return;
    askedFromUrl.current = true;
    ask(q);
    // Native replaceState updates the URL without a navigation that would remount this view.
    window.history.replaceState(null, "", "/food-guide");
  }, [hydrated, params, ask]);

  const turnCount = guide.turns.length;
  useEffect(() => {
    if (turnCount === 0) return;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    latestTurnRef.current?.scrollIntoView({ behavior: reduce ? "auto" : "smooth", block: "start" });
  }, [turnCount]);

  const latestTurn = guide.turns.at(-1);
  const earlier = guide.turns.slice(0, -1);
  const categories =
    catalog.status === "ready"
      ? [...new Set(catalog.catalog.restaurants.flatMap((r) => r.cuisines))].sort((a, b) => a.localeCompare(b)).slice(0, 8)
      : [];
  const demoBadge = latestTurn?.response ? latestTurn.response.source === "demo" : guideMode === "demo";

  return (
    <div className="pb-[calc(var(--nav-height)+env(safe-area-inset-bottom)+6rem)] lg:pb-0">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="flex flex-wrap items-center gap-3 text-3xl font-semibold tracking-tight sm:text-4xl">
            Food Guide
            {demoBadge ? <DemoBadge label="Demo results" /> : null}
          </h1>
          <p className="mt-1.5 max-w-xl text-[15px] text-secondary">
            Ask for a meal at {hubLabelById(hub.id)} in English, Hindi or Hinglish. Prices and pool savings are worked out from the
            menu, never by the Guide.
          </p>
        </div>
        {turnCount > 0 ? (
          <button
            type="button"
            onClick={guide.clear}
            className="inline-flex h-11 items-center gap-2 rounded-xl border border-border-strong px-4 text-[15px] font-semibold hover:border-foreground"
          >
            <RotateCcw aria-hidden="true" className="size-4" />
            New search
          </button>
        ) : null}
      </header>

      <Composer draftKey={guideDraftKey(storageScope, hub.id)} onAsk={guide.ask} />

      {turnCount === 0 ? (
        <StartPanel
          suggestions={suggestions}
          campusPrompts={campusPrompts}
          recents={guide.hydrated ? guide.recents : []}
          categories={categories}
          onAsk={guide.ask}
          onClearRecents={guide.clearRecents}
        />
      ) : (
        <div className="mt-8 space-y-8">
          {earlier.length > 0 ? (
            <section aria-labelledby="earlier-title">
              <h2 id="earlier-title" className="text-sm font-medium text-secondary">
                Earlier in this search
              </h2>
              <ol className="mt-2 flex flex-wrap gap-2">
                {earlier.map((t) => (
                  <li key={t.id} className="rounded-full bg-elevated px-3 py-1.5 text-sm">
                    “{t.query}”
                    {t.response ? <span className="text-secondary"> · {t.response.results.length} results</span> : null}
                  </li>
                ))}
              </ol>
            </section>
          ) : null}
          {latestTurn ? (
            <TurnView
              ref={latestTurnRef}
              turn={latestTurn}
              hubId={hub.id}
              demoScope={mode === "demo" ? "demo" : null}
              onAsk={guide.ask}
              onRetry={() => guide.retry(latestTurn.id)}
              onClear={guide.clear}
              onAction={(action, itemId) =>
                latestTurn.response && guide.track(latestTurn.response.queryId, action, itemId)
              }
            />
          ) : null}
        </div>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------

function Composer({ onAsk, draftKey }: { onAsk: (query: string) => boolean; draftKey: string }) {
  const inset = useKeyboardInset();
  const inputRef = useRef<HTMLInputElement>(null);
  const [draft, setDraft] = useState("");

  // The draft survives navigation and failed requests within this tab.
  useEffect(() => {
    try {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- one-time restore from browser storage
      setDraft(window.sessionStorage.getItem(draftKey) ?? "");
    } catch {
      // Ignore.
    }
  }, [draftKey]);
  const update = (value: string) => {
    setDraft(value);
    try {
      window.sessionStorage.setItem(draftKey, value);
    } catch {
      // Ignore.
    }
  };

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!onAsk(draft)) {
      inputRef.current?.focus();
      return;
    }
    update("");
    // On touch screens, dismiss the keyboard so the answer is visible.
    if (window.matchMedia("(pointer: coarse)").matches) inputRef.current?.blur();
  };

  const near = draft.length > GUIDE_QUERY_MAX_LENGTH - 30;

  return (
    <form
      role="search"
      aria-label="Ask Food Guide"
      onSubmit={submit}
      style={{ ["--composer-bottom" as string]: inset > 0 ? `${inset}px` : "calc(var(--nav-height) + env(safe-area-inset-bottom))" }}
      className="fixed inset-x-0 bottom-(--composer-bottom) z-20 border-t border-border bg-background px-4 py-3 sm:px-6 lg:sticky lg:top-[calc(var(--nav-height)+0.75rem)] lg:bottom-auto lg:z-10 lg:mt-6 lg:border-0 lg:px-0 lg:py-0"
    >
      <div className="relative mx-auto max-w-3xl lg:mx-0">
        <Search aria-hidden="true" className="pointer-events-none absolute top-1/2 left-4 size-5 -translate-y-1/2 text-secondary" />
        <input
          ref={inputRef}
          type="text"
          name="q"
          value={draft}
          onChange={(e) => update(e.target.value.slice(0, GUIDE_QUERY_MAX_LENGTH))}
          enterKeyHint="search"
          autoComplete="off"
          aria-label="Tell Food Guide what you're craving"
          aria-describedby={near ? "composer-count" : undefined}
          placeholder="Tell us what you're craving"
          className="h-14 w-full rounded-2xl border border-border-strong bg-background pr-16 pl-12 text-base shadow-[0_1px_2px_rgb(20_20_20/0.04)] placeholder:text-secondary focus:border-foreground focus:outline-none"
        />
        <button
          type="submit"
          // Not disabled while loading: a newer question replaces an obsolete one.
          disabled={draft.trim() === ""}
          className="absolute top-1/2 right-2 flex size-11 -translate-y-1/2 items-center justify-center rounded-xl bg-foreground text-background transition-colors hover:bg-foreground/85 disabled:bg-surface disabled:text-secondary"
        >
          <ArrowUp aria-hidden="true" className="size-5" strokeWidth={2.5} />
          <span className="sr-only">Ask</span>
        </button>
      </div>
      {near ? (
        <p id="composer-count" className="mx-auto mt-1 max-w-3xl text-right text-xs text-secondary tabular-nums lg:mx-0">
          {draft.length} / {GUIDE_QUERY_MAX_LENGTH}
        </p>
      ) : null}
    </form>
  );
}

function Chip({ children, onClick, pressed }: { children: React.ReactNode; onClick: () => void; pressed?: boolean }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={pressed}
      className={`inline-flex h-10 shrink-0 items-center rounded-full border px-4 text-[15px] transition-colors ${
        pressed ? "border-foreground bg-foreground text-background" : "border-border hover:border-foreground active:bg-surface"
      }`}
    >
      {children}
    </button>
  );
}

function ChipRow({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div role="group" aria-label={label}>
      <h3 className="text-sm font-medium text-secondary">{label}</h3>
      <div className="-mx-4 mt-2 flex gap-2 overflow-x-auto px-4 pb-1 sm:mx-0 sm:flex-wrap sm:px-0">{children}</div>
    </div>
  );
}

function StartPanel({
  suggestions,
  campusPrompts,
  recents,
  categories,
  onAsk,
  onClearRecents,
}: {
  suggestions: GuideSuggestion[] | null;
  campusPrompts: GuideSuggestion[];
  recents: string[];
  categories: string[];
  onAsk: (query: string) => boolean;
  onClearRecents: () => void;
}) {
  return (
    <div className="mt-8 space-y-8">
      <section aria-labelledby="try-title">
        <h2 id="try-title" className="text-lg font-semibold tracking-tight">
          Try asking
        </h2>
        {suggestions ? (
          <ul className="mt-3 grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
            {suggestions.map((s) => (
              <li key={s.query}>
                <button
                  type="button"
                  onClick={() => onAsk(s.query)}
                  className="flex min-h-14 w-full items-center rounded-xl border border-border px-4 py-3 text-left text-[15px] transition-colors hover:border-foreground active:bg-surface"
                >
                  {s.query}
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <div aria-hidden="true" className="mt-3 grid gap-2 motion-safe:animate-pulse sm:grid-cols-2 xl:grid-cols-3">
            {Array.from({ length: 4 }, (_, i) => (
              <div key={i} className="h-14 rounded-xl bg-surface" />
            ))}
          </div>
        )}
      </section>

      {campusPrompts.length > 0 ? (
        <section aria-labelledby="campus-prompts-title">
          <h2 id="campus-prompts-title" className="text-lg font-semibold tracking-tight">
            Around campus
          </h2>
          <ul className="-mx-4 mt-3 flex gap-2 overflow-x-auto px-4 pb-1 sm:mx-0 sm:flex-wrap sm:px-0">
            {campusPrompts.map((s) => (
              <li key={s.query} className="shrink-0">
                <button
                  type="button"
                  onClick={() => onAsk(s.query)}
                  className="inline-flex min-h-11 items-center rounded-full border border-border px-4 py-2 text-left text-[15px] transition-colors hover:border-foreground active:bg-surface"
                >
                  {s.query}
                </button>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {recents.length > 0 ? (
        <section aria-labelledby="recent-title">
          <div className="flex items-center justify-between gap-3">
            <h2 id="recent-title" className="text-lg font-semibold tracking-tight">
              Recent searches
            </h2>
            <button type="button" onClick={onClearRecents} className="h-10 text-sm font-medium underline underline-offset-4">
              Clear recent
            </button>
          </div>
          <ul className="mt-2 divide-y divide-border">
            {recents.map((q) => (
              <li key={q}>
                <button
                  type="button"
                  onClick={() => onAsk(q)}
                  className="flex min-h-12 w-full items-center gap-3 py-2 text-left text-[15px] hover:text-secondary"
                >
                  <History aria-hidden="true" className="size-4 shrink-0 text-secondary" />
                  {q}
                </button>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      <section aria-labelledby="filters-title" className="space-y-5">
        <h2 id="filters-title" className="text-lg font-semibold tracking-tight">
          Start from a filter
        </h2>
        <QuickFilters categories={categories} onAsk={onAsk} />
      </section>
    </div>
  );
}

function QuickFilters({ categories, onAsk }: { categories: string[]; onAsk: (query: string) => boolean }) {
  return (
    <>
      <ChipRow label="Budget">
        {BUDGET_OPTIONS_PAISE.map((p) => (
          <Chip key={p} onClick={() => onAsk(`Under ${formatRupees(p)}`)}>
            Under {formatRupees(p)}
          </Chip>
        ))}
      </ChipRow>
      <ChipRow label="Dietary">
        {DIETARY_OPTIONS.map((o) => (
          <Chip key={o.id} onClick={() => onAsk(`Make it ${o.label.toLowerCase()}`)}>
            {o.label}
          </Chip>
        ))}
      </ChipRow>
      <ChipRow label="Cravings">
        <Chip onClick={() => onAsk("Something spicy")}>Spicy</Chip>
        <Chip onClick={() => onAsk("Something high protein")}>High protein</Chip>
        <Chip onClick={() => onAsk("Something filling")}>Filling</Chip>
        <Chip onClick={() => onAsk("Only meals with a pool")}>Pool available</Chip>
        {categories.map((c) => (
          <Chip key={c} onClick={() => onAsk(c)}>
            {c}
          </Chip>
        ))}
      </ChipRow>
    </>
  );
}

// ---------------------------------------------------------------------------

type TurnProps = {
  turn: Turn;
  hubId: string;
  demoScope: string | null;
  onAsk: (query: string) => boolean;
  onRetry: () => void;
  onClear: () => void;
  onAction: (action: GuideAction, itemId: string) => void;
  ref: React.Ref<HTMLElement>;
};

/** Chai thinks while loading and celebrates briefly when results arrive in this view. Never on errors. */
function useGuideMascotMood(turn: Turn): MascotMood | null {
  const [celebrating, setCelebrating] = useState<string | null>(null);
  const seenLoading = useRef<string | null>(null);
  const hasResults = (turn.response?.results.length ?? 0) > 0;
  useEffect(() => {
    if (turn.status === "loading") {
      seenLoading.current = turn.id;
      return;
    }
    // Only a turn that loaded here celebrates; restored turns stay calm.
    if (turn.status !== "done" || seenLoading.current !== turn.id || !hasResults) return;
    seenLoading.current = null;
    setCelebrating(turn.id);
    const timer = window.setTimeout(() => setCelebrating(null), 2400);
    return () => window.clearTimeout(timer);
  }, [turn.id, turn.status, hasResults]);
  if (turn.status === "error") return null;
  if (turn.status === "loading") return "think";
  return celebrating === turn.id ? "celebrate" : "idle";
}

function TurnView({ turn, hubId, demoScope, onAsk, onRetry, onClear, onAction, ref }: TurnProps) {
  const { catalog } = useMarketplace();
  const { list } = usePools();
  const r = turn.response;
  const pools = list.status === "ready" ? list.pools : [];
  const mood = useGuideMascotMood(turn);

  return (
    <section ref={ref} aria-labelledby="answer-title" className="scroll-mt-[calc(var(--nav-height)+6rem)]">
      <div className="flex items-center gap-3">
        <div className="min-w-0 flex-1">
          <p className="text-sm text-secondary">You asked</p>
          <h2 id="answer-title" className="text-xl font-semibold tracking-tight">
            “{turn.query}”
          </h2>
        </div>
        {/* Fixed 56px box so the heading never shifts as the mascot appears or leaves. */}
        <span aria-hidden="true" className="size-14 shrink-0">
          {mood ? <Mascot character="chai" mood={mood} size={56} /> : null}
        </span>
      </div>

      {turn.status === "loading" ? (
        <div className="mt-5">
          <p role="status" className="mb-4 text-[15px] text-secondary">
            Finding meals at your hub…
          </p>
          <ResultSkeleton />
        </div>
      ) : turn.status === "error" ? (
        <div className="mt-5">
          <StatePanel
            tone="error"
            title="Food Guide couldn't answer"
            body={turn.error}
            action={{ label: "Try again", onClick: onRetry }}
            secondary={{ label: "Browse Explore", href: "/explore" }}
          />
        </div>
      ) : r ? (
        <div className="mt-4">
          {r.understood.length > 0 ? (
            <ul aria-label="Filters applied" className="flex flex-wrap gap-1.5">
              {r.understood.map((label) => (
                <li key={label} className="rounded-full bg-surface px-3 py-1 text-sm font-medium">
                  {label}
                </li>
              ))}
            </ul>
          ) : null}

          {r.fallbackReason ? (
            <p role="status" className="mt-4 flex gap-2 rounded-xl border border-border-strong bg-elevated px-4 py-3 text-[15px]">
              <TriangleAlert aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-warning" />
              {r.fallbackReason}
            </p>
          ) : null}

          <p aria-live="polite" className="mt-4 max-w-2xl text-[17px] leading-relaxed">
            {r.message}
          </p>
          {/* The mismatch notice and hub choice below say the same thing with actions. */}
          {r.clarification && !r.campusMismatch && !r.hubAmbiguity ? (
            <p className="mt-2 text-[15px] font-medium">{r.clarification}</p>
          ) : null}

          <div className="mt-4 space-y-4 empty:hidden">
            <CampusMismatchNotice response={r} query={turn.query} />
            <HubChoice response={r} onAsk={onAsk} />
          </div>

          {r.results.length > 0 ? (
            <ul className="mt-5 grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
              {r.results.map((result) => (
                <li key={`${result.itemId}-${result.restaurant.id}`}>
                  <GuideResultCard
                    result={result}
                    item={catalog.status === "ready" ? catalog.itemsById.get(result.itemId) : undefined}
                    pool={result.pool ? pools.find((p) => p.id === result.pool!.poolId) : undefined}
                    onAction={onAction}
                  />
                </li>
              ))}
            </ul>
          ) : (
            <div className="mt-5">
              <StatePanel
                title="No meals match all of that."
                body="Try a refinement below, or start a new search."
                action={{ label: "New search", onClick: onClear }}
                secondary={{ label: "Browse Explore", href: "/explore" }}
              />
            </div>
          )}

          <CampusIntel response={r} currentHubId={hubId} onAsk={onAsk} demoScope={demoScope} />

          {followUpsWithoutHubChoice(r).length > 0 ? (
            <div role="group" aria-label="Refine" className="mt-6">
              <h3 className="text-sm font-medium text-secondary">Refine</h3>
              <div className="-mx-4 mt-2 flex gap-2 overflow-x-auto px-4 pb-1 sm:mx-0 sm:flex-wrap sm:px-0">
                {followUpsWithoutHubChoice(r).map((f) => (
                  <Chip key={f.query} onClick={() => onAsk(f.query)}>
                    {f.label}
                  </Chip>
                ))}
              </div>
            </div>
          ) : null}

          {r.liveListings.length > 0 ? (
            <section aria-labelledby="live-title" className="mt-8">
              <h3 id="live-title" className="text-lg font-semibold tracking-tight">
                Also listed live
              </h3>
              <p className="text-sm text-secondary">View only. These can&apos;t be ordered or pooled in Quad.</p>
              <ul className="mt-2 divide-y divide-border">
                {r.liveListings.map((l) => (
                  <li key={`${l.restaurantName}-${l.name}`} className="flex justify-between gap-3 py-2 text-[15px]">
                    <span>
                      {l.name} <span className="text-secondary">· {l.restaurantName}</span>
                    </span>
                    {l.pricePaise !== null ? <span className="tabular-nums">{formatRupees(l.pricePaise)}</span> : null}
                  </li>
                ))}
              </ul>
            </section>
          ) : null}

          <p className="mt-6 text-xs text-secondary">
            {r.source === "demo" ? "Simulated menu and pools. " : ""}
            Understood by {r.provenance.intent === "sarvam" ? "Sarvam" : "Quad's rules"} · menu from{" "}
            {r.provenance.catalog === "database" ? "Quad's catalog" : "the demo catalog"}
            {r.provenance.pools !== "none" ? ` · pools ${r.provenance.pools === "database" ? "live" : "simulated in this browser"}` : ""}.
            Estimates include packaging, tax and delivery.
          </p>
        </div>
      ) : null}
    </section>
  );
}
