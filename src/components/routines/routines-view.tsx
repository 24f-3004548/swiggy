"use client";

import Link from "next/link";
import { useCallback, useId, useMemo, useState } from "react";
import { BellRing, Coffee, Dumbbell, MoonStar, Plus, Repeat, Sandwich, Soup, UtensilsCrossed } from "lucide-react";
import { PRESET_DEFAULT_TIMES } from "@/lib/routines/types";
import { DemoBadge } from "@/components/demo-badge";
import { RequireHub } from "@/components/marketplace/require-hub";
import { Mascot } from "@/components/mascots/mascot";
import { StatePanel } from "@/components/ui/state-panel";
import { AccessErrorPanel, ConfirmDialog, NoticeBanner, type Notice } from "@/components/zero-wait/confirm-dialog";
import {
  mutationMessage,
  useCatalogs,
  useMutation,
  useResource,
  useRoutinesAdapter,
} from "@/components/zero-wait/use-scheduling";
import { DEMO_ROUTINES_EVENT, type RoutinesAdapter } from "@/lib/client/routines-api";
import {
  REMINDER_OPTIONS_MINUTES,
  type NotificationList,
  type Routine,
  type RoutinePreset,
} from "@/lib/client/routines-types";
import { CAMPUS_TIME_LABEL, formatCampusDay, formatMinutes, parseHHmm } from "@/lib/client/zero-wait-api";
import type { Campus, Hub, Restaurant } from "@/lib/demo/fixture";
import { DAY_SHORT, RoutineForm, WEEK_ORDER, type RoutineDraft } from "./routine-form";

const COPY = "Routines never place or pay for an order. We'll remind you; you confirm.";

type Preset = { id: Exclude<RoutinePreset, "custom">; name: string; weekdays: number[]; time: string; restaurantId: string; Icon: typeof Coffee };

// Times are illustrative starting points, not official TISS schedules.
const PRESETS: readonly Preset[] = [
  { id: "morning_chai", name: "Morning Chai", weekdays: [1, 2, 3, 4, 5], time: PRESET_DEFAULT_TIMES.morning_chai, restaurantId: "tapri-chai-corner", Icon: Coffee },
  { id: "lunch_break", name: "Lunch Break", weekdays: [1, 2, 3, 4, 5], time: PRESET_DEFAULT_TIMES.lunch_break, restaurantId: "desi-thali-house", Icon: UtensilsCrossed },
  { id: "post_gym", name: "Post-Gym Meals", weekdays: [1, 3, 5], time: PRESET_DEFAULT_TIMES.post_gym, restaurantId: "green-tiffin", Icon: Dumbbell },
  { id: "evening_snacks", name: "Evening Snacks", weekdays: [0, 1, 2, 3, 4, 5, 6], time: PRESET_DEFAULT_TIMES.evening_snacks, restaurantId: "momo-junction", Icon: Sandwich },
  { id: "dinner", name: "Dinner", weekdays: [0, 1, 2, 3, 4, 5, 6], time: PRESET_DEFAULT_TIMES.dinner, restaurantId: "desi-thali-house", Icon: Soup },
  { id: "midnight_hunger", name: "Midnight Hunger", weekdays: [5, 6], time: PRESET_DEFAULT_TIMES.midnight_hunger, restaurantId: "midnight-biryani", Icon: MoonStar },
];

export function RoutinesSkeleton() {
  return (
    <div aria-busy="true" aria-label="Loading routines" className="space-y-4 motion-safe:animate-pulse">
      <div className="h-10 w-48 rounded-lg bg-surface" />
      <div className="h-24 rounded-2xl bg-surface" />
      <div className="h-48 rounded-2xl bg-surface" />
    </div>
  );
}

export function RoutinesView() {
  return (
    <RequireHub fallback={<RoutinesSkeleton />}>{({ campus, hub }) => <Routines campus={campus} currentHub={hub} />}</RequireHub>
  );
}

export function describeDays(weekdays: number[]): string {
  const set = new Set(weekdays);
  if (set.size === 7) return "Every day";
  if (set.size === 5 && [1, 2, 3, 4, 5].every((d) => set.has(d))) return "Weekdays";
  if (set.size === 2 && set.has(0) && set.has(6)) return "Weekends";
  return WEEK_ORDER.filter((d) => set.has(d))
    .map((d) => DAY_SHORT[d])
    .join(", ");
}

