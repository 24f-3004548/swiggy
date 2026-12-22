"use client";

import { useRef, useState } from "react";
import { CheckCircle2 } from "lucide-react";
import { ConfirmDialog, buttonClass, fieldClass } from "@/components/ops/ops-dialog";
import { LoadFailure, OpsFrame, isStale, mutationMessage } from "@/components/ops/ops-frame";
import { useLoad } from "@/components/ops/use-load";
import { useRequestIds } from "@/components/ops/use-ops";
import { StatePanel } from "@/components/ui/state-panel";
import type { OpsAdapter } from "@/lib/client/ops-api";
import type { FeedbackCreate, IncidentRow, Onboarding, OnboardingTask } from "@/lib/client/ops-types";

const PATH = "/ambassador";

export function AmbassadorView() {
  return (
    <OpsFrame
      area="ambassador"
      defaultRole="ambassador"
      demoRoles={["ambassador", "staff", "vendor", "admin", "student"]}
      allowedRoles={["ambassador"]}
      title="Ambassador tools"
      description="Onboarding tasks, hub feedback and escalations for your assigned campus. Metrics are aggregate only."
      path={PATH}
    >
      {(ops) => <AmbassadorBody adapter={ops.adapter} sourceKey={ops.key} />}
    </OpsFrame>
  );
}

function AmbassadorBody({ adapter, sourceKey }: { adapter: OpsAdapter; sourceKey: string }) {
  const onboarding = useLoad(`onboarding:${sourceKey}`, () => adapter.ambassador.onboarding());
  const [metricsToken, setMetricsToken] = useState(0);

  if (onboarding.load.status === "loading") {
    return <div aria-busy="true" aria-label="Loading your campus" className="h-48 rounded-2xl bg-surface motion-safe:animate-pulse" />;
  }
  if (onboarding.load.status === "error") {
    return <LoadFailure error={onboarding.load.error} path={PATH} onRetry={onboarding.reload} what="your campus" />;
  }
  const data = onboarding.load.data;
  const refreshMetrics = () => setMetricsToken((n) => n + 1);
  return (
    <div className="space-y-10">
      <p className="text-[15px]">
        Assigned campus: <span className="font-semibold">{data.campus.name}</span>
      </p>
      <Checklist
        adapter={adapter}
        data={data}
        onTask={(task) => onboarding.set((d) => ({ ...d, tasks: d.tasks.map((t) => (t.id === task.id ? task : t)) }))}
        onStale={onboarding.reload}
      />
      <div className="grid gap-10 lg:grid-cols-2">
        <FeedbackForm adapter={adapter} hubs={data.hubs} onSent={refreshMetrics} />
        <EscalationForm adapter={adapter} hubs={data.hubs} onSent={refreshMetrics} />
      </div>
      <Metrics adapter={adapter} sourceKey={sourceKey} token={metricsToken} />
    </div>
  );
}

