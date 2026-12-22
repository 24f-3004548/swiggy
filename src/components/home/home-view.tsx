"use client";

import Link from "next/link";
import { useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { ArrowRight, ChevronDown, MapPin, Search, TriangleAlert } from "lucide-react";
import { QuickDemoEntry } from "@/components/onboarding/quick-demo-entry";
import { CampusArt } from "@/components/onboarding/campus-illustrations";
import { DemoBadge } from "@/components/demo-badge";
import { useMarketplace } from "@/components/marketplace/marketplace-provider";
import { HomeOrderBanner } from "@/components/orders/home-order-banner";
import { HomePools } from "@/components/pools/pool-opportunities";
import { usePools } from "@/components/pools/pools-provider";
import { useNow } from "@/components/pools/use-now";
import { usePoolMatches } from "@/components/pools/use-pool-matches";
import { RestaurantCard } from "@/components/marketplace/restaurant-card";
import { useSession } from "@/components/session/session-provider";
import { StatePanel } from "@/components/ui/state-panel";
import { usePreferences } from "@/components/use-preferences";
import { soloEstimate } from "@/lib/client/cart";
import { campusShortName, hubLabel } from "@/lib/client/campus";
import {
  DEMO_CAMPUSES,
  GATE_2_SAMPLE_CHARGES,
  findCampus,
  findHub,
  findRestaurant,
  getHubContent,
  type Campus,
  type Hub,
} from "@/lib/demo/fixture";
import { getDemoCatalog } from "@/lib/marketplace/demo-catalog";
import { formatRupees } from "@/lib/demo/format";
import { DIETARY_OPTIONS, type Preferences } from "@/lib/demo/preferences";
import { quoteStudent } from "@/lib/pricing";
import { HomeSkeleton } from "./home-skeleton";
import {
  BrowseSkeleton,
  BudgetList,
  CategoryRail,
  HeroRail,
  campusHour,
  DishTile,
  LateNightTitle,
  LunchSuggestion,
  PoolsSkeleton,
  Rail,
  UNDER_BUDGET_PAISE,
  homeRails,
  isLateNight,
} from "./home-rails";
import { MealCard } from "./meal-card";
import { PoolPreview } from "./pool-preview";

const PAGE = "mx-auto w-full max-w-6xl px-4 pt-8 sm:px-6 lg:px-8 lg:pt-10";

function previewQuotes(participants: number) {
  try {
    return {
      current: quoteStudent({ ...GATE_2_SAMPLE_CHARGES, participants }),
      projected: quoteStudent({ ...GATE_2_SAMPLE_CHARGES, participants: participants + 1 }),
    };
  } catch (error) {
    if (error instanceof RangeError || error instanceof TypeError) return {};
    throw error;
  }
}

type SaveResult = Promise<{ ok: true } | { ok: false; message: string }>;
type SetHub = (hubId: string) => SaveResult;
type Save = (preferences: Preferences) => SaveResult;

export function HomeView() {
  const { state, mode, setHub, save } = usePreferences();
  const { retry } = useSession();

  if (state.status === "loading") {
    return (
      <div className={PAGE}>
        <HomeSkeleton />
      </div>
    );
  }
  if (state.status === "session-error") {
    // Quick Demo needs no session service, so it stays the way in.
    return (
      <div className={PAGE}>
        <QuickDemoEntry
          notice={
            <div role="alert" className="max-w-md rounded-xl border border-border-strong bg-elevated p-4 text-[15px]">
              <p className="font-medium">Couldn&apos;t load your session.</p>
              <p className="mt-1 text-secondary">{state.message || "The account service isn't responding."} Quick Demo still works.</p>
              <button
                type="button"
                onClick={retry}
                className="mt-3 inline-flex h-11 items-center rounded-xl border border-border-strong px-4 text-[15px] font-semibold hover:border-foreground"
              >
                Try again
              </button>
            </div>
          }
        />
      </div>
    );
  }
  if (state.status === "ready") return <ReadyHome preferences={state.preferences} setHub={setHub} save={save} />;
  // A signed-in account without a campus sets one up; everyone else can start the demo.
  if (mode === "account") {
    return (
      <div className={PAGE}>
        <SetupPrompt invalid={state.status === "invalid"} />
      </div>
    );
  }
  return (
    <div className={PAGE}>
      <QuickDemoEntry
        notice={
          state.status === "invalid" ? (
            <p role="alert" className="flex max-w-md gap-2 text-[15px] text-secondary">
              <TriangleAlert aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-warning" />
              We couldn&apos;t read your saved campus settings on this device. Start the demo or set up your campus again.
            </p>
          ) : null
        }
      />
    </div>
  );
}

function SetupPrompt({ invalid }: { invalid: boolean }) {
  return (
    <section aria-labelledby="setup-title" className="max-w-xl py-6 sm:py-12">
      {invalid ? (
        <div role="alert" className="mb-8 flex gap-3 rounded-xl border border-border-strong bg-elevated p-4 text-[15px]">
          <TriangleAlert aria-hidden="true" className="mt-0.5 size-5 shrink-0 text-warning" />
          <p>
            We couldn&apos;t read your saved campus settings on this device. Choose your campus and
            pickup hub again to continue.
          </p>
        </div>
      ) : null}
      <h1 id="setup-title" className="text-3xl font-semibold tracking-tight sm:text-4xl">
        Food that meets you at your campus hub
      </h1>
      <p className="mt-4 text-[17px] leading-relaxed text-secondary">
        Choose a campus and pickup hub to see nearby food.
      </p>
      <Link
        href="/onboarding"
        className="mt-8 inline-flex h-12 items-center gap-2 rounded-xl bg-foreground px-5 text-base font-semibold text-background transition-colors hover:bg-foreground/85 active:bg-foreground/75"
      >
        Set up campus
        <ArrowRight aria-hidden="true" className="size-4" />
      </Link>
    </section>
  );
}

type ReadyProps = { preferences: Preferences; setHub: SetHub; save: Save };

/** A hub with demo restaurants, preferring the viewer's campus. */
function browsableAlternative(campus: Campus, hubId: string): { campus: Campus; hub: Hub } | null {
  const ordered = [campus, ...DEMO_CAMPUSES.filter((c) => c.id !== campus.id)];
  for (const candidateCampus of ordered) {
    for (const hub of candidateCampus.hubs) {
      if (hub.id !== hubId && (getDemoCatalog(hub.id)?.restaurants.length ?? 0) > 0) {
        return { campus: candidateCampus, hub };
      }
    }
  }
  return null;
}

function ReadyHome({ preferences, setHub, save }: ReadyProps) {
  const headingRef = useRef<HTMLHeadingElement>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [announcement, setAnnouncement] = useState("");
  const [shownHubId, setShownHubId] = useState(preferences.hubId);
  const now = useNow(60_000);

  const campus = findCampus(preferences.campusId);
  const hub = findHub(preferences.campusId, preferences.hubId);
  const hubText = campus && hub ? hubLabel(campus, hub) : "";

  // Announce hub changes from any source (header dialog, empty state, another tab).
  if (shownHubId !== preferences.hubId) {
    setShownHubId(preferences.hubId);
    setAnnouncement(hub ? `Showing food for pickup at ${hubText}.` : "");
  }

  // parseStoredPreferences guarantees both resolve; this keeps the types honest.
  if (!campus || !hub) return null;

  const { meals, pools } = getHubContent(hub.id);
  const tiss = Boolean(campus.institutionId);
  const hour = now !== null ? campusHour(now) : null;
  const headline =
    hour !== null && hour >= 11 && hour < 14
      ? "Lunch before your next lecture"
      : tiss
        ? "What’s cooking at TISS?"
        : `What’s cooking at ${campusShortName(campus)}?`;

  const switchTo = async (target: { campus: Campus; hub: Hub }) => {
    const result =
      target.campus.id === preferences.campusId
        ? await setHub(target.hub.id)
        : await save({ ...preferences, campusId: target.campus.id, hubId: target.hub.id });
    if (!result.ok) {
      setSaveError(result.message);
      return;
    }
    setSaveError(null);
    // The button that had focus disappears with the empty state.
    requestAnimationFrame(() => headingRef.current?.focus());
  };

  return (
    <div className={PAGE}>
      <p aria-live="polite" className="sr-only">
        {announcement}
      </p>

      <header>
        <ContextBar campus={campus} hubText={hubText} preferences={preferences} />
        <h1
          ref={headingRef}
          tabIndex={-1}
          className="mt-3 text-[2rem] leading-[1.1] font-semibold tracking-tight text-balance outline-none sm:text-[2.75rem]"
        >
          {headline}
        </h1>
        <HomeSearch />
      </header>

      <HomeOrderBanner />

      <HubBrowse
        hubId={hub.id}
        hubText={hubText}
        dietary={preferences.dietary}
        budgetPaise={preferences.budgetPaise ?? UNDER_BUDGET_PAISE}
        now={now}
        empty={
          <EmptyHub
            hubText={hubText}
            alternative={browsableAlternative(campus, hub.id)}
            currentCampusId={campus.id}
            onSwitch={switchTo}
            saveError={saveError}
          />
        }
      />

      {!tiss && (meals.length > 0 || pools.length > 0) ? (
        <section aria-labelledby="preview-title" className="mt-12">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <h2 id="preview-title" className="text-2xl font-semibold tracking-tight sm:text-[1.75rem]">
              Campus preview
            </h2>
            <DemoBadge />
          </div>
          <div className="mt-6 grid gap-8 md:grid-cols-[minmax(0,3fr)_minmax(0,2fr)] md:items-start md:gap-6">
            {meals.map((meal) => (
              <MealCard key={meal.item.id} meal={meal} dietaryPreference={preferences.dietary} />
            ))}
            {pools.map((pool) => {
              const restaurant = findRestaurant(pool.restaurantId);
              const meal = meals.find((m) => m.restaurant.id === pool.restaurantId);
              return restaurant && meal ? (
                <PoolPreview
                  key={pool.id}
                  pool={pool}
                  restaurant={restaurant}
                  hub={hub}
                  item={meal.item}
                  budgetPaise={preferences.budgetPaise}
                  {...previewQuotes(pool.activeParticipants)}
                />
              ) : null;
            })}
          </div>
        </section>
      ) : null}

      <CampusDiscovery campusId={campus.id} />
    </div>
  );
}

/** One compact line: where pickup is, the demo label and the budget. */
function ContextBar({ campus, hubText, preferences }: { campus: Campus; hubText: string; preferences: Preferences }) {
  const dietary = DIETARY_OPTIONS.find((option) => option.id === preferences.dietary)?.label;
  const budget = preferences.budgetPaise !== null ? `${formatRupees(preferences.budgetPaise)} budget` : null;
  const prefs = [dietary, budget].filter(Boolean).join(" · ");
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
      <Link
        href="/campus"
        aria-label={`Pickup at ${hubText}. Change pickup hub`}
        className="inline-flex min-h-11 items-center gap-1.5 rounded-lg font-semibold hover:text-secondary"
      >
        <MapPin aria-hidden="true" className="size-4 text-brand-text" />
        <span>Pickup at {hubText}</span>
        <ChevronDown aria-hidden="true" className="size-4 text-secondary" />
      </Link>
      <DemoBadge label="Demo" />
      <span className="text-secondary">
        {prefs ? `${prefs} · ` : ""}
        <Link href="/onboarding" className="inline-flex min-h-11 items-center font-medium text-foreground underline underline-offset-4 hover:text-secondary">
          Edit preferences
        </Link>
      </span>
      <span className="sr-only">{campus.name}</span>
    </div>
  );
}

