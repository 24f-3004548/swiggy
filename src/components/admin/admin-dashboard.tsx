"use client";

import { useCallback, useEffect, useState } from "react";
import { Info } from "lucide-react";
import { useSession } from "@/components/session/session-provider";
import { StatePanel } from "@/components/ui/state-panel";
import { ApiError, api } from "@/lib/client/api";
import type {
  AnalyticsDataset,
  AnalyticsRange,
  AnalyticsResponse,
  Metric,
  MetricKey,
} from "@/lib/client/guide-types";
import { formatRupees } from "@/lib/demo/format";
import { AdminOpsLinks } from "./ops-nav";

type Load =
  | { status: "loading" }
  | { status: "denied"; code: 401 | 403 | 503; message: string }
  | { status: "error"; message: string }
  | { status: "ready"; data: AnalyticsResponse };

const RANGES: { id: AnalyticsRange; label: string }[] = [
  { id: "7d", label: "7 days" },
  { id: "30d", label: "30 days" },
  { id: "all", label: "All time" },
];

const GROUPS: { title: string; keys: { key: MetricKey; label: string }[] }[] = [
  {
    title: "Pooling",
    keys: [
      { key: "completedPooledOrders", label: "Completed pooled orders" },
      { key: "consolidatedDeliveries", label: "Consolidated deliveries" },
      { key: "averagePoolSize", label: "Average pool size" },
      { key: "poolCompletionRate", label: "Pool completion rate" },
      { key: "averageFillSeconds", label: "Average fill time" },
    ],
  },
  {
    title: "Students and savings",
    keys: [
      { key: "participatingStudents", label: "Participating students" },
      { key: "estimatedSavingsPaise", label: "Estimated delivery-fee savings" },
    ],
  },
  {
    title: "Food Guide",
    keys: [
      { key: "foodGuideSearches", label: "Food Guide searches" },
      { key: "recommendationActions", label: "Actions on results" },
      { key: "foodGuideActionRate", label: "Result-to-action rate" },
    ],
  },
  {
    title: "Checkout",
    keys: [
      { key: "checkoutCompletionRate", label: "Checkout completion rate" },
      { key: "cancellationRate", label: "Cancellation rate" },
      { key: "checkoutFailures", label: "Checkout failures" },
    ],
  },
  {
    title: "Zero-Wait and routines",
    keys: [
      { key: "scheduledWindows", label: "Scheduled windows" },
      { key: "reservationsCreated", label: "Reservations" },
      { key: "scheduledPunctualityRate", label: "Ready on time" },
      { key: "reservationCancellationRate", label: "Reservation cancellations" },
      { key: "routineParticipants", label: "Students with routines" },
    ],
  },
  {
    title: "Campus dining and safety",
    keys: [
      { key: "socialEventJoins", label: "DineTogether joins" },
      { key: "safetyReports", label: "Safety reports" },
    ],
  },
  {
    title: "Operations",
    keys: [
      { key: "operationalIssues", label: "Operational issues" },
      { key: "vendorDelayedWindows", label: "Windows delayed by restaurants" },
    ],
  },
];

// aria-labelledby takes a space-separated id list, so ids can't contain spaces.
const groupId = (title: string) => `group-${title.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`;

function formatMetric(m: Metric): string {
  if (m.value === null) return "—";
  switch (m.unit) {
    case "percent":
      // Percent values arrive as 0–100 with one decimal.
      return `${m.value.toFixed(1).replace(/\.0$/, "")}%`;
    case "paise":
      return formatRupees(Math.round(m.value));
    case "seconds": {
      const minutes = Math.floor(m.value / 60);
      const seconds = Math.round(m.value % 60);
      return minutes > 0 ? `${minutes}m ${seconds}s` : `${seconds}s`;
    }
    case "participants":
      return m.value.toFixed(1).replace(/\.0$/, "");
    default:
      return new Intl.NumberFormat("en-IN").format(m.value);
  }
}

