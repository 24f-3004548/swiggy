"use client";

import Link from "next/link";
import type { ReactNode } from "react";
import { ArrowRight, Flame, Moon, Timer } from "lucide-react";
import { DemoBadge } from "@/components/demo-badge";
import { DietaryMark } from "@/components/ui/dietary-mark";
import { FoodVisual } from "@/components/ui/food-visual";
import { soloEstimate } from "@/lib/client/cart";
import type { CatalogItem } from "@/lib/client/types";
import type { Restaurant } from "@/lib/demo/fixture";
import { formatRupees } from "@/lib/demo/format";
import { satisfiesDietary, type DietaryPreference } from "@/lib/demo/preferences";

/** Complete solo estimate (food, packaging, tax and solo delivery) for the "under" rail. */
export const UNDER_BUDGET_PAISE = 15_000;

/** Hour (0–23) on the campus clock. */
export function campusHour(nowMs: number, timeZone = "Asia/Kolkata"): number {
  return Number(new Intl.DateTimeFormat("en-GB", { hour: "2-digit", hourCycle: "h23", timeZone }).format(new Date(nowMs)));
}

/** Late-night rail shows from 21:00 to 03:59 campus time. */
export function isLateNight(nowMs: number, timeZone = "Asia/Kolkata"): boolean {
  const hour = Number(
    new Intl.DateTimeFormat("en-GB", { hour: "2-digit", hourCycle: "h23", timeZone }).format(new Date(nowMs)),
  );
  return hour >= 21 || hour < 4;
}

const LATE_NIGHT = /night|midnight|biryani|roll|chai|snack|beverage|momo|maggi/i;

export type Dish = { item: CatalogItem; restaurant: Restaurant; soloTotalPaise: number | null };

/** Derives the Home rails from one hub catalog. Pure, so it is cheap to memoize. */
export function homeRails(
  items: CatalogItem[],
  restaurantsById: Map<string, Restaurant>,
  dietary: DietaryPreference | null,
  budgetPaise: number = UNDER_BUDGET_PAISE,
) {
  const dishes: Dish[] = items.flatMap((item) => {
    const restaurant = restaurantsById.get(item.restaurantId);
    if (!restaurant || !item.available) return [];
    if (dietary && !satisfiesDietary(item.dietary, dietary)) return [];
    return [{ item, restaurant, soloTotalPaise: soloEstimate(item)?.totalPaise ?? null }];
  });

  // One filling dish per restaurant first, so the first screen shows variety.
  const mains = [...dishes].sort((a, b) => b.item.pricePaise - a.item.pricePaise);
  const seen = new Set<string>();
  const recommended: Dish[] = [];
  for (const dish of mains) {
    if (seen.has(dish.restaurant.id)) continue;
    seen.add(dish.restaurant.id);
    recommended.push(dish);
  }
  for (const dish of mains) {
    if (recommended.length >= 10) break;
    if (!recommended.includes(dish)) recommended.push(dish);
  }

  const underBudget = dishes
    .filter((d) => d.soloTotalPaise !== null && d.soloTotalPaise <= budgetPaise)
    .sort((a, b) => (a.soloTotalPaise ?? 0) - (b.soloTotalPaise ?? 0))
    .slice(0, 12);

  const lateNight = dishes
    .filter((d) => LATE_NIGHT.test(`${d.restaurant.name} ${d.restaurant.cuisines.join(" ")} ${d.item.name}`))
    .slice(0, 10);

  return { recommended: recommended.slice(0, 10), underBudget, lateNight };
}

// ---------------------------------------------------------------------------

const RAIL_LIST = "-mx-4 mt-3 flex snap-x scroll-px-4 gap-3 overflow-x-auto px-4 pb-2 sm:mx-0 sm:scroll-px-0 sm:gap-4 sm:px-0";
/** Shared tile width so the skeleton and the real rail occupy the same box. */
const TILE = "w-40 shrink-0 snap-start sm:w-52";

type RailProps = {
  id: string;
  title: ReactNode;
  subtitle?: ReactNode;
  seeAll?: { href: string; label: string };
  children: ReactNode;
};

