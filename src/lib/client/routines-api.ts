/**
 * Routines client adapter: `http` calls Worker B's routes (see
 * `@/lib/routines/types`), `demo` is a
 * labeled browser simulation scoped to one owner. Nothing here can place an
 * order or take a payment; routines only remember a time and, if the student
 * opts in, a reminder.
 */
import { z } from "zod";
import { DEMO_RESTAURANTS, findDemoHub } from "@/lib/marketplace/demo-catalog";
import { ApiError, request } from "./api";
import type {
  AppNotification,
  NotificationList,
  Routine,
  RoutineCreate,
  RoutineList,
  RoutineOccurrence,
  RoutineSkip,
  RoutineUpdate,
} from "./routines-types";
import {
  addDays,
  campusDate,
  campusInstant,
  campusWeekday,
  demoLatency,
  newDemoId,
  parseHHmm,
} from "./zero-wait-api";

export type RoutinesAdapter = {
  kind: "http" | "demo";
  list: () => Promise<RoutineList>;
  create: (body: RoutineCreate) => Promise<Routine>;
  update: (id: string, body: RoutineUpdate) => Promise<Routine>;
  remove: (id: string) => Promise<null>;
  /** `skip: false` restores a skipped day. */
  skip: (id: string, body: RoutineSkip) => Promise<Routine>;
  /** Simulated in-app reminders; nothing is sent by SMS, email or push. */
  notifications: () => Promise<NotificationList>;
  markRead: (id: string) => Promise<null>;
};

const path = (id: string) => `/api/routines/${encodeURIComponent(id)}`;

export const httpRoutinesAdapter: RoutinesAdapter = {
  kind: "http",
  list: () => request<RoutineList>("/api/routines"),
  create: (body) => request<Routine>("/api/routines", { method: "POST", json: body }),
  update: (id, body) => request<Routine>(path(id), { method: "PATCH", json: body }),
  remove: (id) => request<null>(path(id), { method: "DELETE" }),
  skip: (id, body) => request<Routine>(`${path(id)}/skip`, { method: "POST", json: body }),
  notifications: () => request<NotificationList>("/api/notifications"),
  markRead: (id) =>
    request<null>(`/api/notifications/${encodeURIComponent(id)}/read`, { method: "POST", json: {} }),
};

// ---- Demo simulation ------------------------------------------------------

export const DEMO_ROUTINES_PREFIX = "quad:demo-routines:";
export const DEMO_ROUTINES_EVENT = "quad:demo-routines-change";
export const UPCOMING_COUNT = 5;
const MAX_ROUTINES = 10;

const recordShape = z.object({
  id: z.string(),
  name: z.string().min(1).max(40),
  preset: z.enum(["morning_chai", "lunch_break", "post_gym", "evening_snacks", "dinner", "midnight_hunger", "custom"]),
  weekdays: z.array(z.number().int().min(0).max(6)).min(1),
  time: z.string(),
  restaurantId: z.string(),
  hubId: z.string(),
  status: z.enum(["active", "paused"]),
  reminders: z.object({ enabled: z.boolean(), minutesBefore: z.number().int().min(5).max(120) }),
  skipped: z.array(z.string()),
  version: z.number().int().min(1),
});
type DemoRecord = z.infer<typeof recordShape>;

const storeShape = z.object({
  v: z.literal(1),
  routines: z.array(recordShape),
  /** Notification ID → ISO time it was read. One reminder per occurrence, so IDs dedupe. */
  read: z.record(z.string(), z.string()).optional(),
  /** requestId → routine ID, so retries replay instead of repeating. */
  requests: z.record(z.string(), z.string()),
});
type DemoStore = z.infer<typeof storeShape>;

const EMPTY_STORE: DemoStore = { v: 1, routines: [], read: {}, requests: {} };

/** Next occurrences after `now`, in campus time. */
export function upcomingDates(weekdays: number[], time: string, now: number, count = UPCOMING_COUNT): string[] {
  const minutes = parseHHmm(time);
  if (minutes === null || weekdays.length === 0) return [];
  const dates: string[] = [];
  const today = campusDate(now);
  for (let i = 0; i < 21 && dates.length < count; i += 1) {
    const date = addDays(today, i);
    if (weekdays.includes(campusWeekday(date)) && campusInstant(date, minutes) > now) dates.push(date);
  }
  return dates;
}

