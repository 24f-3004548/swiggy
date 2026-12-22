"use client";

import { hubLabelById } from "@/lib/client/campus";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Search, X } from "lucide-react";
import { DemoBadge } from "@/components/demo-badge";
import { useMarketplace } from "@/components/marketplace/marketplace-provider";
import { MenuRow } from "@/components/marketplace/menu-row";
import { RequireHub } from "@/components/marketplace/require-hub";
import { RestaurantCard } from "@/components/marketplace/restaurant-card";
import { StatePanel } from "@/components/ui/state-panel";
import { soloEstimate } from "@/lib/client/cart";
import type { CatalogItem } from "@/lib/client/types";
import type { Hub, Restaurant } from "@/lib/demo/fixture";
import { formatRupees } from "@/lib/demo/format";
import {
  BUDGET_OPTIONS_PAISE,
  DIETARY_OPTIONS,
  satisfiesDietary,
  type DietaryPreference,
  type Preferences,
} from "@/lib/demo/preferences";

export function ExploreSkeleton() {
  return (
    <div aria-busy="true" aria-label="Loading restaurants" className="motion-safe:animate-pulse">
      <div className="h-12 rounded-xl bg-surface" />
      <div className="mt-4 flex gap-2">
        {Array.from({ length: 5 }, (_, i) => (
          <div key={i} className="h-10 w-24 rounded-lg bg-surface" />
        ))}
      </div>
      <div className="mt-8 grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
        {Array.from({ length: 3 }, (_, i) => (
          <div key={i}>
            <div className="aspect-[16/9] rounded-xl bg-surface" />
            <div className="mt-3 h-5 w-40 rounded bg-surface" />
            <div className="mt-2 h-4 w-28 rounded bg-surface" />
          </div>
        ))}
      </div>
    </div>
  );
}

export function ExploreView() {
  return (
    <RequireHub fallback={<ExploreSkeleton />}>
      {({ hub, preferences }) => <ExploreForHub hub={hub} preferences={preferences} />}
    </RequireHub>
  );
}

type Filters = {
  q: string;
  category: string | null;
  diet: DietaryPreference | null;
  budget: number | null;
  available: boolean;
};

function readFilters(params: URLSearchParams): Filters {
  const diet = DIETARY_OPTIONS.find((o) => o.id === params.get("diet"))?.id ?? null;
  const budgetParam = Number(params.get("budget"));
  return {
    q: params.get("q") ?? "",
    category: params.get("category") || null,
    diet,
    budget: BUDGET_OPTIONS_PAISE.includes(budgetParam) ? budgetParam : null,
    available: params.get("available") === "1",
  };
}

function normalize(text: string) {
  return text.toLocaleLowerCase("en-IN").normalize("NFKD").replace(/\s+/g, " ").trim();
}

function ExploreForHub({ hub, preferences }: { hub: Hub; preferences: Preferences }) {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const filters = useMemo(() => readFilters(new URLSearchParams(params.toString())), [params]);
  const { catalog, retryCatalog } = useMarketplace();

  const [query, setQuery] = useState(filters.q);
  // Keep the field in step when the URL changes from elsewhere (back button, header
  // search), but not when the change is our own debounced write catching up.
  const [syncedQ, setSyncedQ] = useState(filters.q);
  const [writtenQ, setWrittenQ] = useState<string | null>(null);
  if (syncedQ !== filters.q) {
    setSyncedQ(filters.q);
    if (filters.q !== writtenQ) setQuery(filters.q);
  }

  const update = (patch: Partial<Record<keyof Filters, string | null>>) => {
    // Read the live URL so a debounced search write can't drop a filter set meanwhile.
    const next = new URLSearchParams(window.location.search);
    for (const [key, value] of Object.entries(patch)) {
      if (value === null || value === "") next.delete(key);
      else next.set(key, value);
    }
    const search = next.toString();
    router.replace(search ? `${pathname}?${search}` : pathname, { scroll: false });
  };

  // URL writes trail typing slightly; filtering below uses the live field value.
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  const onQueryChange = (value: string) => {
    setQuery(value);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      setWrittenQ(value.trim());
      update({ q: value.trim() || null });
    }, 250);
  };

  const active = { ...filters, q: query };
  const hasFilters =
    active.q.trim() !== "" || active.category !== null || active.diet !== null || active.budget !== null || active.available;

  const clearAll = () => {
    clearTimeout(timer.current);
    setQuery("");
    setWrittenQ("");
    router.replace(pathname, { scroll: false });
  };

  return (
    <div>
      <header className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <h1 className="text-3xl font-semibold tracking-tight sm:text-4xl">Explore</h1>
        <DemoBadge />
        <p className="w-full text-[15px] text-secondary">
          Food for pickup at {hubLabelById(hub.id)}. Not sure what you want?{" "}
          <Link href="/food-guide" className="font-medium text-foreground underline underline-offset-4">
            Ask Food Guide
          </Link>
        </p>
      </header>

      <form role="search" onSubmit={(e) => e.preventDefault()} className="mt-5">
        <label htmlFor="explore-search" className="sr-only">
          Search dishes or restaurants
        </label>
        <div className="relative">
          <Search aria-hidden="true" className="pointer-events-none absolute top-1/2 left-4 size-5 -translate-y-1/2 text-secondary" />
          <input
            id="explore-search"
            type="search"
            inputMode="search"
            enterKeyHint="search"
            autoComplete="off"
            placeholder="Search dishes or restaurants"
            value={query}
            onChange={(e) => onQueryChange(e.target.value)}
            className="h-12 w-full rounded-xl border border-transparent bg-surface pr-12 pl-12 text-base placeholder:text-secondary focus:border-foreground focus:bg-background focus:outline-none [&::-webkit-search-cancel-button]:hidden"
          />
          {query ? (
            <button
              type="button"
              onClick={() => onQueryChange("")}
              className="absolute top-1/2 right-1 flex size-11 -translate-y-1/2 items-center justify-center rounded-lg text-secondary hover:text-foreground"
            >
              <X aria-hidden="true" className="size-5" />
              <span className="sr-only">Clear search</span>
            </button>
          ) : null}
        </div>
      </form>

      {catalog.status === "loading" ? (
        <div className="mt-6">
          <ExploreSkeleton />
        </div>
      ) : catalog.status === "error" ? (
        <div className="mt-8">
          <StatePanel
            tone="error"
            title={catalog.message}
            body="Your filters are kept. Try again in a moment."
            action={{ label: "Try again", onClick: retryCatalog }}
          />
        </div>
      ) : (
        <Results
          restaurants={catalog.catalog.restaurants}
          items={catalog.catalog.items}
          restaurantsById={catalog.restaurantsById}
          filters={active}
          preferences={preferences}
          hub={hub}
          hasFilters={hasFilters}
          update={update}
          clearAll={clearAll}
        />
      )}
    </div>
  );
}