/** "Explore New Campus" from Main Campus, and the other way round. TISS only. */
function CampusDiscovery({ campusId }: { campusId: string }) {
  const other = campusId === "tiss-main" ? "tiss-new" : campusId === "tiss-new" ? "tiss-main" : null;
  const target = other ? findCampus(other) : undefined;
  if (!other || !target) return null;
  const name = campusShortName(target);
  const hubs = target.hubs.map((h) => h.name).join(", ");
  return (
    <section aria-labelledby="discover-campus-title" className="mt-14">
      <Link
        href={`/campus?hub=${encodeURIComponent(target.hubs[0]?.id ?? "")}`}
        className="group grid items-center gap-5 overflow-hidden rounded-2xl border border-border bg-raised p-5 transition-colors hover:border-border-strong sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] sm:p-7"
      >
        <span className="min-w-0">
          <span className="block text-sm font-medium text-secondary">Campus discovery</span>
          <span id="discover-campus-title" className="mt-1 block text-2xl font-semibold tracking-tight sm:text-3xl">
            Explore {name}
          </span>
          <span className="mt-2 block text-[15px] text-secondary">{hubs}</span>
          <span className="mt-4 inline-flex items-center gap-1.5 font-semibold group-hover:underline">
            Open the campus map <ArrowRight aria-hidden="true" className="size-4" />
          </span>
        </span>
        <CampusArt campusId={other} className="h-28 w-full text-foreground sm:h-36" />
      </Link>
    </section>
  );
}

