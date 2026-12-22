"use client";

import Link from "next/link";
import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { ArrowRight, Compass, Repeat, Search, Timer, TriangleAlert, UtensilsCrossed } from "lucide-react";
import { DemoButton } from "@/components/session/demo-button";
import { CampusBuddies } from "./campus-buddies";
import { DemoBadge } from "@/components/demo-badge";
import { useMarketplace } from "@/components/marketplace/marketplace-provider";
import { HomeOrderBanner } from "@/components/orders/home-order-banner";
import { HomePools } from "@/components/pools/pool-opportunities";
import { RestaurantCard } from "@/components/marketplace/restaurant-card";
import { useSession } from "@/components/session/session-provider";
import { StatePanel } from "@/components/ui/state-panel";
import { usePreferences } from "@/components/use-preferences";
import { soloEstimate } from "@/lib/client/cart";
import {
  DEMO_CAMPUS,
  GATE_2_SAMPLE_CHARGES,
  findCampus,
  findHub,
  findRestaurant,
  getHubContent,
  type Hub,
} from "@/lib/demo/fixture";
import { formatRupees } from "@/lib/demo/format";
import { DIETARY_OPTIONS, type Preferences } from "@/lib/demo/preferences";
import { quoteStudent } from "@/lib/pricing";
import { HomeSkeleton } from "./home-skeleton";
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

type SetHub = (hubId: string) => Promise<{ ok: true } | { ok: false; message: string }>;

export function HomeView() {
  const { state, setHub } = usePreferences();
  const { retry } = useSession();

  if (state.status === "loading") {
    return (
      <div className={PAGE}>
        <HomeSkeleton />
      </div>
    );
  }
  if (state.status === "session-error") {
    return (
      <div className={PAGE}>
        <StatePanel
          tone="error"
          headingLevel={1}
          title="Couldn't load your session"
          body={state.message}
          action={{ label: "Try again", onClick: retry }}
        />
        <DemoButton />
      </div>
    );
  }
  if (state.status === "signed-out") {
    return (
      <div className={PAGE}>
        <DemoWelcome />
        <StatePanel
          headingLevel={1}
          title="Sign in to see food at your campus"
          body="Your campus, hub and cart are saved to your account."
          action={{ label: "Sign in", href: "/login" }}
        />
      </div>
    );
  }
  if (state.status !== "ready") {
    return (
      <div className={PAGE}>
        <DemoWelcome />
        <SetupPrompt invalid={state.status === "invalid"} />
      </div>
    );
  }
  return <ReadyHome preferences={state.preferences} setHub={setHub} />;
}