function toRoutine(r: DemoRecord, now: number): Routine {
  const upcoming: RoutineOccurrence[] =
    r.status === "active"
      ? upcomingDates(r.weekdays, r.time, now).map((date) => ({
          date,
          startsAt: new Date(campusInstant(date, parseHHmm(r.time)!)).toISOString(),
          skipped: r.skipped.includes(date),
        }))
      : [];
  return {
    id: r.id,
    name: r.name,
    preset: r.preset,
    weekdays: [...r.weekdays].sort((a, b) => a - b),
    time: r.time,
    timezone: "Asia/Kolkata",
    restaurantId: r.restaurantId,
    hubId: r.hubId,
    status: r.status,
    reminders: { ...r.reminders },
    upcoming,
    version: r.version,
  };
}

function validate(fields: { name: string; weekdays: number[]; time: string; restaurantId: string; hubId: string }) {
  const name = fields.name.trim();
  if (name.length === 0 || name.length > 40) throw new ApiError(400, "invalid_request", "Give the routine a name up to 40 characters.");
  if (fields.weekdays.length === 0 || fields.weekdays.some((d) => !Number.isInteger(d) || d < 0 || d > 6)) {
    throw new ApiError(400, "invalid_request", "Choose at least one day.");
  }
  if (parseHHmm(fields.time) === null) throw new ApiError(400, "invalid_request", "Choose a time.");
  const hub = findDemoHub(fields.hubId)?.hub;
  if (!hub) throw new ApiError(400, "unknown_hub", "Choose a pickup hub.");
  const restaurant = DEMO_RESTAURANTS.find((r) => r.id === fields.restaurantId);
  if (!restaurant) throw new ApiError(400, "unknown_restaurant", "Choose a restaurant.");
  if (!restaurant.hubIds.includes(fields.hubId)) {
    throw new ApiError(409, "hub_not_served", `${restaurant.name} doesn't deliver to ${hub.name} yet.`);
  }
}

