"use client";

import Link from "next/link";
import { useRef, useState } from "react";
import { ArrowRight, TriangleAlert } from "lucide-react";
import { DemoBadge } from "@/components/demo-badge";
import { usePreferences } from "@/components/use-preferences";
import {
  DEMO_CAMPUS,
  findCampus,
  findHub,
  findRestaurant,
  getHubContent,
  type Hub,
} from "@/lib/demo/fixture";
import { formatRupees } from "@/lib/demo/format";
import { DIETARY_OPTIONS, type Preferences } from "@/lib/demo/preferences";
import { HomeSkeleton } from "./home-skeleton";
import { MealCard } from "./meal-card";
import { PoolPreview } from "./pool-preview";

const PAGE = "mx-auto w-full max-w-6xl px-4 pt-8 sm:px-6 lg:px-8 lg:pt-10";

export function HomeView() {
  const { state, setHub } = usePreferences();

  if (state.status === "loading") {
    return (
      <div className={PAGE}>
        <HomeSkeleton />
      </div>
    );
  }
  if (state.status !== "ready") {
    return (
      <div className={PAGE}>
        <SetupPrompt invalid={state.status === "invalid"} />
      </div>
    );
  }
  return <ReadyHome preferences={state.preferences} setHub={setHub} />;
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

type ReadyProps = { preferences: Preferences; setHub: (hubId: string) => boolean };

function ReadyHome({ preferences, setHub }: ReadyProps) {
  const headingRef = useRef<HTMLHeadingElement>(null);
  const [saveFailed, setSaveFailed] = useState(false);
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

  const switchTo = (target: Hub) => {
    if (!setHub(target.id)) {
      setSaveFailed(true);
      return;
    }
    setSaveFailed(false);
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
      </header>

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
              onClick={() => switchTo(alternative)}
              className="mt-6 inline-flex h-12 items-center gap-2 rounded-xl bg-foreground px-5 text-base font-semibold text-background transition-colors hover:bg-foreground/85 active:bg-foreground/75"
            >
              Switch to {alternative.name}
            </button>
          ) : null}
          {saveFailed ? (
            <p role="alert" className="mt-3 text-sm text-error">
              Couldn&apos;t save. Try again.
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
