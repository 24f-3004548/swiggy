"use client";

import Link from "next/link";
import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { ChevronLeft, ChevronRight, Lock } from "lucide-react";
import { DemoBadge } from "@/components/demo-badge";
import { StatePanel } from "@/components/ui/state-panel";
import { ApiError } from "@/lib/client/api";
import { MODERATION_PAGE_SIZE, newRequestId, type ReportQuery } from "@/lib/client/social-api";
import {
  REPORT_CATEGORY_LABEL,
  REPORT_STATUS_LABEL,
  REPORT_TARGET_LABEL,
  type ModerationAction,
  type ModerationReport,
  type ReportStatus,
} from "@/lib/client/social-types";
import { ConfirmDialog, DESTRUCTIVE_BUTTON, PRIMARY_BUTTON } from "./confirm-dialog";
import { formatDateTime } from "./format";
import { errorText, SocialProvider, useSocial } from "./social-provider";
import { useSocialResource, type Resource } from "./use-social-resource";

function TableSkeleton() {
  return (
    <div aria-busy="true" aria-label="Loading reports" className="space-y-2 motion-safe:animate-pulse">
      {Array.from({ length: 5 }, (_, i) => (
        <div key={i} className="h-12 rounded-xl bg-surface" />
      ))}
    </div>
  );
}

function Forbidden({ headingLevel = 1 }: { headingLevel?: 1 | 2 }) {
  return (
    <StatePanel
      headingLevel={headingLevel}
      title="Moderator access only"
      body={
        <span className="inline-flex items-start gap-2">
          <Lock aria-hidden="true" className="mt-1 size-4 shrink-0" />
          Reports are confidential. Only campus moderators and admins can review them.
        </span>
      }
      action={{ label: "Back to home", href: "/" }}
    />
  );
}

/** Role gate. The server enforces it too; a 403 from the API shows the same panel. */
function ModeratorGate({ skeleton, children }: { skeleton: ReactNode; children: ReactNode }) {
  const { mode, canModerate } = useSocial();
  if (mode === "loading") return skeleton;
  if (mode === "error") {
    return <StatePanel headingLevel={1} tone="error" title="Couldn't load your session" action={{ label: "Back to home", href: "/" }} />;
  }
  if (mode === "signed-out") {
    return <StatePanel headingLevel={1} title="Sign in to review reports" action={{ label: "Sign in", href: "/login?next=/moderation" }} />;
  }
  if (!canModerate) return <Forbidden />;
  return children;
}

function deniedPanel<T>(state: Resource<T>, retry: () => void, what: string) {
  if (state.status !== "error") return null;
  if (state.code === 403) return <Forbidden headingLevel={2} />;
  if (state.code === 401) return <StatePanel title="Your session ended" action={{ label: "Sign in", href: "/login" }} />;
  if (state.code === 404) return <StatePanel title={`This ${what} doesn't exist`} action={{ label: "All reports", href: "/moderation" }} />;
  return <StatePanel tone="error" title={`Couldn't load ${what}`} body={state.message} action={{ label: "Try again", onClick: retry }} />;
}

const STATUS_FILTERS: { id: ReportQuery["status"]; label: string }[] = [
  { id: "open", label: "Open" },
  { id: "reviewing", label: "Reviewing" },
  { id: "resolved", label: "Resolved" },
  { id: "all", label: "All" },
];

function StatusText({ status }: { status: ReportStatus }) {
  const dot = status === "open" ? "bg-warning" : status === "reviewing" ? "bg-brand" : "bg-success";
  return (
    <span className="inline-flex items-center gap-1.5">
      <span aria-hidden="true" className={`size-2 rounded-full ${dot}`} />
      {REPORT_STATUS_LABEL[status]}
    </span>
  );
}

function ModerationHeader({ title, back }: { title: string; back?: ReactNode }) {
  const { simulated } = useSocial();
  return (
    <header>
      {back}
      <h1 className="flex flex-wrap items-center gap-3 text-3xl font-semibold tracking-tight sm:text-4xl">
        {title}
        {simulated ? <DemoBadge label="Simulated" /> : null}
      </h1>
      <p className="mt-1.5 max-w-2xl text-[15px] text-secondary">
        Confidential. Reporter identities and report details are visible only to moderators. Every change is audited.
      </p>
    </header>
  );
}