type Alternative = { campus: Campus; hub: Hub };

/**
 * No restaurants deliver to this hub. Offer a one-tap switch, a labelled demo
 * browse of a hub that has food, and a way to pick another hub. No <article>s:
 * nothing here is orderable from the current hub.
 */
function EmptyHub({
  hubText,
  alternative,
  currentCampusId,
  onSwitch,
  saveError,
}: {
  hubText: string;
  alternative: Alternative | null;
  currentCampusId: string;
  onSwitch: (target: Alternative) => Promise<void>;
  saveError: string | null;
}) {
  const altText = alternative
    ? alternative.campus.id === currentCampusId
      ? hubLabel(alternative.campus, alternative.hub)
      : `${campusShortName(alternative.campus)} · ${alternative.hub.name}`
    : null;
  const sample = alternative ? getDemoCatalog(alternative.hub.id) : undefined;
  const restaurantsById = new Map((sample?.restaurants ?? []).map((r) => [r.id, r]));
  const dishes = sample ? homeRails(sample.items, restaurantsById, null).recommended.slice(0, 8) : [];

  return (
    <>
      <section aria-labelledby="empty-title" className="mt-8 rounded-2xl border border-border p-5 sm:p-6">
        <h2 id="empty-title" className="text-xl font-semibold tracking-tight">
          No active pools at this hub
        </h2>
        <p className="mt-2 max-w-2xl text-[15px] leading-relaxed text-secondary">
          No restaurants deliver to {hubText} in this demo yet, so there&apos;s nothing to order or pool here.
          {altText ? ` ${altText} has sample restaurants and a pool you can try.` : ""}
        </p>
        <div className="mt-5 flex flex-wrap items-center gap-3">
          {alternative ? (
            <button
              type="button"
              onClick={() => void onSwitch(alternative)}
              className="inline-flex h-12 items-center gap-2 rounded-xl bg-foreground px-5 text-base font-semibold text-background transition-colors hover:bg-foreground/85 active:bg-foreground/75"
            >
              Switch to {altText}
            </button>
          ) : null}
          <Link
            href="/onboarding"
            className="inline-flex h-12 items-center rounded-xl border border-border-strong px-5 text-base font-semibold hover:border-foreground"
          >
            Choose another hub
          </Link>
          <Link href="/food-guide" className="inline-flex h-12 items-center px-1 text-[15px] font-medium underline underline-offset-4">
            Ask Food Guide
          </Link>
        </div>
        {saveError ? (
          <p role="alert" className="mt-3 text-sm text-error">
            {saveError}
          </p>
        ) : null}
      </section>

      {alternative && dishes.length > 0 ? (
        <Rail
          id="demo-browse-title"
          title={
            <>
              Browse {altText}&apos;s menu
              <DemoBadge label="Demo browsing" />
            </>
          }
          subtitle={`For a look only. Switch to ${altText} to order these.`}
        >
          {dishes.map((dish) => (
            <DishTile key={dish.item.id} dish={dish} href="" />
          ))}
        </Rail>
      ) : null}
    </>
  );
}

