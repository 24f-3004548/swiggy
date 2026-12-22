/**
 * Routine Pools shared contract (issue #9). Worker B owns these definitions.
 *
 * A routine is a recurring meal window in campus local time (Asia/Kolkata).
 * It never places, confirms or pays for an order: an occurrence only offers a
 * prefilled Zero-Wait or pool flow that the student completes explicitly.
 * Reminders are a separate, off-by-default opt-in.
 *
 * Routes (account mode only):
 *   GET    /api/routines                         → RoutineList
 *   POST   /api/routines          RoutineCreate  → Routine (201). Retry with the same requestId returns the same routine.
 *   PATCH  /api/routines/:id      RoutineUpdate  → Routine. Pause/resume via `status`.
 *   DELETE /api/routines/:id                     → 204. Cancels the routine and its pending reminders.
 *   POST   /api/routines/:id/skip RoutineSkip    → Routine. Skipping again is a no-op; `skip: false` restores.
 *   GET    /api/notifications                    → NotificationList (simulated in-app reminders)
 *   POST   /api/notifications/:id/read           → 204
 */

export type RoutinePreset =
  | "morning_chai"
  | "lunch_break"
  | "post_gym"
  | "evening_snacks"
  | "dinner"
  | "midnight_hunger"
  | "custom";

/** Illustrative default times for presets. Not official campus schedules. */
export const PRESET_DEFAULT_TIMES: Record<Exclude<RoutinePreset, "custom">, string> = {
  morning_chai: "08:30",
  lunch_break: "13:00",
  post_gym: "19:00",
  evening_snacks: "17:00",
  dinner: "20:00",
  midnight_hunger: "23:00",
};

export type RoutineStatus = "active" | "paused";

export type RoutineReminders = { enabled: boolean; minutesBefore: number };

export type RoutineOccurrence = {
  /** Campus date, YYYY-MM-DD. */
  date: string;
  /** UTC instant of the routine time on that campus date. */
  startsAt: string;
  skipped: boolean;
};

export type Routine = {
  id: string;
  name: string;
  preset: RoutinePreset;
  /** 0 = Sunday … 6 = Saturday, on the campus calendar. */
  weekdays: number[];
  /** HH:mm in campus local time. */
  time: string;
  timezone: "Asia/Kolkata";
  restaurantId: string;
  hubId: string;
  status: RoutineStatus;
  reminders: RoutineReminders;
  /** Next occurrences (up to 5), empty while paused. Generated deterministically. */
  upcoming: RoutineOccurrence[];
  version: number;
};

export type RoutineList = { routines: Routine[]; serverTime: string };

export type RoutineCreate = {
  name: string;
  preset: RoutinePreset;
  weekdays: number[];
  time: string;
  restaurantId: string;
  hubId: string;
  /** Optional; reminders stay off unless the student opts in. */
  reminders?: RoutineReminders;
  requestId: string;
};

export type RoutineUpdate = {
  name?: string;
  weekdays?: number[];
  time?: string;
  restaurantId?: string;
  hubId?: string;
  status?: RoutineStatus;
  reminders?: RoutineReminders;
  version: number;
  requestId: string;
};

export type RoutineSkip = { date: string; skip?: boolean; version: number; requestId: string };

export const REMINDER_OPTIONS_MINUTES: readonly number[] = [10, 15, 30, 60];

export const ROUTINE_LIMITS = { maxRoutines: 10, upcomingCount: 5, nameMax: 40 } as const;

/**
 * Simulated notification. Delivered in-app only; no SMS, email or push is
 * sent. One per routine occurrence at most, never for a skipped or paused one.
 */
export type AppNotification = {
  id: string;
  kind: "routine_reminder" | "reservation_delay" | "reservation_change";
  title: string;
  body: string;
  /** In-app link, e.g. "/zero-wait?routine=…". */
  href: string;
  createdAt: string;
  readAt: string | null;
};

export type NotificationList = { notifications: AppNotification[]; unread: number; serverTime: string };

export type RoutineErrorCode =
  | "unknown_routine"
  | "routine_limit"
  | "invalid_schedule"
  | "unknown_restaurant"
  | "hub_not_served"
  | "stale_version";