export function ModerationListView() {
  return (
    <SocialProvider loadSettings={false}>
      <div className="space-y-6 pb-10">
        <ModeratorGate skeleton={<TableSkeleton />}>
          <ModerationHeader title="Safety reports" />
          <ReportsTable />
        </ModeratorGate>
      </div>
    </SocialProvider>
  );
}

function ReportsTable() {
  const { adapter, scope } = useSocial();
  const [query, setQuery] = useState<ReportQuery>({ status: "open", page: 1 });
  const key = `reports:${query.status}:${query.page}`;
  const { state, reload } = useSocialResource(adapter, scope, key, (a) => a.listReports(query));
  const filterId = useId();

  const filters = (
    <div className="flex flex-wrap items-center gap-3">
      <label htmlFor={filterId} className="text-[15px] font-medium">
        Status
      </label>
      <select
        id={filterId}
        value={query.status}
        onChange={(event) => setQuery({ status: event.target.value as ReportQuery["status"], page: 1 })}
        className="h-11 rounded-xl border border-border-strong bg-background px-3 text-[15px]"
      >
        {STATUS_FILTERS.map((f) => (
          <option key={f.id} value={f.id}>
            {f.label}
          </option>
        ))}
      </select>
    </div>
  );

  if (state.status === "loading") {
    return (
      <>
        {filters}
        <TableSkeleton />
      </>
    );
  }
  if (state.status === "error") {
    return (
      <>
        {filters}
        {deniedPanel(state, reload, "reports")}
      </>
    );
  }

  const { reports, page, pageSize, total } = state.data;
  const pages = Math.max(1, Math.ceil(total / (pageSize || MODERATION_PAGE_SIZE)));
  const from = total === 0 ? 0 : (page - 1) * pageSize + 1;
  const to = Math.min(total, page * pageSize);

  return (
    <>
      {filters}
      {state.stale ? (
        <p role="status" className="text-sm text-warning">
          Showing the last reports we loaded.{" "}
          <button type="button" onClick={reload} className="font-medium underline underline-offset-4">
            Refresh
          </button>
        </p>
      ) : null}
      {reports.length === 0 ? (
        <StatePanel title="No reports here" body="Nothing matches this status filter." />
      ) : (
        <div role="region" aria-label="Reports table" tabIndex={0} className="relative overflow-x-auto rounded-2xl border border-border">
          <table className="w-full min-w-[40rem] text-left text-[15px]">
            <caption className="sr-only">
              Safety reports, {REPORT_STATUS_LABEL[query.status as ReportStatus] ?? "all statuses"}, page {page} of {pages}
            </caption>
            <thead className="bg-elevated text-sm text-secondary">
              <tr>
                <th scope="col" className="px-4 py-3 font-medium">Received</th>
                <th scope="col" className="px-4 py-3 font-medium">Category</th>
                <th scope="col" className="px-4 py-3 font-medium">Reported</th>
                <th scope="col" className="px-4 py-3 font-medium">Status</th>
                <th scope="col" className="px-4 py-3 font-medium">
                  <span className="sr-only">Actions</span>
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {reports.map((r) => (
                <tr key={r.id}>
                  <td className="px-4 py-3 whitespace-nowrap tabular-nums">{formatDateTime(r.createdAt)}</td>
                  <td className="px-4 py-3">{REPORT_CATEGORY_LABEL[r.category].label}</td>
                  <td className="px-4 py-3">
                    <span className="text-secondary">{REPORT_TARGET_LABEL[r.targetType]} · </span>
                    {r.targetLabel}
                  </td>
                  <td className="px-4 py-3 whitespace-nowrap">
                    <StatusText status={r.status} />
                  </td>
                  <td className="px-4 py-2 text-right">
                    <Link
                      href={`/moderation/${encodeURIComponent(r.id)}`}
                      aria-label={`Review ${REPORT_CATEGORY_LABEL[r.category].label} report about ${r.targetLabel}`}
                      className="inline-flex h-11 items-center gap-1 rounded-xl px-3 font-medium underline underline-offset-4 hover:bg-elevated"
                    >
                      Review
                    </Link>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <nav aria-label="Pagination" className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-secondary tabular-nums">
          {total === 0 ? "0 reports" : `${from}–${to} of ${total}`}
        </p>
        <div className="flex items-center gap-2">
          <button
            type="button"
            disabled={page <= 1}
            onClick={() => setQuery((q) => ({ ...q, page: q.page - 1 }))}
            className="inline-flex h-11 items-center gap-1 rounded-xl border border-border-strong px-3 text-[15px] font-medium hover:bg-elevated disabled:cursor-not-allowed disabled:opacity-50"
          >
            <ChevronLeft aria-hidden="true" className="size-4" />
            Previous
          </button>
          <span className="text-sm tabular-nums" aria-current="page">
            Page {page} of {pages}
          </span>
          <button
            type="button"
            disabled={page >= pages}
            onClick={() => setQuery((q) => ({ ...q, page: q.page + 1 }))}
            className="inline-flex h-11 items-center gap-1 rounded-xl border border-border-strong px-3 text-[15px] font-medium hover:bg-elevated disabled:cursor-not-allowed disabled:opacity-50"
          >
            Next
            <ChevronRight aria-hidden="true" className="size-4" />
          </button>
        </div>
      </nav>
    </>
  );
}

/* ------------------------------- Detail ------------------------------- */

const backToReports = (
  <Link href="/moderation" className="mb-3 inline-flex h-11 items-center gap-1 text-[15px] font-medium text-secondary hover:text-foreground">
    <ChevronLeft aria-hidden="true" className="size-4" />
    All reports
  </Link>
);

export function ModerationReportView({ id }: { id: string }) {
  return (
    <SocialProvider loadSettings={false}>
      <div className="space-y-6 pb-10">
        <ModeratorGate skeleton={<TableSkeleton />}>
          <ModerationHeader title="Review report" back={backToReports} />
          <ReportDetail id={id} />
        </ModeratorGate>
      </div>
    </SocialProvider>
  );
}

function ReportDetail({ id }: { id: string }) {
  const { adapter, scope } = useSocial();
  const { state, reload, set } = useSocialResource(adapter, scope, `report:${id}`, (a) => a.getReport(id));
  if (state.status === "loading") return <TableSkeleton />;
  if (state.status === "error") return deniedPanel(state, reload, "report");
  return (
    <>
      <ReportBody report={state.data} onSaved={set} onReload={reload} />
      <ModeratorActions report={state.data} onDone={reload} />
    </>
  );
}

const ACTIONS: Record<ModerationReport["targetType"], { action: ModerationAction["action"]; label: string; effect: string }> = {
  event: {
    action: "hide_event",
    label: "Hide this meal",
    effect: "The meal disappears from DineTogether for everyone. Students who joined aren't told who reported it.",
  },
  circle: {
    action: "hide_circle",
    label: "Hide this circle",
    effect: "The circle disappears from discovery for everyone. Members aren't told who reported it.",
  },
  user: {
    action: "restrict_person",
    label: "Restrict from discovery",
    effect: "This person stops appearing on Open Seat and in circle counts, and can't join meals. They can still order food.",
  },
};

/** Hide an event or circle, or restrict a person. Confirmed, noted and audited. */
function ModeratorActions({ report, onDone }: { report: ModerationReport; onDone: () => void }) {
  const { adapter } = useSocial();
  const meta = ACTIONS[report.targetType];
  const [note, setNote] = useState("");
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const busyRef = useRef(false);
  const requestRef = useRef<{ key: string; id: string } | null>(null);
  const id = useId();

  const open = () => {
    setDone(null);
    if (note.trim().length === 0) {
      setError("Add a reason. It's recorded in the audit history.");
      return;
    }
    setError(null);
    setConfirming(true);
  };

  const run = async () => {
    if (!adapter || busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    setError(null);
    const key = `${report.id}:${meta.action}:${note.trim()}`;
    if (requestRef.current?.key !== key) requestRef.current = { key, id: newRequestId() };
    try {
      await adapter.takeAction({ reportId: report.id, action: meta.action, note: note.trim(), requestId: requestRef.current.id });
      requestRef.current = null;
      setConfirming(false);
      setNote("");
      setDone(`${meta.label} done. Added to the audit history.`);
      onDone();
    } catch (err) {
      setError(errorText(err, "Couldn't apply the action. Try again."));
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  };

  return (
    <section aria-labelledby={`${id}-title`} className="mt-8 max-w-2xl rounded-2xl border border-border p-5">
      <h2 id={`${id}-title`} className="text-lg font-semibold">
        Moderator action
      </h2>
      <p className="mt-1 text-[15px] text-secondary">{meta.effect}</p>
      <label htmlFor={`${id}-note`} className="mt-4 block text-[15px] font-medium">
        Reason for action
      </label>
      <textarea
        id={`${id}-note`}
        value={note}
        onChange={(event) => setNote(event.target.value.slice(0, 1000))}
        rows={3}
        disabled={busy}
        className="mt-2 block w-full rounded-xl border border-border-strong bg-background px-3 py-2 text-[15px] focus:border-foreground focus:outline-none"
      />
      <p aria-live="polite" className={`mt-2 min-h-5 text-sm font-medium ${error && !confirming ? "text-error" : "text-success"}`}>
        {error && !confirming ? error : done}
      </p>
      <button type="button" onClick={open} disabled={busy} className={`${DESTRUCTIVE_BUTTON} mt-2`}>
        {meta.label}
      </button>
      <ConfirmDialog
        open={confirming}
        title={`${meta.label}?`}
        body={
          <>
            {meta.effect} Target: <strong className="font-semibold text-foreground">{report.targetLabel}</strong>.
          </>
        }
        confirmLabel={meta.label}
        destructive
        busy={busy}
        error={confirming ? error : null}
        onCancel={() => setConfirming(false)}
        onConfirm={() => void run()}
      />
    </section>
  );
}

function ReportBody({
  report,
  onSaved,
  onReload,
}: {
  report: ModerationReport;
  onSaved: (r: ModerationReport) => void;
  onReload: () => void;
}) {
  const { adapter } = useSocial();
  const [status, setStatus] = useState<ReportStatus>(report.status);
  const [note, setNote] = useState(report.resolutionNote ?? "");
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<{ tone: "ok" | "error"; text: string } | null>(null);
  const savingRef = useRef(false);
  const requestRef = useRef<{ key: string; id: string } | null>(null);
  const formId = useId();

  // A fresher version from the server resets the form.
  const [seenVersion, setSeenVersion] = useState(report.version);
  if (seenVersion !== report.version) {
    setSeenVersion(report.version);
    setStatus(report.status);
    setNote(report.resolutionNote ?? "");
  }

  useEffect(() => {
    if (message?.tone === "ok") {
      const t = window.setTimeout(() => setMessage(null), 4000);
      return () => window.clearTimeout(t);
    }
  }, [message]);

  const dirty = status !== report.status || note.trim() !== (report.resolutionNote ?? "");

  const submit = async () => {
    if (!adapter || savingRef.current || !dirty) return;
    if (status === "resolved" && note.trim().length === 0) {
      setMessage({ tone: "error", text: "Add a resolution note before resolving." });
      return;
    }
    savingRef.current = true;
    setSaving(true);
    setMessage(null);
    const key = `${report.version}:${status}:${note.trim()}`;
    if (requestRef.current?.key !== key) requestRef.current = { key, id: newRequestId() };
    try {
      const saved = await adapter.updateReport(report.id, {
        status,
        resolutionNote: note.trim() || null,
        version: report.version,
        requestId: requestRef.current.id,
      });
      requestRef.current = null;
      onSaved(saved);
      setMessage({ tone: "ok", text: "Saved and added to the audit history." });
    } catch (error) {
      if (error instanceof ApiError && error.status === 409) {
        requestRef.current = null;
        setMessage({ tone: "error", text: error.message });
        onReload();
      } else {
        setMessage({ tone: "error", text: errorText(error, "Couldn't save. Try again.") });
      }
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  };

  return (
    <div className="grid gap-8 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
      <div className="min-w-0 space-y-8">
        <section aria-labelledby="report-summary">
          <h2 id="report-summary" className="text-2xl font-semibold tracking-tight">
            {REPORT_CATEGORY_LABEL[report.category].label}
          </h2>
          <dl className="mt-4 grid gap-x-6 gap-y-3 text-[15px] sm:grid-cols-2">
            <div>
              <dt className="text-sm text-secondary">Reported {REPORT_TARGET_LABEL[report.targetType].toLowerCase()}</dt>
              <dd className="font-medium">{report.targetLabel}</dd>
            </div>
            <div>
              <dt className="text-sm text-secondary">Status</dt>
              <dd className="font-medium">
                <StatusText status={report.status} />
              </dd>
            </div>
            <div>
              <dt className="text-sm text-secondary">Received</dt>
              <dd className="tabular-nums">{formatDateTime(report.createdAt)}</dd>
            </div>
            <div>
              <dt className="text-sm text-secondary">Reporter</dt>
              <dd>{report.reporterLabel}</dd>
            </div>
          </dl>
          <div className="mt-5 rounded-2xl bg-surface p-4">
            <p className="flex items-center gap-1.5 text-sm font-medium text-secondary">
              <Lock aria-hidden="true" className="size-3.5" />
              Confidential details
            </p>
            <p className="mt-1 text-[15px] whitespace-pre-wrap">{report.details || "No explanation given."}</p>
          </div>
        </section>

        <section aria-labelledby="audit-history">
          <h2 id="audit-history" className="text-xl font-semibold tracking-tight">
            Audit history
          </h2>
          <ol className="mt-3 space-y-3 border-l border-border pl-4">
            {[...report.audit].reverse().map((entry) => (
              <li key={entry.id} className="text-[15px]">
                <p className="font-medium">
                  {entry.action === "created"
                    ? "Report received"
                    : entry.action === "action_taken"
                      ? "Action taken"
                      : entry.action === "status_changed"
                      ? `${entry.fromStatus ? REPORT_STATUS_LABEL[entry.fromStatus] : "—"} → ${entry.toStatus ? REPORT_STATUS_LABEL[entry.toStatus] : "—"}`
                      : "Note updated"}
                </p>
                <p className="text-sm text-secondary">
                  {entry.actorLabel} · <span className="tabular-nums">{formatDateTime(entry.at)}</span>
                </p>
                {entry.note ? <p className="mt-0.5 text-sm">{entry.note}</p> : null}
              </li>
            ))}
          </ol>
        </section>
      </div>

      <section aria-labelledby={`${formId}-title`} className="h-fit rounded-2xl border border-border p-5">
        <h2 id={`${formId}-title`} className="text-lg font-semibold">
          Update status
        </h2>
        <form
          className="mt-3 space-y-4"
          onSubmit={(event) => {
            event.preventDefault();
            void submit();
          }}
        >
          <fieldset>
            <legend className="text-[15px] font-medium">Status</legend>
            <div className="mt-2 space-y-1">
              {(["open", "reviewing", "resolved"] as const).map((s) => (
                <label key={s} className="flex min-h-11 cursor-pointer items-center gap-3 rounded-xl px-2 hover:bg-elevated">
                  <input
                    type="radio"
                    name={`${formId}-status`}
                    value={s}
                    checked={status === s}
                    onChange={() => setStatus(s)}
                    disabled={saving}
                    className="size-4 accent-foreground"
                  />
                  {REPORT_STATUS_LABEL[s]}
                </label>
              ))}
            </div>
          </fieldset>
          <div>
            <label htmlFor={`${formId}-note`} className="text-[15px] font-medium">
              Resolution note {status === "resolved" ? null : <span className="font-normal text-secondary">(optional)</span>}
            </label>
            <textarea
              id={`${formId}-note`}
              value={note}
              onChange={(event) => setNote(event.target.value.slice(0, 1000))}
              rows={4}
              disabled={saving}
              className="mt-2 block w-full rounded-xl border border-border-strong bg-background px-3 py-2 text-[15px] focus:border-foreground focus:outline-none"
            />
          </div>
          <p aria-live="polite" className={`min-h-5 text-sm font-medium ${message?.tone === "error" ? "text-error" : "text-success"}`}>
            {message?.text}
          </p>
          <button type="submit" disabled={saving || !dirty} aria-busy={saving} className={`${PRIMARY_BUTTON} w-full`}>
            {saving ? "Saving…" : "Save change"}
          </button>
        </form>
      </section>
    </div>
  );
}