type ResultsProps = {
  restaurants: Restaurant[];
  items: CatalogItem[];
  restaurantsById: Map<string, Restaurant>;
  filters: Filters;
  preferences: Preferences;
  hub: Hub;
  hasFilters: boolean;
  update: (patch: Partial<Record<keyof Filters, string | null>>) => void;
  clearAll: () => void;
};

function Results({
  restaurants,
  items,
  restaurantsById,
  filters,
  preferences,
  hub,
  hasFilters,
  update,
  clearAll,
}: ResultsProps) {
  const categories = useMemo(
    () => [...new Set(restaurants.flatMap((r) => r.cuisines))].sort((a, b) => a.localeCompare(b)),
    [restaurants],
  );

  const estimates = useMemo(
    () => new Map(items.map((item) => [item.id, soloEstimate(item)?.totalPaise ?? null])),
    [items],
  );

  const matchingItems = useMemo(() => {
    const q = normalize(filters.q);
    return items.filter((item) => {
      const restaurant = restaurantsById.get(item.restaurantId);
      if (!restaurant) return false;
      if (filters.available && !item.available) return false;
      if (filters.category && !restaurant.cuisines.includes(filters.category)) return false;
      if (filters.diet && !satisfiesDietary(item.dietary, filters.diet)) return false;
      if (filters.budget !== null) {
        // Unknown estimate never counts as fitting the budget.
        const estimate = estimates.get(item.id);
        if (estimate == null || estimate > filters.budget) return false;
      }
      if (q) {
        const haystack = normalize(
          [item.name, item.description, restaurant.name, ...restaurant.cuisines].join(" "),
        );
        if (!q.split(" ").every((word) => haystack.includes(word))) return false;
      }
      return true;
    });
  }, [items, restaurantsById, filters, estimates]);

  const matchingRestaurants = useMemo(() => {
    const ids = new Set(matchingItems.map((item) => item.restaurantId));
    return restaurants.filter((r) => ids.has(r.id));
  }, [matchingItems, restaurants]);

  const restaurantSummary = (restaurant: Restaurant) => {
    const own = items.filter((item) => item.restaurantId === restaurant.id && item.available);
    const prices = own.map((item) => estimates.get(item.id)).filter((v): v is number => v != null);
    const matches = matchingItems.filter((item) => item.restaurantId === restaurant.id).length;
    return {
      fromPaise: prices.length > 0 ? Math.min(...prices) : null,
      availableCount: own.length,
      matchLabel: hasFilters ? `${matches} matching ${matches === 1 ? "dish" : "dishes"}` : undefined,
    };
  };

  const canApplyPreferences =
    (preferences.dietary !== null || preferences.budgetPaise !== null) &&
    (filters.diet !== preferences.dietary || filters.budget !== preferences.budgetPaise);

  if (restaurants.length === 0) {
    return (
      <div className="mt-8">
        <StatePanel
          title={`No restaurants deliver to ${hubLabelById(hub.id)} yet`}
          body="Try another pickup hub on this campus."
          action={{ label: "Change pickup hub", href: "/onboarding" }}
        />
      </div>
    );
  }

  return (
    <>
      <div className="-mx-4 mt-4 overflow-x-auto px-4 pb-1 sm:mx-0 sm:px-0 [scrollbar-width:none]">
        <div role="group" aria-label="Categories" className="flex w-max gap-2">
          <Toggle pressed={filters.category === null} onClick={() => update({ category: null })}>
            All
          </Toggle>
          {categories.map((category) => (
            <Toggle
              key={category}
              pressed={filters.category === category}
              onClick={() => update({ category: filters.category === category ? null : category })}
            >
              {category}
            </Toggle>
          ))}
        </div>
      </div>

      <div className="-mx-4 mt-2 overflow-x-auto px-4 pb-1 sm:mx-0 sm:px-0 [scrollbar-width:none]">
        <div className="flex w-max items-center gap-2">
          <div role="group" aria-label="Dietary" className="flex gap-2">
            {DIETARY_OPTIONS.map((option) => (
              <Toggle
                key={option.id}
                variant="outline"
                pressed={filters.diet === option.id}
                onClick={() => update({ diet: filters.diet === option.id ? null : option.id })}
              >
                {option.label}
              </Toggle>
            ))}
          </div>
          <span aria-hidden="true" className="mx-1 h-6 w-px bg-border" />
          <div role="group" aria-label="Budget, complete estimate" className="flex gap-2">
            {BUDGET_OPTIONS_PAISE.map((paise) => (
              <Toggle
                key={paise}
                variant="outline"
                pressed={filters.budget === paise}
                onClick={() => update({ budget: filters.budget === paise ? null : String(paise) })}
              >
                <span className="tabular-nums">Under {formatRupees(paise)}</span>
              </Toggle>
            ))}
          </div>
          <span aria-hidden="true" className="mx-1 h-6 w-px bg-border" />
          <Toggle
            variant="outline"
            pressed={filters.available}
            onClick={() => update({ available: filters.available ? null : "1" })}
          >
            Available now
          </Toggle>
        </div>
      </div>

      <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm">
        <p aria-live="polite" className="text-secondary">
          {matchingItems.length} {matchingItems.length === 1 ? "dish" : "dishes"} from{" "}
          {matchingRestaurants.length} {matchingRestaurants.length === 1 ? "restaurant" : "restaurants"}
        </p>
        {canApplyPreferences ? (
          <button
            type="button"
            onClick={() =>
              update({
                diet: preferences.dietary,
                budget: preferences.budgetPaise === null ? null : String(preferences.budgetPaise),
              })
            }
            className="inline-flex min-h-11 items-center font-medium underline underline-offset-4 hover:text-secondary"
          >
            Use my preferences
          </button>
        ) : null}
        {hasFilters ? (
          <button
            type="button"
            onClick={clearAll}
            className="inline-flex min-h-11 items-center font-medium underline underline-offset-4 hover:text-secondary"
          >
            Clear filters
          </button>
        ) : null}
      </div>
      {filters.budget !== null ? (
        <p className="mt-1 text-[13px] text-secondary">
          Budget compares the complete estimate: item, packaging, tax and solo delivery.
        </p>
      ) : null}

      {matchingItems.length === 0 ? (
        <div className="mt-8">
          <StatePanel
            title="No meals match these filters."
            body={`Nothing at ${hubLabelById(hub.id)} fits this combination right now. Food Guide can suggest something close.`}
            action={{ label: "Clear filters", onClick: clearAll }}
            secondary={{
              label: "Ask Food Guide",
              href: filters.q.trim() ? `/food-guide?q=${encodeURIComponent(filters.q.trim())}` : "/food-guide",
            }}
          />
        </div>
      ) : (
        <>
          <section aria-labelledby="restaurants-title" className="mt-8">
            <h2 id="restaurants-title" className="text-2xl font-semibold tracking-tight">
              Restaurants
            </h2>
            <div className="mt-4 grid gap-x-6 gap-y-8 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4">
              {matchingRestaurants.map((restaurant) => (
                <RestaurantCard key={restaurant.id} restaurant={restaurant} {...restaurantSummary(restaurant)} />
              ))}
            </div>
          </section>

          <section aria-labelledby="dishes-title" className="mt-12">
            <h2 id="dishes-title" className="text-2xl font-semibold tracking-tight">
              Dishes
            </h2>
            <ul className="mt-2 max-w-3xl">
              {matchingItems.map((item) => (
                <MenuRow
                  key={item.id}
                  item={item}
                  context={restaurantsById.get(item.restaurantId)?.name}
                  estimatePaise={filters.budget !== null ? estimates.get(item.id) : undefined}
                />
              ))}
            </ul>
          </section>
        </>
      )}
    </>
  );
}

function Toggle({
  pressed,
  onClick,
  children,
  variant = "solid",
}: {
  pressed: boolean;
  onClick: () => void;
  children: ReactNode;
  variant?: "solid" | "outline";
}) {
  const base =
    "inline-flex h-10 shrink-0 items-center whitespace-nowrap rounded-lg px-3.5 text-[15px] transition-colors";
  const style = pressed
    ? "bg-foreground font-medium text-background"
    : variant === "solid"
      ? "bg-surface text-foreground hover:bg-border"
      : "border border-border text-foreground hover:border-border-strong";
  return (
    <button type="button" aria-pressed={pressed} onClick={onClick} className={`${base} ${style}`}>
      {children}
    </button>
  );
}
