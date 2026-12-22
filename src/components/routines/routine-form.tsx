"use client";

import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import type { RoutinePreset } from "@/lib/client/routines-types";
import { CAMPUS_TIME_LABEL, parseHHmm } from "@/lib/client/zero-wait-api";
import type { Campus, Restaurant } from "@/lib/demo/fixture";

export type RoutineDraft = {
  name: string;
  preset: RoutinePreset;
  weekdays: number[];
  time: string;
  restaurantId: string;
  hubId: string;
};

/** Monday first, as students read a week. 0 = Sunday. */
export const WEEK_ORDER = [1, 2, 3, 4, 5, 6, 0] as const;
export const DAY_SHORT = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"] as const;
const DAY_LONG = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"] as const;

type Props = {
  title: string;
  initial: RoutineDraft;
  campus: Campus;
  restaurants: Restaurant[];
  submitLabel: string;
  pending: boolean;
  error: string | null;
  onSubmit: (draft: RoutineDraft) => void;
  onCancel: () => void;
};

export function RoutineForm({ title, initial, campus, restaurants, submitLabel, pending, error, onSubmit, onCancel }: Props) {
  const id = useId();
  const headingRef = useRef<HTMLHeadingElement>(null);
  const [draft, setDraft] = useState<RoutineDraft>(initial);
  const [touched, setTouched] = useState(false);

  // Move focus to the form when it opens, so keyboard and screen reader users land on it.
  useEffect(() => {
    headingRef.current?.focus();
  }, []);

  const served = restaurants.filter((r) => r.hubIds.includes(draft.hubId));
  const restaurantServes = served.some((r) => r.id === draft.restaurantId);
  const problems = {
    name: draft.name.trim().length === 0 ? "Give this routine a name." : draft.name.trim().length > 40 ? "Use 40 characters or fewer." : null,
    weekdays: draft.weekdays.length === 0 ? "Choose at least one day." : null,
    time: parseHHmm(draft.time) === null ? "Choose a time." : null,
    restaurant: restaurantServes ? null : "Choose a restaurant that delivers to this hub.",
  };
  const valid = Object.values(problems).every((p) => p === null);

  const submit = (event: FormEvent) => {
    event.preventDefault();
    setTouched(true);
    if (valid && !pending) onSubmit({ ...draft, name: draft.name.trim() });
  };

  const toggleDay = (day: number) =>
    setDraft((d) => ({
      ...d,
      weekdays: d.weekdays.includes(day) ? d.weekdays.filter((x) => x !== day) : [...d.weekdays, day],
    }));

  return (
    <section aria-labelledby={`${id}-title`} className="max-w-2xl rounded-2xl border border-foreground p-5 sm:p-6">
      <h2 id={`${id}-title`} ref={headingRef} tabIndex={-1} className="text-xl font-semibold tracking-tight outline-none">
        {title}
      </h2>
      <form noValidate onSubmit={submit} className="mt-4 space-y-5">
        <div>
          <label htmlFor={`${id}-name`} className="text-[15px] font-semibold">
            Name
          </label>
          <input
            id={`${id}-name`}
            type="text"
            maxLength={40}
            value={draft.name}
            aria-invalid={touched && problems.name !== null}
            aria-describedby={problems.name && touched ? `${id}-name-error` : undefined}
            onChange={(e) => setDraft((d) => ({ ...d, name: e.target.value }))}
            className="mt-1.5 h-12 w-full rounded-xl border border-border-strong bg-background px-3 text-base"
          />
          {touched && problems.name ? (
            <p id={`${id}-name-error`} className="mt-1 text-sm text-error">
              {problems.name}
            </p>
          ) : null}
        </div>

        <fieldset aria-describedby={touched && problems.weekdays ? `${id}-days-error` : undefined}>
          <legend className="text-[15px] font-semibold">Days</legend>
          <div className="mt-2 flex flex-wrap gap-2">
            {WEEK_ORDER.map((day) => {
              const on = draft.weekdays.includes(day);
              return (
                <button
                  key={day}
                  type="button"
                  aria-pressed={on}
                  aria-label={DAY_LONG[day]}
                  onClick={() => toggleDay(day)}
                  className={`inline-flex size-11 items-center justify-center rounded-xl border text-sm font-semibold ${
                    on ? "border-foreground bg-foreground text-background" : "border-border-strong hover:border-foreground"
                  }`}
                >
                  {DAY_SHORT[day]}
                </button>
              );
            })}
          </div>
          {touched && problems.weekdays ? (
            <p id={`${id}-days-error`} className="mt-1 text-sm text-error">
              {problems.weekdays}
            </p>
          ) : null}
        </fieldset>

        <div>
          <label htmlFor={`${id}-time`} className="text-[15px] font-semibold">
            Time
          </label>
          <p id={`${id}-time-hint`} className="text-sm text-secondary">
            Campus time ({CAMPUS_TIME_LABEL}, Asia/Kolkata)
          </p>
          <input
            id={`${id}-time`}
            type="time"
            value={draft.time}
            aria-describedby={`${id}-time-hint`}
            aria-invalid={touched && problems.time !== null}
            onChange={(e) => setDraft((d) => ({ ...d, time: e.target.value }))}
            className="mt-1.5 h-12 w-40 rounded-xl border border-border-strong bg-background px-3 text-base tabular-nums"
          />
          {touched && problems.time ? <p className="mt-1 text-sm text-error">{problems.time}</p> : null}
        </div>

        <fieldset>
          <legend className="text-[15px] font-semibold">Pickup hub</legend>
          <div className="mt-2 space-y-2">
            {campus.hubs.map((h) => (
              <label
                key={h.id}
                className="option-card relative flex cursor-pointer flex-col rounded-xl border border-border px-4 py-3 has-[:checked]:border-foreground has-[:checked]:bg-elevated"
              >
                <input
                  type="radio"
                  name={`${id}-hub`}
                  checked={draft.hubId === h.id}
                  onChange={() => setDraft((d) => ({ ...d, hubId: h.id }))}
                  className="absolute inset-0 cursor-pointer opacity-0"
                />
                <span className="font-medium">{h.name}</span>
                <span className="text-sm text-secondary">
                  {h.location}. {h.access}.
                </span>
              </label>
            ))}
          </div>
        </fieldset>

        <div>
          <label htmlFor={`${id}-restaurant`} className="text-[15px] font-semibold">
            Restaurant
          </label>
          <select
            id={`${id}-restaurant`}
            value={restaurantServes ? draft.restaurantId : ""}
            aria-invalid={touched && problems.restaurant !== null}
            onChange={(e) => setDraft((d) => ({ ...d, restaurantId: e.target.value }))}
            className="mt-1.5 h-12 w-full rounded-xl border border-border-strong bg-background px-3 text-base"
          >
            {!restaurantServes ? <option value="">Choose a restaurant</option> : null}
            {served.map((r) => (
              <option key={r.id} value={r.id}>
                {r.name}
              </option>
            ))}
          </select>
          {served.length === 0 ? (
            <p className="mt-1 text-sm text-secondary">No restaurants deliver to this hub yet. Choose another hub.</p>
          ) : touched && problems.restaurant ? (
            <p className="mt-1 text-sm text-error">{problems.restaurant}</p>
          ) : null}
        </div>

        <p className="text-sm text-secondary">
          Saving a routine doesn&apos;t order anything. Reminders are a separate choice and start off.
        </p>

        <div className="flex flex-wrap items-center gap-3">
          <button
            type="submit"
            disabled={pending}
            className="inline-flex h-12 items-center rounded-xl bg-foreground px-5 text-[15px] font-semibold text-background hover:bg-foreground/85 disabled:opacity-50"
          >
            {pending ? "Saving…" : submitLabel}
          </button>
          <button
            type="button"
            onClick={onCancel}
            disabled={pending}
            className="inline-flex h-12 items-center rounded-xl border border-border-strong px-5 text-[15px] font-semibold hover:border-foreground disabled:opacity-50"
          >
            Cancel
          </button>
          <p role="alert" className="text-sm text-error">
            {error}
          </p>
        </div>
      </form>
    </section>
  );
}
