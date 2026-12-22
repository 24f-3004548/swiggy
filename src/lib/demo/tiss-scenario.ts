/**
 * TISS Mumbai competition demo: the single source of truth for Quick Demo
 * defaults and the replayable browser scenario.
 *
 * Everything here is SIMULATED. The browser demo runs entirely from this
 * module and the demo catalog, with no Docker, Supabase, Swiggy MCP, Sarvam or
 * credentials. Browser demo state is stored under DEMO_STORAGE_PREFIX and is
 * never written to a real account.
 *
 * buildTissDemoScenario(now) is pure and deterministic: the same `now` gives
 * the same scenario, and every time is an offset from `now`, so a fresh demo
 * never shows stale calendar dates. Build it once when a demo starts (or on an
 * explicit reset) and persist it; do not rebuild on every page load.
 */
import type { DietaryPreference } from "@/lib/demo/preferences";
import type { RoutinePreset } from "@/lib/routines/types";
import { DEMO_RESTAURANTS } from "@/lib/marketplace/demo-catalog";
import { TISS_INSTITUTION, TISS_MAIN_CAMPUS } from "./fixture";

export const TISS_SCENARIO_VERSION = 1;

export type PreferredLanguage = "en" | "hi" | "hinglish";
export type ThemePreference = "light" | "dark" | "system";

export const TISS_QUICK_DEMO = {
  institutionId: TISS_INSTITUTION.id,
  campusId: TISS_MAIN_CAMPUS.id,
  hubId: "tiss-main-gate",
  displayName: "Demo Student",
  budgetPaise: 15000,
  dietary: null as DietaryPreference | null,
  language: "en" as PreferredLanguage,
  /** "system" means: leave the viewer's own theme choice untouched. */
  theme: "system" as ThemePreference,
  restaurantIds: DEMO_RESTAURANTS.map((restaurant) => restaurant.id),
  itemCount: 30,
  scenarioVersion: TISS_SCENARIO_VERSION,
} as const;

/** Browser keys for demo state. Reset clears these and nothing else. */
export const DEMO_STORAGE_PREFIX = "quad:demo-";
/** Viewer preferences kept across a demo reset. */
export const PRESERVED_ON_RESET = ["quad:theme", "quad:language", "quad:avatar"] as const;

/** The signature fee ladder (per student, by participants 1, 2, 3, 4+). */
export const DEMO_FEE_LADDER_PAISE = [4000, 2000, 1000, 0] as const;

export type DemoPoolSpec = {
  id: string;
  hubId: string;
  restaurantId: string;
  /** Short label for cards, e.g. "Chai and snacks". */
  label: string;
  /** Simulated students already in the pool. */
  participants: number;
  capacity: number;
  /** Minutes from scenario start until the pool closes. */
  closesInMinutes: number;
};

/** Six interactive browser demo pools across both campuses. */
export const DEMO_POOL_SPECS: readonly DemoPoolSpec[] = [
  { id: "demo-pool-main-gate", hubId: "tiss-main-gate", restaurantId: "midnight-biryani", label: "Midnight Biryani", participants: 3, capacity: 4, closesInMinutes: 25 },
  { id: "demo-pool-quadrangle", hubId: "tiss-main-quadrangle", restaurantId: "tapri-chai-corner", label: "Chai and snacks", participants: 2, capacity: 4, closesInMinutes: 18 },
  { id: "demo-pool-hostel-3", hubId: "tiss-main-hostel-3", restaurantId: "desi-thali-house", label: "Budget meal pool", participants: 1, capacity: 3, closesInMinutes: 30 },
  { id: "demo-pool-new-gate", hubId: "tiss-new-gate", restaurantId: "campus-dosa-co", label: "South Indian lunch", participants: 2, capacity: 4, closesInMinutes: 22 },
  { id: "demo-pool-amphitheatre", hubId: "tiss-new-amphitheatre", restaurantId: "momo-junction", label: "Momos", participants: 3, capacity: 5, closesInMinutes: 15 },
  { id: "demo-pool-hostel-5", hubId: "tiss-new-hostel-5", restaurantId: "desi-thali-house", label: "Dinner pool", participants: 2, capacity: 4, closesInMinutes: 35 },
];

export type DemoRoutineSpec = {
  id: string;
  name: string;
  preset: Exclude<RoutinePreset, "custom">;
  /** Campus-local HH:mm. Illustrative, not an official TISS schedule. */
  time: string;
  weekdays: number[];
  restaurantId: string;
  hubId: string;
};