export function createDemoRoutinesAdapter(scope: string): RoutinesAdapter {
  const key = `${DEMO_ROUTINES_PREFIX}${scope}`;
  const read = (): DemoStore => {
    try {
      const parsed = storeShape.safeParse(JSON.parse(window.localStorage.getItem(key) ?? "null"));
      return parsed.success ? parsed.data : structuredClone(EMPTY_STORE);
    } catch {
      return structuredClone(EMPTY_STORE);
    }
  };
  const write = (next: DemoStore) => {
    try {
      window.localStorage.setItem(key, JSON.stringify(next));
    } catch {
      throw new ApiError(0, "storage_unavailable", "Couldn't save in this browser. Try again.");
    }
    window.dispatchEvent(new Event(DEMO_ROUTINES_EVENT));
  };
  const find = (store: DemoStore, id: string) => {
    const record = store.routines.find((r) => r.id === id);
    if (!record) throw new ApiError(404, "unknown_routine", "This routine isn't available.");
    return record;
  };
  const replay = (store: DemoStore, requestId: string) => {
    const id = store.requests[requestId];
    const record = id ? store.routines.find((r) => r.id === id) : undefined;
    return record ? toRoutine(record, Date.now()) : null;
  };
  const checkVersion = (record: DemoRecord, version: number) => {
    if (record.version !== version) {
      throw new ApiError(409, "stale_version", "This routine changed in another tab. Review the latest version.");
    }
  };

  return {
    kind: "demo",
    async list() {
      await demoLatency();
      const now = Date.now();
      return { routines: read().routines.map((r) => toRoutine(r, now)), serverTime: new Date(now).toISOString() };
    },
    async create(body) {
      await demoLatency();
      const store = read();
      const replayed = replay(store, body.requestId);
      if (replayed) return replayed;
      validate(body);
      if (store.routines.length >= MAX_ROUTINES) {
        throw new ApiError(409, "conflict", `You can keep up to ${MAX_ROUTINES} routines.`);
      }
      const record: DemoRecord = {
        id: newDemoId("rt"),
        name: body.name.trim(),
        preset: body.preset,
        weekdays: [...new Set(body.weekdays)],
        time: body.time,
        restaurantId: body.restaurantId,
        hubId: body.hubId,
        status: "active",
        // Reminders are a separate opt-in and start off.
        reminders: body.reminders ? { ...body.reminders } : { enabled: false, minutesBefore: 15 },
        skipped: [],
        version: 1,
      };
      store.routines.push(record);
      store.requests[body.requestId] = record.id;
      write(store);
      return toRoutine(record, Date.now());
    },
    async update(id, body) {
      await demoLatency();
      const store = read();
      const replayed = replay(store, body.requestId);
      if (replayed) return replayed;
      const record = find(store, id);
      checkVersion(record, body.version);
      const next = {
        name: body.name ?? record.name,
        weekdays: body.weekdays ? [...new Set(body.weekdays)] : record.weekdays,
        time: body.time ?? record.time,
        restaurantId: body.restaurantId ?? record.restaurantId,
        hubId: body.hubId ?? record.hubId,
      };
      validate(next);
      if (body.reminders) {
        const minutes = body.reminders.minutesBefore;
        if (!Number.isInteger(minutes) || minutes < 5 || minutes > 120) {
          throw new ApiError(400, "invalid_request", "Choose a reminder time.");
        }
      }
      // Changing the schedule clears skips that no longer apply.
      const scheduleChanged = next.time !== record.time || next.weekdays.join() !== record.weekdays.join();
      Object.assign(record, {
        ...next,
        name: next.name.trim(),
        status: body.status ?? record.status,
        reminders: body.reminders ? { ...body.reminders } : record.reminders,
        skipped: scheduleChanged ? [] : record.skipped,
        version: record.version + 1,
      });
      store.requests[body.requestId] = record.id;
      write(store);
      return toRoutine(record, Date.now());
    },
    async remove(id) {
      await demoLatency();
      const store = read();
      find(store, id);
      store.routines = store.routines.filter((r) => r.id !== id);
      write(store);
      return null;
    },
    async skip(id, body) {
      await demoLatency();
      const store = read();
      const replayed = replay(store, body.requestId);
      if (replayed) return replayed;
      const record = find(store, id);
      checkVersion(record, body.version);
      if (record.status !== "active") throw new ApiError(409, "conflict", "Resume this routine before skipping a day.");
      if (!upcomingDates(record.weekdays, record.time, Date.now()).includes(body.date)) {
        throw new ApiError(409, "conflict", "That day isn't one of the upcoming occurrences.");
      }
      if (body.skip === false) record.skipped = record.skipped.filter((d) => d !== body.date);
      else if (!record.skipped.includes(body.date)) record.skipped.push(body.date);
      record.version += 1;
      store.requests[body.requestId] = record.id;
      write(store);
      return toRoutine(record, Date.now());
    },
    async notifications() {
      await demoLatency();
      const store = read();
      const now = Date.now();
      const readAt = store.read ?? {};
      const notifications: AppNotification[] = [];
      for (const r of store.routines) {
        if (r.status !== "active" || !r.reminders.enabled) continue;
        const minutes = parseHHmm(r.time);
        if (minutes === null) continue;
        for (const date of upcomingDates(r.weekdays, r.time, now, 1)) {
          const startsAt = campusInstant(date, minutes);
          const due = startsAt - r.reminders.minutesBefore * 60_000;
          if (r.skipped.includes(date) || now < due) continue;
          const id = `reminder-${r.id}-${date}`;
          notifications.push({
            id,
            kind: "routine_reminder",
            title: `${r.name} soon`,
            body: "Want to plan a pickup? Nothing is ordered unless you confirm.",
            href: `/zero-wait?restaurant=${encodeURIComponent(r.restaurantId)}&hub=${encodeURIComponent(r.hubId)}&time=${encodeURIComponent(r.time)}&date=${date}`,
            createdAt: new Date(due).toISOString(),
            readAt: readAt[id] ?? null,
          });
        }
      }
      return {
        notifications,
        unread: notifications.filter((n) => n.readAt === null).length,
        serverTime: new Date(now).toISOString(),
      };
    },
    async markRead(id) {
      await demoLatency();
      const store = read();
      store.read = { ...(store.read ?? {}), [id]: store.read?.[id] ?? new Date().toISOString() };
      write(store);
      return null;
    },
  };
}