function timeLabel(time: string) {
  const minutes = parseHHmm(time);
  return minutes === null ? time : `${formatMinutes(minutes)} ${CAMPUS_TIME_LABEL}`;
}

type Editing = { mode: "create"; draft: RoutineDraft; title: string } | { mode: "edit"; routine: Routine } | null;

function Routines({ campus, currentHub }: { campus: Campus; currentHub: Hub }) {
  const owned = useRoutinesAdapter();
  const adapter = owned?.adapter ?? null;
  const fetcher = useCallback(
    async () => (adapter ? (await adapter.list()).routines : Promise.reject(new Error("no adapter"))),
    [adapter],
  );
  const list = useResource<Routine[]>(owned ? `${owned.scope}:routines` : null, adapter ? fetcher : null, {
    pollMs: 60_000,
    events: [DEMO_ROUTINES_EVENT],
    fallback: "Couldn't load your routines.",
  });
  const catalogs = useCatalogs(campus.hubs.map((h) => h.id));
  const restaurants = useMemo(() => {
    const seen = new Map<string, Restaurant>();
    for (const c of catalogs.data?.values() ?? []) for (const r of c.restaurants) if (!seen.has(r.id)) seen.set(r.id, r);
    return [...seen.values()];
  }, [catalogs.data]);
  const { pending, run } = useMutation(owned?.scope ?? "");
  const [editing, setEditing] = useState<Editing>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [notice, setNotice] = useState<Notice>(null);
  const [deleting, setDeleting] = useState<Routine | null>(null);

  const header = (
    <header className="max-w-2xl">
      <h1 className="flex flex-wrap items-center gap-3 text-3xl font-semibold tracking-tight sm:text-4xl">
        Routines
        {owned?.simulated ? <DemoBadge /> : null}
      </h1>
      <p className="mt-2 text-[15px] text-secondary">
        Save the meal times you repeat each week, then plan each pickup in a tap.
      </p>
      <p className="mt-3 flex items-start gap-2 rounded-xl bg-elevated px-4 py-3 text-[15px] font-medium">
        <Repeat aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
        {COPY}
      </p>
    </header>
  );

  if (!owned || list.loading || catalogs.loading) {
    return (
      <div className="space-y-8">
        {header}
        <RoutinesSkeleton />
      </div>
    );
  }
  if (!list.data && list.error && (list.error.status === 401 || list.error.status === 403)) {
    return (
      <div className="space-y-8">
        {header}
        <AccessErrorPanel error={list.error} />
      </div>
    );
  }
  if (!list.data) {
    return (
      <div className="space-y-8">
        {header}
        <StatePanel
          tone="error"
          title="Couldn't load your routines"
          body={list.error?.message}
          action={{ label: "Try again", onClick: list.retry }}
        />
      </div>
    );
  }

  const routines = list.data;
  const nameOf = (id: string) => restaurants.find((r) => r.id === id)?.name ?? "Restaurant";
  const hubOf = (id: string) => campus.hubs.find((h) => h.id === id);
  const replace = (next: Routine) => list.setData(routines.map((r) => (r.id === next.id ? next : r)));

  const startPreset = (preset: Preset) => {
    const servesCurrent = restaurants.find((r) => r.id === preset.restaurantId)?.hubIds.includes(currentHub.id);
    const hubId = servesCurrent ? currentHub.id : (restaurants.find((r) => r.id === preset.restaurantId)?.hubIds[0] ?? currentHub.id);
    setFormError(null);
    setEditing({
      mode: "create",
      title: `New routine: ${preset.name}`,
      draft: { name: preset.name, preset: preset.id, weekdays: preset.weekdays, time: preset.time, restaurantId: preset.restaurantId, hubId },
    });
  };
  const startCustom = () => {
    setFormError(null);
    setEditing({
      mode: "create",
      title: "New routine",
      draft: {
        name: "",
        preset: "custom",
        weekdays: [1, 2, 3, 4, 5],
        time: "13:00",
        restaurantId: restaurants.find((r) => r.hubIds.includes(currentHub.id))?.id ?? "",
        hubId: currentHub.id,
      },
    });
  };

  const save = async (draft: RoutineDraft) => {
    if (!editing) return;
    setFormError(null);
    const result =
      editing.mode === "create"
        ? await run(`create:${JSON.stringify(draft)}`, (requestId) =>
            owned.adapter.create({ ...draft, requestId }),
          )
        : await run(`edit:${editing.routine.id}:${JSON.stringify(draft)}`, (requestId) =>
            owned.adapter.update(editing.routine.id, {
              name: draft.name,
              weekdays: draft.weekdays,
              time: draft.time,
              restaurantId: draft.restaurantId,
              hubId: draft.hubId,
              version: editing.routine.version,
              requestId,
            }),
          );
    if (result.ok) {
      const saved = result.value;
      list.setData(editing.mode === "create" ? [...routines, saved] : routines.map((r) => (r.id === saved.id ? saved : r)));
      setEditing(null);
      setNotice({ tone: "info", text: editing.mode === "create" ? `Saved “${saved.name}”. Nothing was ordered.` : `Updated “${saved.name}”.` });
    } else if (result.error) {
      setFormError(mutationMessage(result.error, "Couldn't save. Try again."));
      void list.load();
    }
  };

  const mutate = async (key: string, call: (requestId: string) => Promise<Routine>, success: string) => {
    setNotice(null);
    const result = await run(key, call);
    if (result.ok) {
      replace(result.value);
      setNotice({ tone: "info", text: success });
    } else if (result.error) {
      setNotice({ tone: "error", text: mutationMessage(result.error, "Couldn't reach Quad. Your change may not have saved. Try again.") });
      void list.load();
    }
  };

  const remove = async () => {
    if (!deleting) return;
    const target = deleting;
    const result = await run(`delete:${target.id}`, () => owned.adapter.remove(target.id));
    setDeleting(null);
    if (result.ok) {
      list.setData(routines.filter((r) => r.id !== target.id));
      setNotice({ tone: "info", text: `Cancelled “${target.name}”. No future reminders will be sent for it.` });
    } else if (result.error) {
      setNotice({ tone: "error", text: mutationMessage(result.error, "Couldn't reach Quad. Try again.") });
    }
  };

  return (
    <div className="space-y-10">
      {header}

      <NoticeBanner notice={notice} onDismiss={() => setNotice(null)} />

      {editing ? (
        <RoutineForm
          key={editing.mode === "edit" ? editing.routine.id : editing.title}
          title={editing.mode === "edit" ? `Edit ${editing.routine.name}` : editing.title}
          initial={
            editing.mode === "edit"
              ? {
                  name: editing.routine.name,
                  preset: editing.routine.preset,
                  weekdays: editing.routine.weekdays,
                  time: editing.routine.time,
                  restaurantId: editing.routine.restaurantId,
                  hubId: editing.routine.hubId,
                }
              : editing.draft
          }
          campus={campus}
          restaurants={restaurants}
          submitLabel={editing.mode === "edit" ? "Save changes" : "Save routine"}
          pending={pending !== null}
          error={formError}
          onSubmit={(draft) => void save(draft)}
          onCancel={() => setEditing(null)}
        />
      ) : (
        <section aria-labelledby="presets-title">
          <h2 id="presets-title" className="text-xl font-semibold tracking-tight">
            Start from a preset
          </h2>
          <p className="mt-1 text-sm text-secondary">
            Preset times are illustrative, not official TISS schedules. You can change the days, time, restaurant and
            hub before saving.
          </p>
          <ul className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {PRESETS.map((p) => (
              <li key={p.id}>
                <button
                  type="button"
                  onClick={() => startPreset(p)}
                  className="flex w-full items-start gap-3 rounded-2xl border border-border p-4 text-left hover:border-foreground"
                >
                  <span aria-hidden="true" className="flex size-11 shrink-0 items-center justify-center rounded-xl bg-surface">
                    <p.Icon className="size-5" />
                  </span>
                  <span className="min-w-0">
                    <span className="block font-semibold">{p.name}</span>
                    <span className="block text-sm text-secondary">
                      {describeDays(p.weekdays)} · {timeLabel(p.time)}
                    </span>
                    <span className="block text-sm text-secondary">{nameOf(p.restaurantId)}</span>
                  </span>
                </button>
              </li>
            ))}
            <li>
              <button
                type="button"
                onClick={startCustom}
                className="flex h-full min-h-20 w-full items-center gap-3 rounded-2xl border border-dashed border-border-strong p-4 text-left font-semibold hover:border-foreground"
              >
                <Plus aria-hidden="true" className="size-5" />
                Create your own
              </button>
            </li>
          </ul>
        </section>
      )}

      <Inbox scope={owned.scope} adapter={owned.adapter} simulated={owned.simulated} />

      <section aria-labelledby="mine-title">
        <h2 id="mine-title" className="text-xl font-semibold tracking-tight">
          Your routines
        </h2>
        {list.error ? (
          <p role="status" className="mt-2 text-sm text-secondary">
            Couldn&apos;t refresh. Showing the routines we last loaded.
          </p>
        ) : null}
        {routines.length === 0 ? (
          <div className="mt-4">
            <StatePanel
              title="No routines yet"
              illustration={<Mascot character="bun" mood="think" size={88} />}
              body="Pick a preset or create your own. A routine remembers when you usually eat; it never orders for you."
              action={editing ? undefined : { label: "Create a routine", onClick: startCustom }}
            />
          </div>
        ) : (
          <ul className="mt-4 space-y-4">
            {routines.map((r) => (
              <li key={r.id}>
                <RoutineCard
                  routine={r}
                  restaurant={nameOf(r.restaurantId)}
                  hub={hubOf(r.hubId)}
                  pending={pending}
                  simulated={owned.simulated}
                  onEdit={() => {
                    setFormError(null);
                    setEditing({ mode: "edit", routine: r });
                  }}
                  onToggle={() =>
                    void mutate(
                      `status:${r.id}`,
                      (requestId) =>
                        owned.adapter.update(r.id, {
                          status: r.status === "active" ? "paused" : "active",
                          version: r.version,
                          requestId,
                        }),
                      r.status === "active" ? `Paused “${r.name}”. No reminders while it's paused.` : `Resumed “${r.name}”.`,
                    )
                  }
                  onSkip={(date, skip = true) =>
                    void mutate(
                      `${skip ? "skip" : "unskip"}:${r.id}:${date}`,
                      (requestId) => owned.adapter.skip(r.id, { date, skip, version: r.version, requestId }),
                      skip
                        ? `Skipped ${formatCampusDay(date)}. The routine continues after that.`
                        : `${formatCampusDay(date)} is back on.`,
                    )
                  }
                  onReminders={(enabled, minutesBefore) =>
                    void mutate(
                      `reminders:${r.id}`,
                      (requestId) =>
                        owned.adapter.update(r.id, { reminders: { enabled, minutesBefore }, version: r.version, requestId }),
                      enabled ? `Reminders on, ${minutesBefore} minutes before.` : "Reminders off.",
                    )
                  }
                  onDelete={() => setDeleting(r)}
                />
              </li>
            ))}
          </ul>
        )}
      </section>

      <ConfirmDialog
        open={deleting !== null}
        title="Cancel this routine?"
        confirmLabel="Cancel routine"
        pendingLabel="Cancelling…"
        cancelLabel="Keep routine"
        destructive
        pending={pending !== null && pending.startsWith("delete:")}
        onCancel={() => setDeleting(null)}
        onConfirm={() => void remove()}
      >
        <p>
          “{deleting?.name}” and its reminders will stop. Pickups you&apos;ve already reserved in Zero-Wait aren&apos;t
          affected.
        </p>
      </ConfirmDialog>
    </div>
  );
}