export function Rail({ id, title, subtitle, seeAll, children }: RailProps) {
  return (
    <section aria-labelledby={id} className="mt-8">
      <div className="flex items-baseline justify-between gap-4">
        <h2 id={id} className="flex items-center gap-2 text-xl font-semibold tracking-tight sm:text-2xl">
          {title}
        </h2>
        {seeAll ? (
          <Link
            href={seeAll.href}
            className="inline-flex h-11 shrink-0 items-center text-[15px] font-medium underline underline-offset-4 hover:text-secondary"
          >
            {seeAll.label}
          </Link>
        ) : null}
      </div>
      {subtitle ? <p className="-mt-1 text-sm text-secondary">{subtitle}</p> : null}
      <ul className={RAIL_LIST}>{children}</ul>
    </section>
  );
}

/** Dish tile: one photo, name, restaurant and price. Fixed height in every state. */
export function DishTile({ dish, showEstimate = false, href }: { dish: Dish; showEstimate?: boolean; href?: string }) {
  const { item, restaurant } = dish;
  const body = (
    <>
      <FoodVisual
        id={item.id}
        hints={[item.name, restaurant.name, ...restaurant.cuisines]}
        size="rail"
        className="aspect-[4/3] w-full rounded-xl transition-opacity group-hover:opacity-90"
      />
      <span className="mt-2 block truncate text-[15px] font-semibold">{item.name}</span>
      <span className="block truncate text-sm text-secondary">{restaurant.name}</span>
      <span className="mt-1 flex items-center gap-x-2 text-sm">
        <span className="font-semibold tabular-nums">
          {showEstimate && dish.soloTotalPaise !== null ? formatRupees(dish.soloTotalPaise) : formatRupees(item.pricePaise)}
        </span>
        {showEstimate ? <span className="truncate text-secondary">est. total</span> : null}
        <DietaryMark tag={item.dietary} className="text-secondary" />
        {item.spicy && !showEstimate ? (
          <Flame aria-label="Spicy" className="size-4 shrink-0 text-warning" />
        ) : null}
      </span>
    </>
  );
  return (
    <li className={TILE}>
      {href === undefined ? (
        <Link href={`/restaurant/${restaurant.id}#item-${item.id}`} className="group block rounded-xl">
          {body}
        </Link>
      ) : href === "" ? (
        <div>{body}</div>
      ) : (
        <Link href={href} className="group block rounded-xl">
          {body}
        </Link>
      )}
    </li>
  );
}

/**
 * The photographic lead: one large photo, then a run of smaller ones. Each
 * card links to the dish on its restaurant menu.
 */