function DemoWelcome() {
  return (
    <section className="mb-7 flex flex-wrap-reverse items-center justify-between gap-1 overflow-hidden rounded-3xl bg-[#211c19] px-6 py-5 text-white sm:px-9">
      <div>
        <p className="text-sm font-semibold text-[#ffad66]">Gate 2 · Campus demo</p>
        <h2 className="mt-2 text-3xl font-bold tracking-tight sm:text-4xl">What’s for lunch?</h2>
        <p className="mt-2 text-sm text-[#e7ded8]">Browse the menu and try a pool. No sign-in needed.</p>
        <DemoButton />
      </div>
      <CampusBuddies />
    </section>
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

type ReadyProps = { preferences: Preferences; setHub: SetHub };

function ReadyHome({ preferences, setHub }: ReadyProps) {
  const headingRef = useRef<HTMLHeadingElement>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [announcement, setAnnouncement] = useState("");
  const [shownHubId, setShownHubId] = useState(preferences.hubId);

  const campus = findCampus(preferences.campusId);
  const hub = findHub(preferences.campusId, preferences.hubId);

  // Announce hub changes from any source (header dialog, empty state, another tab).
  if (shownHubId !== preferences.hubId) {
    setShownHubId(preferences.hubId);
    setAnnouncement(hub ? `Showing food for pickup at ${hub.name}.` : "");
  }

  // parseStoredPreferences guarantees both resolve; this keeps the types honest.
  if (!campus || !hub) return null;

  const { meals, pools } = getHubContent(hub.id);
  const alternative = DEMO_CAMPUS.hubs.find(
    (candidate) => candidate.id !== hub.id && getHubContent(candidate.id).pools.length > 0,
  );

  const switchTo = async (target: Hub) => {
    const result = await setHub(target.id);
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
        <p className="flex items-center gap-2 text-sm text-secondary">
          {campus.name}
          <DemoBadge />
        </p>
        <h1
          ref={headingRef}
          tabIndex={-1}
          className="mt-2 text-3xl font-semibold tracking-tight outline-none sm:text-4xl"
        >
          Pickup at {hub.name}
        </h1>
        <p className="mt-2 text-[15px] text-secondary">
          {hub.location}. {hub.access}.
        </p>
        <PreferenceSummary preferences={preferences} />
        <HomeSearch />
        <CravingEntry />
        <PlanAhead />
        <HomeOrderBanner />
      </header>

      <HubRestaurants hubName={hub.name} pools={<HomePools hubName={hub.name} />} />

      {meals.length > 0 || pools.length > 0 ? (
        <section aria-labelledby="preview-title" className="mt-10 sm:mt-12">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <h2 id="preview-title" className="text-2xl font-semibold tracking-tight sm:text-[1.75rem]">
              Campus preview
            </h2>
            <DemoBadge />
          </div>
          <p className="mt-1.5 max-w-2xl text-[15px] text-secondary">
            A sample restaurant, meal and pool for this demo. Nothing here places an order or
            charges you.
          </p>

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
      ) : (
        <section
          aria-labelledby="empty-title"
          className="mt-10 max-w-xl rounded-2xl border border-border p-6 sm:mt-12 sm:p-8"
        >
          <h2 id="empty-title" className="text-xl font-semibold tracking-tight">
            No active pools at this hub
          </h2>
          <p className="mt-2 text-[15px] leading-relaxed text-secondary">
            The demo has no sample restaurants or pools for pickup at {hub.name} yet.
            {alternative ? ` ${alternative.name} has a sample pool you can preview.` : ""}
          </p>
          {alternative ? (
            <button
              type="button"
              onClick={() => void switchTo(alternative)}
              className="mt-6 inline-flex h-12 items-center gap-2 rounded-xl bg-foreground px-5 text-base font-semibold text-background transition-colors hover:bg-foreground/85 active:bg-foreground/75"
            >
              Switch to {alternative.name}
            </button>
          ) : null}
          {saveError ? (
            <p role="alert" className="mt-3 text-sm text-error">
              {saveError}
            </p>
          ) : null}
        </section>
      )}
    </div>
  );
}

function PreferenceSummary({ preferences }: { preferences: Preferences }) {
  const dietary = DIETARY_OPTIONS.find((option) => option.id === preferences.dietary)?.label;
  const budget =
    preferences.budgetPaise !== null ? `Up to ${formatRupees(preferences.budgetPaise)} a meal` : null;
  const parts = [dietary, budget].filter(Boolean);

  return (
    <p className="mt-4 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
      <span className="text-secondary">
        {parts.length > 0 ? parts.join(" · ") : "No dietary or budget preferences"}
      </span>
      <Link href="/onboarding" className="font-medium underline underline-offset-4 hover:text-secondary">
        Edit preferences
      </Link>
    </p>
  );
}

function HomeSearch() {
  const router = useRouter();
  return (
    <form
      role="search"
      className="relative mt-6 max-w-xl md:hidden"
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

/** Live catalog for this hub. Silent when the hub has no restaurants; the preview below explains. */
function HubRestaurants({ hubName, pools }: { hubName: string; pools: React.ReactNode }) {
  const { catalog, retryCatalog } = useMarketplace();

  if (catalog.status === "loading") {
    return (
      <div aria-hidden="true" className="mt-10 grid gap-6 motion-safe:animate-pulse sm:grid-cols-2 lg:grid-cols-3">
        {Array.from({ length: 3 }, (_, i) => (
          <div key={i} className="aspect-[16/9] rounded-xl bg-surface" />
        ))}
      </div>
    );
  }
  if (catalog.status === "error") {
    return (
      <div className="mt-10">
        <StatePanel
          tone="error"
          title={catalog.message}
          body="The sample preview below still works."
          action={{ label: "Try again", onClick: retryCatalog }}
        />
      </div>
    );
  }

  const { restaurants, items } = catalog.catalog;
  if (restaurants.length === 0) return pools;

  const categories = [...new Set(restaurants.flatMap((r) => r.cuisines))].sort((a, b) => a.localeCompare(b));
  const summaries = restaurants.map((restaurant) => {
    const available = items.filter((item) => item.restaurantId === restaurant.id && item.available);
    const prices = available
      .map((item) => soloEstimate(item)?.totalPaise)
      .filter((value): value is number => value !== undefined);
    return {
      restaurant,
      availableCount: available.length,
      fromPaise: prices.length > 0 ? Math.min(...prices) : null,
    };
  });

  return (
    <>
      <nav aria-label="Categories" className="mt-8">
        <ul className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1 sm:mx-0 sm:flex-wrap sm:px-0">
          {categories.map((category) => (
            <li key={category} className="shrink-0">
              <Link
                href={`/explore?category=${encodeURIComponent(category)}`}
                className="inline-flex h-10 items-center rounded-full border border-border px-4 text-[15px] font-medium transition-colors hover:border-foreground active:bg-surface"
              >
                {category}
              </Link>
            </li>
          ))}
        </ul>
      </nav>

      {pools}

      <section aria-labelledby="restaurants-title" className="mt-10">
        <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
          <h2 id="restaurants-title" className="flex items-center gap-3 text-2xl font-semibold tracking-tight sm:text-[1.75rem]">
            Restaurants at {hubName}
            <DemoBadge />
          </h2>
          <Link href="/explore" className="text-[15px] font-medium underline underline-offset-4 hover:text-secondary">
            See all food
          </Link>
        </div>
        <ul className="mt-5 grid gap-x-6 gap-y-8 sm:grid-cols-2 lg:grid-cols-3">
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

/** Entry point into Food Guide from the top of Home. */
function CravingEntry() {
  return (
    <Link
      href="/food-guide"
      className="mt-4 flex max-w-xl items-center gap-4 rounded-2xl bg-elevated px-4 py-3.5 transition-colors hover:bg-surface"
    >
      <span aria-hidden="true" className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-foreground text-background">
        <Compass className="size-5" />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block font-semibold">Tell us what you&apos;re craving</span>
        <span className="block text-sm text-secondary">Food Guide finds meals and pools in English, Hindi or Hinglish.</span>
      </span>
      <ArrowRight aria-hidden="true" className="size-5 shrink-0" />
    </Link>
  );
}

const PLAN_AHEAD = [
  { href: "/zero-wait", label: "Zero-Wait", body: "Pick up between lectures", icon: Timer },
  { href: "/routines", label: "Routines", body: "Repeat a meal time", icon: Repeat },
  { href: "/dine-together", label: "DineTogether", body: "Eat with others on campus", icon: UtensilsCrossed },
];

function PlanAhead() {
  return (
    <nav aria-label="Plan ahead" className="mt-3 max-w-xl">
      <ul className="grid grid-cols-3 gap-2">
        {PLAN_AHEAD.map(({ href, label, body, icon: Icon }) => (
          <li key={href}>
            <Link
              href={href}
              className="flex h-full min-h-11 flex-col gap-1 rounded-xl border border-border px-3 py-2.5 transition-colors hover:border-border-strong hover:bg-elevated"
            >
              <Icon aria-hidden="true" className="size-4 text-secondary" />
              <span className="text-sm font-semibold">{label}</span>
              <span className="text-xs leading-snug text-secondary">{body}</span>
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}