function RoutineCard({
  routine: r,
  restaurant,
  hub,
  pending,
  simulated,
  onEdit,
  onToggle,
  onSkip,
  onReminders,
  onDelete,
}: {
  routine: Routine;
  restaurant: string;
  hub: Hub | undefined;
  pending: string | null;
  simulated: boolean;
  onEdit: () => void;
  onToggle: () => void;
  onSkip: (date: string, skip?: boolean) => void;
  onReminders: (enabled: boolean, minutesBefore: number) => void;
  onDelete: () => void;
}) {
  const id = useId();
  const busy = pending !== null;
  const paused = r.status === "paused";
  const minutes = parseHHmm(r.time);
  const nextActive = r.upcoming.find((o) => !o.skipped);

  return (
    <article aria-labelledby={`${id}-name`} className="rounded-2xl border border-border p-5 sm:p-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 id={`${id}-name`} className="text-lg font-semibold tracking-tight">
            {r.name}
          </h3>
          <p className="text-[15px] text-secondary">
            {describeDays(r.weekdays)} · {timeLabel(r.time)}
          </p>
          <p className="text-[15px] text-secondary">
            {restaurant} · {hub?.name ?? "Pickup hub"}
          </p>
        </div>
        <span
          className={`inline-flex h-7 items-center rounded-md border px-2 text-sm font-medium ${
            paused ? "border-border-strong text-secondary" : "border-success/40 text-success"
          }`}
        >
          {paused ? "Paused" : "Active"}
        </span>
      </div>

      <div className="mt-4 flex flex-wrap gap-2">
        <button type="button" disabled={busy} onClick={onEdit} className={SECONDARY}>
          Edit
        </button>
        <button type="button" disabled={busy} onClick={onToggle} className={SECONDARY}>
          {pending === `status:${r.id}` ? "Saving…" : paused ? "Resume" : "Pause"}
        </button>
        {nextActive ? (
          <button type="button" disabled={busy} onClick={() => onSkip(nextActive.date)} className={SECONDARY}>
            Skip next ({formatCampusDay(nextActive.date)})
          </button>
        ) : null}
        <button
          type="button"
          disabled={busy}
          onClick={onDelete}
          className="inline-flex h-11 items-center rounded-xl px-3 text-[15px] font-semibold text-error hover:bg-error/5 disabled:opacity-50"
        >
          Cancel routine
        </button>
      </div>

      <div className="mt-5 grid gap-5 lg:grid-cols-2">
        <section aria-labelledby={`${id}-upcoming`}>
          <h4 id={`${id}-upcoming`} className="text-[15px] font-semibold">
            Upcoming
          </h4>
          {paused ? (
            <p className="mt-1 text-sm text-secondary">Paused. Resume to see upcoming days.</p>
          ) : r.upcoming.length === 0 ? (
            <p className="mt-1 text-sm text-secondary">No upcoming days.</p>
          ) : (
            <ul className="mt-2 divide-y divide-border border-y border-border">
              {r.upcoming.map((o) => (
                <li key={o.date} className="flex min-h-12 flex-wrap items-center gap-x-3 gap-y-1 py-2">
                  <span className={`flex-1 text-[15px] tabular-nums ${o.skipped ? "text-secondary line-through" : ""}`}>
                    {formatCampusDay(o.date)} · {minutes !== null ? formatMinutes(minutes) : r.time}
                  </span>
                  {o.skipped ? (
                    <>
                      <span className="text-sm text-secondary">Skipped</span>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => onSkip(o.date, false)}
                        aria-label={`Undo skip for ${formatCampusDay(o.date)}`}
                        className="inline-flex h-11 items-center rounded-xl px-2 text-[15px] font-semibold underline underline-offset-4 hover:text-secondary disabled:opacity-50"
                      >
                        Undo skip
                      </button>
                    </>
                  ) : (
                    <Link
                      href={`/zero-wait?restaurant=${encodeURIComponent(r.restaurantId)}&hub=${encodeURIComponent(r.hubId)}&time=${encodeURIComponent(r.time)}&date=${o.date}`}
                      aria-label={`Plan pickup for ${formatCampusDay(o.date)}`}
                      className="inline-flex h-11 items-center rounded-xl px-2 text-[15px] font-semibold underline underline-offset-4 hover:text-secondary"
                    >
                      Plan pickup
                    </Link>
                  )}
                </li>
              ))}
            </ul>
          )}
        </section>

        <Reminders
          key={`${r.reminders.enabled}:${r.reminders.minutesBefore}`}
          routine={r}
          pending={pending === `reminders:${r.id}`}
          disabled={busy}
          simulated={simulated}
          onSave={onReminders}
        />
      </div>
    </article>
  );
}