function HomeSearch() {
  const router = useRouter();
  return (
    <form
      role="search"
      className="relative mt-4 max-w-xl md:hidden"
      onSubmit={(event) => {
        event.preventDefault();
        const q = String(new FormData(event.currentTarget).get("q") ?? "").trim();
        router.push(q ? `/explore?q=${encodeURIComponent(q)}` : "/explore");
      }}
    >
      <Search
        aria-hidden="true"
        className="pointer-events-none absolute top-1/2 left-4 size-5 -translate-y-1/2 text-secondary"
      />
      <input
        type="search"
        name="q"
        enterKeyHint="search"
        aria-label="Search dishes and restaurants"
        placeholder="Search dishes and restaurants"
        className="h-12 w-full rounded-xl border border-border-strong bg-background pr-4 pl-11 text-base placeholder:text-secondary focus:border-foreground focus:outline-none"
      />
    </form>
  );
}

/** Live catalog for this hub, in Home's scan order. */
function HubBrowse({
  hubId,
  hubText,
  dietary,
  budgetPaise,
  now,
  empty,
}: {
  hubId: string;
  hubText: string;
  dietary: Preferences["dietary"];
  budgetPaise: number;
  now: number | null;
  empty: React.ReactNode;
}) {
  const { catalog, retryCatalog } = useMarketplace();
  const { list } = usePools();
  const poolMatches = usePoolMatches();

  const rails = useMemo(
    () =>
      catalog.status === "ready"
        ? homeRails(catalog.catalog.items, catalog.restaurantsById, dietary, budgetPaise)
        : null,
    [catalog, dietary, budgetPaise],
  );

  if (catalog.status === "loading") return <BrowseSkeleton />;
  if (catalog.status === "error") {
    return (
      <div className="mt-8">
        <StatePanel tone="error" title={catalog.message} action={{ label: "Try again", onClick: retryCatalog }} />
      </div>
    );
  }

  const { restaurants, items } = catalog.catalog;
  if (restaurants.length === 0 || !rails) return empty;

  const categories = [...new Set(restaurants.flatMap((r) => r.cuisines))].sort((a, b) => a.localeCompare(b));
  const openPools = list.status === "ready" ? list.pools.filter((p) => p.status === "OPEN") : [];
  const summaries = restaurants.map((restaurant) => {
    const available = items.filter((item) => item.restaurantId === restaurant.id && item.available);
    const prices = available
      .map((item) => soloEstimate(item)?.totalPaise)
      .filter((value): value is number => value !== undefined);
    const pool = openPools.find((p) => p.restaurantId === restaurant.id);
    return {
      restaurant,
      availableCount: available.length,
      fromPaise: prices.length > 0 ? Math.min(...prices) : null,
      matchLabel: pool ? `Pool open · ${pool.participants} joined` : undefined,
    };
  });
  const lateNight = now !== null && isLateNight(now) && rails.lateNight.length > 0;

  return (
    <>
      {rails.recommended.length > 0 ? (
        <HeroRail
          id="recommended-title"
          title={dietary ? `Picked for you at ${hubText}` : `Popular at ${hubText}`}
          dishes={rails.recommended}
        />
      ) : null}

      <FoodGuideEntry budgetPaise={budgetPaise} hubText={hubText} />

      <CategoryRail categories={categories} />

      {/* HomePools mounts one frame before it has a clock; keep the skeleton until its section exists. */}
      <div className="[&:has(>section)>[data-pools-skeleton]]:hidden">
        {poolMatches.status !== "loading" ? <HomePools hubName={hubText} /> : null}
        {poolMatches.status === "loading" || poolMatches.status === "ready" ? <PoolsSkeleton /> : null}
      </div>

      {rails.underBudget.length > 0 ? (
        <BudgetList budgetPaise={budgetPaise} dishes={rails.underBudget.slice(0, 8)} />
      ) : null}

      <div className="mt-10">
        <LunchSuggestion hubId={hubId} hubText={hubText} now={now} />
      </div>

      {lateNight ? (
        <Rail id="late-night-title" title={<LateNightTitle />}>
          {rails.lateNight.map((dish) => (
            <DishTile key={dish.item.id} dish={dish} />
          ))}
        </Rail>
      ) : null}

      <section aria-labelledby="restaurants-title" className="mt-12">
        <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
          <h2 id="restaurants-title" className="text-2xl font-semibold tracking-tight sm:text-[1.75rem]">
            Restaurants at {hubText}
          </h2>
          <Link href="/explore" className="inline-flex h-11 items-center text-[15px] font-medium underline underline-offset-4 hover:text-secondary">
            See all food
          </Link>
        </div>
        <ul className="mt-4 grid gap-x-6 gap-y-6 sm:grid-cols-2 sm:gap-y-8 lg:grid-cols-3 2xl:grid-cols-4">
          {summaries.map((summary) => (
            <li key={summary.restaurant.id}>
              <RestaurantCard {...summary} />
            </li>
          ))}
        </ul>
      </section>
    </>
  );
}