function Checklist({
  adapter,
  data,
  onTask,
  onStale,
}: {
  adapter: OpsAdapter;
  data: Onboarding;
  onTask: (task: OnboardingTask) => void;
  onStale: () => void;
}) {
  const [errors, setErrors] = useState<Record<string, string>>({});
  const pending = useRef(new Set<string>());
  const { idFor, done } = useRequestIds();
  const complete = data.tasks.filter((t) => t.done).length;

  async function toggle(task: OnboardingTask) {
    if (pending.current.has(task.id)) return;
    pending.current.add(task.id);
    const next = !task.done;
    onTask({ ...task, done: next });
    setErrors((e) => ({ ...e, [task.id]: "" }));
    const key = `task:${task.id}:${task.version}:${next}`;
    try {
      const saved = await adapter.ambassador.setTask(task.id, { done: next, version: task.version, requestId: idFor(key) });
      done(key);
      onTask(saved);
    } catch (e) {
      onTask(task);
      setErrors((s) => ({ ...s, [task.id]: mutationMessage(e) }));
      if (isStale(e)) onStale();
    } finally {
      pending.current.delete(task.id);
    }
  }

  return (
    <section aria-labelledby="amb-checklist">
      <h2 id="amb-checklist" className="text-xl font-semibold tracking-tight">
        Onboarding checklist
      </h2>
      <p className="mt-1 text-[15px] text-secondary" aria-live="polite">
        {complete} of {data.tasks.length} done
      </p>
      {data.tasks.length === 0 ? (
        <StatePanel title="No onboarding tasks" body="Your campus team hasn't assigned any tasks yet." />
      ) : (
        <ul className="mt-3 divide-y divide-border rounded-2xl border border-border">
          {data.tasks.map((task) => (
            <li key={task.id} className="px-4 py-2">
              <label className="flex min-h-11 items-start gap-3">
                <input type="checkbox" checked={task.done} onChange={() => void toggle(task)} className="mt-1 size-5 shrink-0" />
                <span>
                  <span className={`block font-medium ${task.done ? "text-secondary line-through" : ""}`}>{task.label}</span>
                  <span className="block text-sm text-secondary">{task.detail}</span>
                </span>
              </label>
              {errors[task.id] ? (
                <p role="alert" className="mt-1 text-sm text-error">
                  {errors[task.id]}
                </p>
              ) : null}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

const CATEGORIES: { value: FeedbackCreate["category"]; label: string }[] = [
  { value: "signage", label: "Signage" },
  { value: "wait", label: "Waiting time" },
  { value: "accessibility", label: "Accessibility" },
  { value: "cleanliness", label: "Cleanliness" },
  { value: "other", label: "Other" },
];

function FeedbackForm({ adapter, hubs, onSent }: { adapter: OpsAdapter; hubs: Onboarding["hubs"]; onSent: () => void }) {
  const [hubId, setHubId] = useState(hubs[0]?.id ?? "");
  const [category, setCategory] = useState<FeedbackCreate["category"]>("signage");
  const [rating, setRating] = useState<FeedbackCreate["rating"] | null>(null);
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const guard = useRef(false);
  const { idFor, done } = useRequestIds();

  async function submit() {
    if (guard.current) return;
    if (!rating) {
      setError("Choose a rating.");
      return;
    }
    guard.current = true;
    setBusy(true);
    setError(null);
    setSent(null);
    const key = `fb:${hubId}:${category}:${rating}:${note}`;
    try {
      await adapter.ambassador.feedback({ hubId, category, rating, note: note.trim(), requestId: idFor(key) });
      done(key);
      setSent(`Feedback for ${hubs.find((h) => h.id === hubId)?.name ?? "the hub"} sent to the campus team.`);
      setNote("");
      setRating(null);
      onSent();
    } catch (e) {
      setError(mutationMessage(e));
    } finally {
      guard.current = false;
      setBusy(false);
    }
  }

  return (
    <section aria-labelledby="amb-feedback" className="rounded-2xl border border-border p-4 sm:p-6">
      <h2 id="amb-feedback" className="text-xl font-semibold tracking-tight">
        Hub feedback
      </h2>
      <form
        className="mt-3 space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          void submit();
        }}
      >
        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label htmlFor="fb-hub" className="text-sm font-medium">
              Hub
            </label>
            <select id="fb-hub" value={hubId} onChange={(e) => setHubId(e.target.value)} className={`${fieldClass} mt-1`}>
              {hubs.map((h) => (
                <option key={h.id} value={h.id}>
                  {h.name}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="fb-category" className="text-sm font-medium">
              Topic
            </label>
            <select
              id="fb-category"
              value={category}
              onChange={(e) => setCategory(e.target.value as FeedbackCreate["category"])}
              className={`${fieldClass} mt-1`}
            >
              {CATEGORIES.map((c) => (
                <option key={c.value} value={c.value}>
                  {c.label}
                </option>
              ))}
            </select>
          </div>
        </div>
        <fieldset>
          <legend className="text-sm font-medium">Rating</legend>
          <div className="mt-1 flex flex-wrap gap-2">
            {([1, 2, 3, 4, 5] as const).map((n) => (
              <label
                key={n}
                className={`inline-flex size-11 cursor-pointer items-center justify-center rounded-xl border text-[15px] font-medium has-[:focus-visible]:outline-2 ${
                  rating === n ? "border-foreground bg-foreground text-background" : "border-border-strong"
                }`}
              >
                <input type="radio" name="fb-rating" value={n} checked={rating === n} onChange={() => setRating(n)} className="sr-only" />
                <span aria-hidden="true">{n}</span>
                <span className="sr-only">{n} out of 5</span>
              </label>
            ))}
          </div>
        </fieldset>
        <div>
          <label htmlFor="fb-note" className="text-sm font-medium">
            Note <span className="font-normal text-secondary">(optional)</span>
          </label>
          <textarea
            id="fb-note"
            rows={3}
            maxLength={500}
            value={note}
            onChange={(e) => setNote(e.target.value)}
            aria-describedby="fb-note-hint"
            className="mt-1 w-full rounded-xl border border-border-strong bg-background px-3 py-2 text-[15px] focus:border-foreground"
          />
          <p id="fb-note-hint" className="mt-1 text-sm text-secondary">
            Don&apos;t include student names or pickup codes.
          </p>
        </div>
        {error ? (
          <p role="alert" className="text-[15px] text-error">
            {error}
          </p>
        ) : null}
        <p role="status" aria-live="polite" className="flex items-center gap-2 text-[15px] text-success empty:hidden">
          {sent ? (
            <>
              <CheckCircle2 aria-hidden="true" className="size-4" />
              {sent}
            </>
          ) : null}
        </p>
        <button type="submit" disabled={busy} className={buttonClass.primary}>
          {busy ? "Sending…" : "Send feedback"}
        </button>
      </form>
    </section>
  );
}

const SEVERITIES: { value: IncidentRow["severity"]; label: string }[] = [
  { value: "low", label: "Low: can wait for the next review" },
  { value: "medium", label: "Medium: affects pickups today" },
  { value: "high", label: "High: safety or pickups stopped" },
];

function EscalationForm({ adapter, hubs, onSent }: { adapter: OpsAdapter; hubs: Onboarding["hubs"]; onSent: () => void }) {
  const [hubId, setHubId] = useState(hubs[0]?.id ?? "");
  const [severity, setSeverity] = useState<IncidentRow["severity"]>("medium");
  const [summary, setSummary] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const guard = useRef(false);
  const { idFor, done } = useRequestIds();

  function validate() {
    if (summary.trim().length < 10) {
      setError("Describe the issue in at least 10 characters.");
      return false;
    }
    setError(null);
    return true;
  }

  async function send() {
    if (guard.current) return;
    guard.current = true;
    setBusy(true);
    setSent(null);
    const key = `esc:${hubId}:${severity}:${summary}`;
    try {
      const result = await adapter.ambassador.escalate({ hubId, severity, summary: summary.trim(), requestId: idFor(key) });
      done(key);
      setConfirming(false);
      setSummary("");
      setSent(`Escalation sent. Reference ${result.id}. A campus admin will follow up.`);
      onSent();
    } catch (e) {
      setConfirming(false);
      setError(mutationMessage(e));
    } finally {
      guard.current = false;
      setBusy(false);
    }
  }

  return (
    <section aria-labelledby="amb-escalate" className="rounded-2xl border border-border p-4 sm:p-6">
      <h2 id="amb-escalate" className="text-xl font-semibold tracking-tight">
        Escalate an issue
      </h2>
      <p className="mt-1 text-[15px] text-secondary">For problems at a hub that need a campus admin. For emergencies, call campus security first.</p>
      <form
        className="mt-3 space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          if (!validate()) return;
          if (severity === "high") setConfirming(true);
          else void send();
        }}
      >
        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label htmlFor="esc-hub" className="text-sm font-medium">
              Hub
            </label>
            <select id="esc-hub" value={hubId} onChange={(e) => setHubId(e.target.value)} className={`${fieldClass} mt-1`}>
              {hubs.map((h) => (
                <option key={h.id} value={h.id}>
                  {h.name}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="esc-severity" className="text-sm font-medium">
              Urgency
            </label>
            <select
              id="esc-severity"
              value={severity}
              onChange={(e) => setSeverity(e.target.value as IncidentRow["severity"])}
              className={`${fieldClass} mt-1`}
            >
              {SEVERITIES.map((s) => (
                <option key={s.value} value={s.value}>
                  {s.label}
                </option>
              ))}
            </select>
          </div>
        </div>
        <div>
          <label htmlFor="esc-summary" className="text-sm font-medium">
            What&apos;s happening
          </label>
          <textarea
            id="esc-summary"
            rows={3}
            maxLength={500}
            value={summary}
            onChange={(e) => setSummary(e.target.value)}
            aria-invalid={error ? true : undefined}
            className="mt-1 w-full rounded-xl border border-border-strong bg-background px-3 py-2 text-[15px] focus:border-foreground"
          />
        </div>
        {error ? (
          <p role="alert" className="text-[15px] text-error">
            {error}
          </p>
        ) : null}
        <p role="status" aria-live="polite" className="flex items-center gap-2 text-[15px] text-success empty:hidden">
          {sent ? (
            <>
              <CheckCircle2 aria-hidden="true" className="size-4" />
              {sent}
            </>
          ) : null}
        </p>
        <button type="submit" disabled={busy} className={buttonClass.primary}>
          {busy ? "Sending…" : "Send escalation"}
        </button>
      </form>
      <ConfirmDialog
        open={confirming}
        title="Send a high-urgency escalation?"
        description="Campus admins are alerted straight away. Use this for safety issues or when pickups have stopped."
        confirmLabel="Send now"
        tone="danger"
        busy={busy}
        onCancel={() => setConfirming(false)}
        onConfirm={() => void send()}
      />
    </section>
  );
}

function Metrics({ adapter, sourceKey, token }: { adapter: OpsAdapter; sourceKey: string; token: number }) {
  const { load, reload } = useLoad(`metrics:${sourceKey}`, () => adapter.ambassador.metrics(), token);
  return (
    <section aria-labelledby="amb-metrics">
      <h2 id="amb-metrics" className="text-xl font-semibold tracking-tight">
        Campus at a glance
      </h2>
      {load.status === "loading" ? (
        <div aria-busy="true" aria-label="Loading metrics" className="mt-3 h-28 rounded-2xl bg-surface motion-safe:animate-pulse" />
      ) : load.status === "error" ? (
        <div className="mt-3">
          <LoadFailure error={load.error} path={PATH} onRetry={reload} what="metrics" />
        </div>
      ) : (
        <>
          <ul className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
            {load.data.metrics.map((m) => (
              <li key={m.key} className="rounded-2xl border border-border p-4">
                <p className="text-sm text-secondary">{m.label}</p>
                <p className="mt-1 text-2xl font-semibold tabular-nums">{m.value === null ? "—" : m.value}</p>
                {m.value === null ? <p className="text-xs text-secondary">Fewer than {load.data.suppressedBelow}, hidden for privacy.</p> : null}
              </li>
            ))}
          </ul>
          <p className="mt-2 text-xs text-secondary">Aggregates for {load.data.campusName}. No individual students are shown.</p>
        </>
      )}
    </section>
  );
}