export function AdminDashboard() {
  const { state: session } = useSession();
  const role = session.status === "ready" ? (session.session.role ?? null) : null;
  const [dataset, setDataset] = useState<AnalyticsDataset | null>(null);
  const [range, setRange] = useState<AnalyticsRange>("30d");
  const [load, setLoad] = useState<Load>({ status: "loading" });
  const [attempt, setAttempt] = useState(0);

  // Admins start on observed data; everyone else on the labelled competition demo.
  const effective: AnalyticsDataset = dataset ?? (role === "admin" ? "observed" : "synthetic");

  const fetchData = useCallback(async (ds: AnalyticsDataset, r: AnalyticsRange) => {
    try {
      return { status: "ready", data: await api.getAnalytics(r, ds) } as const;
    } catch (error) {
      if (error instanceof ApiError && (error.status === 401 || error.status === 403 || error.status === 503)) {
        return { status: "denied", code: error.status, message: error.message } as const;
      }
      return { status: "error", message: error instanceof ApiError ? error.message : "Couldn't load analytics." } as const;
    }
  }, []);

  useEffect(() => {
    if (session.status === "loading") return;
    let cancelled = false;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- show loading while the new view fetches
    setLoad({ status: "loading" });
    void fetchData(effective, range).then((next) => !cancelled && setLoad(next));
    return () => {
      cancelled = true;
    };
  }, [effective, range, attempt, fetchData, session.status]);

  return (
    <div>
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-3xl font-semibold tracking-tight sm:text-4xl">Campus dashboard</h1>
          <p className="mt-1.5 max-w-2xl text-[15px] text-secondary">
            Aggregate pooling, Food Guide and checkout activity. No student names, carts, searches or pickup codes.
          </p>
        </div>
      </header>

      <AdminOpsLinks />

      <div className="mt-6 flex flex-wrap items-center justify-between gap-3">
        <div role="tablist" aria-label="Dataset" className="inline-flex rounded-xl bg-surface p-1">
          {(
            [
              ["observed", "Observed"],
              ["synthetic", "Competition demo"],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              role="tab"
              type="button"
              aria-selected={effective === id}
              onClick={() => setDataset(id)}
              className={`h-10 rounded-lg px-4 text-[15px] font-medium transition-colors ${
                effective === id ? "bg-background text-foreground shadow-sm" : "text-secondary hover:text-foreground"
              }`}
            >
              {label}
            </button>
          ))}
        </div>
        <div role="group" aria-label="Time range" className="flex gap-2">
          {RANGES.map((r) => (
            <button
              key={r.id}
              type="button"
              aria-pressed={range === r.id}
              onClick={() => setRange(r.id)}
              className={`h-10 rounded-full border px-4 text-[15px] transition-colors ${
                range === r.id ? "border-foreground bg-foreground text-background" : "border-border hover:border-foreground"
              }`}
            >
              {r.label}
            </button>
          ))}
        </div>
      </div>

      <div role="tabpanel" aria-label={effective === "observed" ? "Observed" : "Competition demo"} className="mt-6">
        {effective === "synthetic" ? (
          <p className="mb-6 rounded-xl border border-foreground bg-elevated px-4 py-3 text-[15px]">
            <span className="font-semibold">Synthetic competition data.</span> A labelled example dataset for the demo. It is
            not real usage, traction or business impact.
          </p>
        ) : null}
        {load.status === "loading" ? (
          <DashboardSkeleton />
        ) : load.status === "denied" ? (
          <Denied code={load.code} onDemo={() => setDataset("synthetic")} />
        ) : load.status === "error" ? (
          <StatePanel tone="error" title="Couldn't load analytics" body={load.message} action={{ label: "Try again", onClick: () => setAttempt((n) => n + 1) }} />
        ) : (
          <Dashboard data={load.data} />
        )}
      </div>
    </div>
  );
}

function Denied({ code, onDemo }: { code: 401 | 403 | 503; onDemo: () => void }) {
  if (code === 401) {
    return (
      <StatePanel
        title="Sign in as an administrator"
        body="Observed campus data is only for administrators. The competition demo uses synthetic data and is open to everyone."
        action={{ label: "Sign in", href: "/login?next=/admin" }}
        secondary={{ label: "View competition demo", onClick: onDemo }}
      />
    );
  }
  if (code === 403) {
    return (
      <StatePanel
        title="Administrators only"
        body="Your account can't see observed campus data. The competition demo uses synthetic data and is open to everyone."
        action={{ label: "View competition demo", onClick: onDemo }}
      />
    );
  }
  return (
    <StatePanel
      title="Observed data needs accounts"
      body="This server runs without accounts, so there is no observed activity to show."
      action={{ label: "View competition demo", onClick: onDemo }}
    />
  );
}