/** Food Guide as a search-like prompt with a few ready questions. */
function FoodGuideEntry({ budgetPaise, hubText }: { budgetPaise: number; hubText: string }) {
  const prompts = [
    { label: "Something spicy?", query: "Something spicy" },
    { label: `Meals under ${formatRupees(budgetPaise)}`, query: `Meals under ${formatRupees(budgetPaise)}` },
    { label: `Pool with students at ${hubText}`, query: `Pool with students at ${hubText}` },
    { label: "Schedule lunch at 1 PM", query: "Schedule lunch at 1 PM" },
  ];
  return (
    <section aria-label="Food Guide" className="mt-10 rounded-2xl bg-surface p-4 sm:p-5">
      <Link
        href="/food-guide"
        className="flex min-h-14 items-center gap-3 rounded-xl border border-border-strong bg-raised px-4 transition-colors hover:border-foreground"
      >
        <Search aria-hidden="true" className="size-5 shrink-0 text-secondary" />
        <span className="min-w-0 flex-1 truncate text-base">Tell us what you&apos;re craving</span>
        <span className="hidden text-sm font-medium text-secondary sm:inline">Food Guide</span>
        <ArrowRight aria-hidden="true" className="size-5 shrink-0" />
      </Link>
      <ul className="-mx-4 mt-3 flex gap-2 overflow-x-auto px-4 pb-1 sm:mx-0 sm:flex-wrap sm:px-0">
        {prompts.map((p) => (
          <li key={p.label} className="shrink-0">
            <Link
              href={`/food-guide?q=${encodeURIComponent(p.query)}`}
              className="inline-flex h-10 items-center rounded-full border border-border bg-raised px-4 text-[15px] transition-colors hover:border-foreground"
            >
              {p.label}
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