const SECONDARY =
  "inline-flex h-11 items-center rounded-xl border border-border-strong px-3 text-[15px] font-semibold hover:border-foreground disabled:opacity-50";

/** Reminder consent lives apart from the routine itself, and starts off. */
function Reminders({
  routine: r,
  pending,
  disabled,
  simulated,
  onSave,
}: {
  routine: Routine;
  pending: boolean;
  disabled: boolean;
  simulated: boolean;
  onSave: (enabled: boolean, minutesBefore: number) => void;
}) {
  const id = useId();
  const [enabled, setEnabled] = useState(r.reminders.enabled);
  const [minutesBefore, setMinutesBefore] = useState(r.reminders.minutesBefore);
  const dirty = enabled !== r.reminders.enabled || (enabled && minutesBefore !== r.reminders.minutesBefore);

  return (
    <section aria-labelledby={`${id}-title`} className="rounded-xl bg-elevated p-4">
      <h4 id={`${id}-title`} className="flex items-center gap-2 text-[15px] font-semibold">
        <BellRing aria-hidden="true" className="size-4" />
        Reminders
      </h4>
      <p className="mt-1 text-sm text-secondary">
        Optional and off unless you turn them on. One reminder per day, and you can turn it off any time.
      </p>
      <form
        className="mt-3 space-y-3"
        onSubmit={(e) => {
          e.preventDefault();
          if (dirty && !disabled) onSave(enabled, minutesBefore);
        }}
      >
        <label className="flex min-h-11 cursor-pointer items-center gap-3 text-[15px]">
          <input
            type="checkbox"
            checked={enabled}
            onChange={(e) => setEnabled(e.target.checked)}
            className="size-5 accent-foreground"
          />
          Remind me before each pickup time
        </label>
        {enabled ? (
          <div>
            <label htmlFor={`${id}-minutes`} className="text-sm font-medium">
              How early
            </label>
            <select
              id={`${id}-minutes`}
              value={minutesBefore}
              onChange={(e) => setMinutesBefore(Number(e.target.value))}
              className="mt-1 h-11 w-full rounded-xl border border-border-strong bg-background px-3 text-base"
            >
              {REMINDER_OPTIONS_MINUTES.map((m) => (
                <option key={m} value={m}>
                  {m} minutes before
                </option>
              ))}
            </select>
          </div>
        ) : null}
        <button
          type="submit"
          disabled={!dirty || disabled}
          className="inline-flex h-11 items-center rounded-xl bg-foreground px-4 text-[15px] font-semibold text-background disabled:opacity-40"
        >
          {pending ? "Saving…" : "Save reminder choice"}
        </button>
        {r.reminders.enabled && r.status === "active" ? (
          <p className="text-sm text-secondary">
            On, {r.reminders.minutesBefore} minutes before.{simulated ? " Simulated: no notification is sent in the demo." : ""}
          </p>
        ) : null}
      </form>
    </section>
  );
}