export function HeroRail({ id, title, dishes }: { id: string; title: ReactNode; dishes: Dish[] }) {
  return (
    <section aria-labelledby={id} className="mt-6">
      <div className="flex items-baseline justify-between gap-4">
        <h2 id={id} className="text-xl font-semibold tracking-tight sm:text-2xl">
          {title}
        </h2>
        <Link href="/explore" className="inline-flex h-11 shrink-0 items-center text-[15px] font-medium underline underline-offset-4 hover:text-secondary">
          See all
        </Link>
      </div>
      <ul className="-mx-4 mt-2 flex snap-x scroll-px-4 gap-3 overflow-x-auto px-4 pb-2 sm:mx-0 sm:scroll-px-0 sm:gap-4 sm:px-0">
        {dishes.map((dish, index) => {
          const lead = index === 0;
          return (
            <li key={dish.item.id} className={`shrink-0 snap-start ${lead ? "w-[78vw] max-w-[26rem] sm:w-[26rem]" : "w-52 sm:w-60"}`}>
              <Link href={`/restaurant/${dish.restaurant.id}#item-${dish.item.id}`} className="group block rounded-2xl">
                <FoodVisual
                  id={dish.item.id}
                  hints={[dish.item.name, dish.restaurant.name, ...dish.restaurant.cuisines]}
                  size={lead ? "lg" : "md"}
                  priority={index < 2}
                  className={`w-full rounded-2xl transition-opacity group-hover:opacity-90 ${lead ? "aspect-[4/3]" : "aspect-[4/3] sm:aspect-[5/6]"}`}
                />
                <span className={`mt-2.5 block truncate font-semibold ${lead ? "text-lg" : "text-[15px]"}`}>{dish.item.name}</span>
                <span className="mt-0.5 flex items-center gap-2 text-sm text-secondary">
                  <span className="min-w-0 truncate">{dish.restaurant.name}</span>
                  <span aria-hidden="true">·</span>
                  <span className="shrink-0 font-semibold text-foreground tabular-nums">{formatRupees(dish.item.pricePaise)}</span>
                  <DietaryMark tag={dish.item.dietary} className="shrink-0 whitespace-nowrap" />
                </span>
              </Link>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

/** Meals within budget as compact rows: thumbnail, name, restaurant and estimated total. */
export function BudgetList({ budgetPaise, dishes }: { budgetPaise: number; dishes: Dish[] }) {
  return (
    <section aria-labelledby="under-budget-title" className="mt-12">
      <div className="flex items-baseline justify-between gap-4">
        <h2 id="under-budget-title" className="text-xl font-semibold tracking-tight sm:text-2xl">
          Meals under {formatRupees(budgetPaise)}
        </h2>
        <Link
          href={`/explore?budget=${budgetPaise}`}
          className="inline-flex h-11 shrink-0 items-center text-[15px] font-medium underline underline-offset-4 hover:text-secondary"
        >
          See all
        </Link>
      </div>
      <p className="-mt-1 text-sm text-secondary">Estimated total with packaging, tax and solo delivery</p>
      <ul className="mt-3 grid grid-cols-1 gap-x-6 sm:grid-cols-2">
        {dishes.map((dish) => (
          <li key={dish.item.id} className="border-b border-border">
            <Link
              href={`/restaurant/${dish.restaurant.id}#item-${dish.item.id}`}
              className="group flex min-h-20 items-center gap-3 py-2.5"
            >
              <FoodVisual
                id={dish.item.id}
                hints={[dish.item.name, dish.restaurant.name, ...dish.restaurant.cuisines]}
                size="sm"
                className="size-16 shrink-0 rounded-xl"
              />
              <span className="min-w-0 flex-1">
                <span className="flex items-center gap-1.5">
                  <span className="truncate text-[15px] font-semibold group-hover:underline">{dish.item.name}</span>
                  <DietaryMark tag={dish.item.dietary} className="text-secondary" />
                  {dish.item.spicy ? <Flame aria-label="Spicy" className="size-4 shrink-0 text-warning" /> : null}
                </span>
                <span className="block truncate text-sm text-secondary">{dish.restaurant.name}</span>
              </span>
              <span className="shrink-0 text-right">
                <span className="block font-semibold tabular-nums">
                  {dish.soloTotalPaise !== null ? formatRupees(dish.soloTotalPaise) : formatRupees(dish.item.pricePaise)}
                </span>
                <span className="block text-xs text-secondary">est. total</span>
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}

export function CategoryRail({ categories }: { categories: string[] }) {
  return (
    <nav aria-label="Categories" className="mt-10">
      <ul className="-mx-4 flex gap-1 overflow-x-auto px-4 pb-1 sm:mx-0 sm:px-0">
        {categories.map((category) => (
          <li key={category} className="shrink-0">
            <Link
              href={`/explore?category=${encodeURIComponent(category)}`}
              className="group flex w-20 flex-col items-center gap-1.5 rounded-xl py-1 text-center text-[13px] font-medium leading-tight"
            >
              <FoodVisual
                hints={[category]}
                size="sm"
                className="size-14 rounded-full transition-transform group-hover:scale-105"
              />
              <span className="line-clamp-2 h-8">{category}</span>
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}

/**
 * Zero-Wait entry. Copy follows the campus clock: lunch between lectures
 * until the afternoon, then tomorrow's lunch. Promises an estimate, never an arrival.
 */
export function LunchSuggestion({ hubId, hubText, now }: { hubId: string; hubText: string; now: number | null }) {
  const evening = now !== null && campusHour(now) >= 17;
  const tomorrow = now !== null ? new Date(now + 5.5 * 3_600_000 + 86_400_000).toISOString().slice(0, 10) : null;
  const href = `/zero-wait?hub=${encodeURIComponent(hubId)}&time=13:00${evening && tomorrow ? `&date=${tomorrow}` : ""}`;
  return (
    <Link
      href={href}
      className="group grid min-h-[4.5rem] grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-4 rounded-2xl border border-border bg-raised px-4 py-4 transition-colors hover:border-border-strong sm:px-5"
    >
      <span aria-hidden="true" className="flex size-12 shrink-0 items-center justify-center rounded-xl bg-surface text-brand-text">
        <Timer className="size-6" />
      </span>
      <span className="min-w-0">
        <span className="block text-lg font-semibold tracking-tight">
          {evening ? "Planning tomorrow’s lunch?" : "Lunch between lectures?"}
        </span>
        <span className="block text-sm text-secondary">
          Pick your break and see estimated arrival windows at {hubText}
        </span>
      </span>
      <ArrowRight aria-hidden="true" className="size-5 shrink-0 transition-transform group-hover:translate-x-0.5" />
    </Link>
  );
}

export function LateNightTitle() {
  return (
    <>
      <Moon aria-hidden="true" className="size-5" />
      Late-night picks
      <DemoBadge />
    </>
  );
}

// ---------------------------------------------------------------------------

/**
 * Placeholder with the same footprint as categories, the first dish rail and the
 * lunch row. Tall enough that anything rendered after it starts below the fold.
 */
export function BrowseSkeleton() {
  return (
    <div aria-hidden="true" className="motion-safe:animate-pulse">
      <div className="mt-6 h-8 w-56 rounded-lg bg-surface" />
      <div className="-mx-4 mt-2 flex gap-3 overflow-hidden px-4 pb-2 sm:mx-0 sm:gap-4 sm:px-0">
        <div className="w-[78vw] max-w-[26rem] shrink-0 sm:w-[26rem]">
          <div className="aspect-[4/3] w-full rounded-2xl bg-surface" />
          <div className="mt-2.5 h-6 w-3/5 rounded bg-surface" />
        </div>
        {Array.from({ length: 4 }, (_, i) => (
          <div key={i} className="w-52 shrink-0 sm:w-60">
            <div className="aspect-[4/3] w-full rounded-2xl bg-surface sm:aspect-[5/6]" />
            <div className="mt-2.5 h-5 w-4/5 rounded bg-surface" />
          </div>
        ))}
      </div>
      <div className="mt-10 h-[7.5rem] rounded-2xl bg-surface" />
      <div className="mt-10 flex gap-1 overflow-hidden pb-1">
        {Array.from({ length: 9 }, (_, i) => (
          <div key={i} className="flex w-20 shrink-0 flex-col items-center gap-1.5 py-1">
            <div className="size-14 rounded-full bg-surface" />
            <div className="h-8 w-14 rounded bg-surface" />
          </div>
        ))}
      </div>
      <RailSkeleton />
    </div>
  );
}

function RailSkeleton() {
  return (
    <div className="mt-8">
      <div className="h-8 w-56 rounded-lg bg-surface sm:h-8" />
      <div className={RAIL_LIST.replace("overflow-x-auto", "overflow-hidden")}>
        {Array.from({ length: 6 }, (_, i) => (
          <div key={i} className={TILE}>
            <div className="aspect-[4/3] w-full rounded-xl bg-surface" />
            <div className="mt-2 h-[1.375rem] w-4/5 rounded bg-surface" />
            <div className="mt-0.5 h-5 w-3/5 rounded bg-surface" />
            <div className="mt-1 h-5 w-2/5 rounded bg-surface" />
          </div>
        ))}
      </div>
    </div>
  );
}

/** Reserves the pools section's usual footprint while pools load. */
export function PoolsSkeleton() {
  return (
    <div aria-hidden="true" data-pools-skeleton className="mt-10 motion-safe:animate-pulse">
      <div className="h-9 w-64 rounded-lg bg-surface" />
      <div className="mt-5 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        <div className="h-[22rem] rounded-2xl bg-surface" />
        <div className="hidden h-[22rem] rounded-2xl bg-surface sm:block" />
        <div className="hidden h-[22rem] rounded-2xl bg-surface lg:block" />
      </div>
    </div>
  );
}