function DashboardSkeleton() {
  return (
    <div aria-busy="true" aria-label="Loading analytics" className="motion-safe:animate-pulse">
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {Array.from({ length: 8 }, (_, i) => (
          <div key={i} className="h-28 rounded-2xl bg-surface" />
        ))}
      </div>
      <div className="mt-6 h-64 rounded-2xl bg-surface" />
    </div>
  );
}

function Dashboard({ data }: { data: AnalyticsResponse }) {
  const empty = data.series.every((d) => d.completedOrders === 0 && d.guideSearches === 0 && d.pools === 0);
  const updated = new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" }).format(
    new Date(data.generatedAt),
  );
  return (
    <div className="space-y-10">
      <p className="text-sm text-secondary">
        Updated {updated}.{" "}
        {data.dataset === "synthetic" ? (
          <>Every value here is synthetic. Estimates are also calculated from the illustrative fee schedule.</>
        ) : (
          <>
            <span className="font-medium text-foreground">Observed</span> values are counted from activity;{" "}
            <span className="font-medium text-foreground">Estimate</span> values are calculated from the illustrative fee
            schedule.
          </>
        )}
      </p>

      {GROUPS.map((group) => (
        <section key={group.title} aria-labelledby={groupId(group.title)}>
          <h2 id={groupId(group.title)} className="text-lg font-semibold tracking-tight">
            {group.title}
          </h2>
          <ul className="mt-3 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            {group.keys.filter(({ key }) => data.metrics[key]).map(({ key, label }) => (
              <li key={key}>
                <MetricCard label={label} metric={data.metrics[key]} synthetic={data.dataset === "synthetic"} />
              </li>
            ))}
          </ul>
        </section>
      ))}

      {empty ? (
        <StatePanel title="No activity in this period yet" body="Completed pools and Food Guide searches will appear here." />
      ) : (
        <TrendChart series={data.series} />
      )}

      <div className="grid gap-6 lg:grid-cols-2">
        <RankTable
          title="Popular restaurants"
          rows={data.restaurants.map((r) => ({ id: r.restaurantId, name: r.name, orders: r.orders }))}
          suppressedBelow={data.suppressedBelow}
        />
        <RankTable
          title="Popular pickup hubs"
          rows={data.hubs.map((h) => ({ id: h.hubId, name: h.name, orders: h.orders }))}
          suppressedBelow={data.suppressedBelow}
        />
      </div>
    </div>
  );
}

function MetricCard({ label, metric, synthetic }: { label: string; metric: Metric | undefined; synthetic: boolean }) {
  if (!metric) return null;
  // Synthetic values are never "observed", even when the metric itself is a count.
  const badge = synthetic
    ? metric.kind === "estimate"
      ? "Synthetic estimate"
      : "Synthetic"
    : metric.kind === "estimate"
      ? "Estimate"
      : "Observed";
  return (
    <div className="h-full rounded-2xl border border-border p-4">
      <div className="flex items-start justify-between gap-2">
        <p className="text-sm text-secondary">{label}</p>
        <span
          className={`shrink-0 rounded-md px-1.5 py-0.5 text-xs font-medium ${
            metric.kind === "estimate" ? "border border-dashed border-border-strong text-secondary" : "bg-surface"
          }`}
        >
          {badge}
        </span>
      </div>
      <p className="mt-2 text-3xl font-semibold tracking-tight tabular-nums">{formatMetric(metric)}</p>
      {metric.value === null ? <p className="text-xs text-secondary">Not enough data, or hidden for privacy.</p> : null}
      <details className="mt-2 text-sm">
        <summary className="inline-flex h-8 cursor-pointer list-none items-center gap-1 text-secondary hover:text-foreground">
          <Info aria-hidden="true" className="size-3.5" />
          How it&apos;s measured
        </summary>
        <p className="mt-1 text-secondary">{metric.definition}</p>
      </details>
    </div>
  );
}

type SeriesKey = "completedOrders" | "guideSearches" | "pools";
const SERIES: { key: SeriesKey; label: string }[] = [
  { key: "completedOrders", label: "Completed orders" },
  { key: "pools", label: "Pools" },
  { key: "guideSearches", label: "Food Guide searches" },
];