/** Simulated in-app reminders. Each links to a prefilled plan; none orders anything. */
function Inbox({ scope, adapter, simulated }: { scope: string; adapter: RoutinesAdapter; simulated: boolean }) {
  const fetcher = useCallback(() => adapter.notifications(), [adapter]);
  const inbox = useResource<NotificationList>(`${scope}:notifications`, fetcher, {
    pollMs: 60_000,
    events: [DEMO_ROUTINES_EVENT],
    fallback: "Couldn't load reminders.",
  });
  const { pending, run } = useMutation(`${scope}:inbox`);
  const items = inbox.data?.notifications ?? [];
  if (items.length === 0) return null;

  const markRead = async (id: string) => {
    const result = await run(`read:${id}`, () => adapter.markRead(id));
    if (result.ok && inbox.data) {
      const notifications = inbox.data.notifications.map((n) => (n.id === id ? { ...n, readAt: new Date().toISOString() } : n));
      inbox.setData({ ...inbox.data, notifications, unread: notifications.filter((n) => n.readAt === null).length });
    }
  };

  return (
    <section aria-labelledby="inbox-title">
      <h2 id="inbox-title" className="flex flex-wrap items-center gap-2 text-xl font-semibold tracking-tight">
        Reminder inbox
        {inbox.data && inbox.data.unread > 0 ? (
          <span className="text-[15px] font-medium text-secondary">· {inbox.data.unread} unread</span>
        ) : null}
        {simulated ? <DemoBadge label="Simulated, in-app only" /> : null}
      </h2>
      <ul className="mt-3 max-w-3xl divide-y divide-border border-y border-border">
        {items.map((n) => (
          <li key={n.id} className="flex flex-wrap items-center gap-3 py-3">
            <BellRing aria-hidden="true" className={`size-5 shrink-0 ${n.readAt ? "text-secondary" : "text-foreground"}`} />
            <div className="min-w-0 flex-1">
              <p className={n.readAt ? "text-secondary" : "font-semibold"}>{n.title}</p>
              <p className="text-sm text-secondary">{n.body}</p>
            </div>
            <Link
              href={n.href}
              onClick={() => (n.readAt ? undefined : void markRead(n.id))}
              className="inline-flex h-11 items-center rounded-xl border border-border-strong px-3 text-[15px] font-semibold hover:border-foreground"
            >
              Plan pickup
            </Link>
            {n.readAt ? null : (
              <button
                type="button"
                disabled={pending !== null}
                onClick={() => void markRead(n.id)}
                className="inline-flex h-11 items-center px-2 text-[15px] font-medium underline underline-offset-4 disabled:opacity-50"
              >
                Mark as read
              </button>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}