export const DEMO_ROUTINE_SPECS: readonly DemoRoutineSpec[] = [
  { id: "demo-routine-chai", name: "Morning chai", preset: "morning_chai", time: "08:30", weekdays: [1, 2, 3, 4, 5], restaurantId: "tapri-chai-corner", hubId: "tiss-main-quadrangle" },
  { id: "demo-routine-lunch", name: "Lunch break", preset: "lunch_break", time: "13:00", weekdays: [1, 2, 3, 4, 5], restaurantId: "desi-thali-house", hubId: "tiss-main-gate" },
  { id: "demo-routine-snacks", name: "Evening snacks", preset: "evening_snacks", time: "17:00", weekdays: [1, 2, 3, 4, 5], restaurantId: "momo-junction", hubId: "tiss-new-amphitheatre" },
  { id: "demo-routine-dinner", name: "Dinner", preset: "dinner", time: "20:00", weekdays: [0, 1, 2, 3, 4, 5, 6], restaurantId: "desi-thali-house", hubId: "tiss-new-hostel-5" },
  { id: "demo-routine-late", name: "Late-night hunger", preset: "midnight_hunger", time: "23:00", weekdays: [1, 2, 3, 4], restaurantId: "midnight-biryani", hubId: "tiss-main-hostel-3" },
];

export type DemoMealSpec = {
  id: string;
  hubId: string;
  title: string;
  venue: string;
  hostKind: "college" | "club";
  hostName: string;
  /** Minutes from scenario start. */
  startsInMinutes: number;
  durationMinutes: number;
  capacity: number;
  joined: number;
};

export const DEMO_MEAL_SPECS: readonly DemoMealSpec[] = [
  { id: "demo-meal-lunch-table", hubId: "tiss-main-quadrangle", title: "Open lunch table", venue: "Main Campus Dining Hall", hostKind: "college", hostName: "Student Affairs (simulated)", startsInMinutes: 90, durationMinutes: 60, capacity: 10, joined: 4 },
  { id: "demo-meal-momo-meetup", hubId: "tiss-new-amphitheatre", title: "Amphitheatre momo meetup", venue: "New Campus Amphitheatre", hostKind: "club", hostName: "Food Club (simulated)", startsInMinutes: 240, durationMinutes: 60, capacity: 8, joined: 5 },
];

export type DemoCircleSpec = { id: string; campusId: string; name: string; members: number };

/** Counts below 3 are shown as hidden, as in account mode. */
export const DEMO_CIRCLE_SPECS: readonly DemoCircleSpec[] = [
  { id: "tiss-main-late-night", campusId: "tiss-main", name: "Late-night study fuel", members: 14 },
  { id: "tiss-main-chai-breaks", campusId: "tiss-main", name: "Quadrangle chai breaks", members: 9 },
  { id: "tiss-main-veg-thali", campusId: "tiss-main", name: "Veg thali club", members: 6 },
  { id: "tiss-new-dinner-crew", campusId: "tiss-new", name: "New Campus dinner crew", members: 7 },
  { id: "tiss-new-momo-mondays", campusId: "tiss-new", name: "Amphitheatre momo meetups", members: 2 },
];

export type TissDemoScenario = {
  version: number;
  startedAt: string;
  pools: (DemoPoolSpec & { closesAt: string; simulated: true })[];
  routines: DemoRoutineSpec[];
  meals: (DemoMealSpec & { startsAt: string; endsAt: string; simulated: true })[];
  circles: DemoCircleSpec[];
};

const plusMinutes = (now: Date, minutes: number) => new Date(now.getTime() + minutes * 60_000).toISOString();

/** A fresh scenario anchored at `now`. Pure: no randomness, no storage. */
export function buildTissDemoScenario(now: Date): TissDemoScenario {
  return {
    version: TISS_SCENARIO_VERSION,
    startedAt: now.toISOString(),
    pools: DEMO_POOL_SPECS.map((pool) => ({ ...pool, closesAt: plusMinutes(now, pool.closesInMinutes), simulated: true as const })),
    routines: DEMO_ROUTINE_SPECS.map((routine) => ({ ...routine, weekdays: [...routine.weekdays] })),
    meals: DEMO_MEAL_SPECS.map((meal) => ({
      ...meal,
      startsAt: plusMinutes(now, meal.startsInMinutes),
      endsAt: plusMinutes(now, meal.startsInMinutes + meal.durationMinutes),
      simulated: true as const,
    })),
    circles: DEMO_CIRCLE_SPECS.map((circle) => ({ ...circle })),
  };
}