function TrendChart({ series }: { series: AnalyticsResponse["series"] }) {
  const [key, setKey] = useState<SeriesKey>("completedOrders");
  const max = Math.max(1, ...series.map((d) => d[key]));
  const label = SERIES.find((s) => s.key === key)!.label;
  const day = (iso: string) => new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "short" }).format(new Date(iso));
  return (
    <section aria-labelledby="trend-title" className="rounded-2xl border border-border p-4 sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 id="trend-title" className="text-lg font-semibold tracking-tight">
          {label} per day
        </h2>
        <div role="group" aria-label="Chart series" className="flex flex-wrap gap-2">
          {SERIES.map((s) => (
            <button
              key={s.key}
              type="button"
              aria-pressed={key === s.key}
              onClick={() => setKey(s.key)}
              className={`h-9 rounded-full border px-3 text-sm ${
                key === s.key ? "border-foreground bg-foreground text-background" : "border-border hover:border-foreground"
              }`}
            >
              {s.label}
            </button>
          ))}
        </div>
      </div>
      {/* Bars are decorative; the table below carries the same numbers for assistive tech. */}
      <div aria-hidden="true" className="mt-6 flex h-48 items-end gap-[2px] border-b border-border">
        {series.map((d) => (
          <div key={d.date} className="group relative flex h-full flex-1 items-end">
            <div
              className="w-full rounded-t-[3px] bg-foreground/80 transition-[height] duration-300 group-hover:bg-brand"
              style={{ height: `${(d[key] / max) * 100}%`, minHeight: d[key] > 0 ? 2 : 0 }}
            />
          </div>
        ))}
      </div>
      <div aria-hidden="true" className="mt-1.5 flex justify-between text-xs text-secondary">
        <span>{series[0] ? day(series[0].date) : ""}</span>
        <span>{series.at(-1) ? day(series.at(-1)!.date) : ""}</span>
      </div>
      <details className="mt-4">
        <summary className="inline-flex h-9 cursor-pointer items-center text-sm font-medium underline underline-offset-4">
          View as table
        </summary>
        <div className="mt-2 max-h-72 overflow-auto">
          <table className="w-full text-left text-sm tabular-nums">
            <caption className="sr-only">{label} per day</caption>
            <thead className="sticky top-0 bg-background text-secondary">
              <tr>
                <th scope="col" className="py-1.5 font-medium">Date</th>
                {SERIES.map((s) => (
                  <th key={s.key} scope="col" className="py-1.5 text-right font-medium">{s.label}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {series.map((d) => (
                <tr key={d.date} className="border-t border-border">
                  <th scope="row" className="py-1.5 font-normal">{day(d.date)}</th>
                  {SERIES.map((s) => (
                    <td key={s.key} className="py-1.5 text-right">{d[s.key]}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </section>
  );
}

function RankTable({
  title,
  rows,
  suppressedBelow,
}: {
  title: string;
  rows: { id: string; name: string; orders: number }[];
  suppressedBelow: number;
}) {
  const max = Math.max(1, ...rows.map((r) => r.orders));
  const id = `rank-${title.replace(/\s+/g, "-").toLowerCase()}`;
  return (
    <section aria-labelledby={id} className="rounded-2xl border border-border p-4 sm:p-6">
      <h2 id={id} className="text-lg font-semibold tracking-tight">
        {title}
      </h2>
      {rows.length === 0 ? (
        <p className="mt-3 text-[15px] text-secondary">Nothing to rank yet.</p>
      ) : (
        <table className="mt-3 w-full text-left text-[15px] tabular-nums">
          <caption className="sr-only">{title} by completed orders</caption>
          <thead className="text-sm text-secondary">
            <tr>
              <th scope="col" className="py-1.5 font-medium">Name</th>
              <th scope="col" className="w-2/5 py-1.5 font-medium">
                <span className="sr-only">Share</span>
              </th>
              <th scope="col" className="py-1.5 text-right font-medium">Orders</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id} className="border-t border-border">
                <th scope="row" className="py-2 pr-3 font-normal">{r.name}</th>
                <td className="py-2 pr-3" aria-hidden="true">
                  <div className="h-2 rounded-full bg-surface">
                    <div className="h-2 rounded-full bg-foreground/80" style={{ width: `${(r.orders / max) * 100}%` }} />
                  </div>
                </td>
                <td className="py-2 text-right">{r.orders}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <p className="mt-3 text-xs text-secondary">Groups with fewer than {suppressedBelow} orders are left out for privacy.</p>
    </section>
  );
}
