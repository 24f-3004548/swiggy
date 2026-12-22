"use client";

import { useEffect, useId, useState, type ReactNode } from "react";
import { ArrowDown, ArrowUp, ArrowUpDown, RefreshCw, Search } from "lucide-react";
import { StatePanel } from "@/components/ui/state-panel";
import type { ListQuery, Page } from "@/lib/client/ops-types";
import { buttonClass, fieldClass } from "./ops-dialog";
import { LoadFailure } from "./ops-frame";
import { useLoad } from "./use-load";

export type Column<T> = {
  key: string;
  label: string;
  sortable?: boolean;
  align?: "right";
  render?: (row: T) => ReactNode;
};

type Props<T extends { id: string }> = {
  caption: string;
  /** Data source identity; a change refetches. */
  sourceKey: string;
  fetchPage: (query: ListQuery) => Promise<Page<T>>;
  columns: Column<T>[];
  /** Row name: the row header and the accessible name for selection. */
  rowName: (row: T) => string;
  rowHeaderLabel: string;
  /** Makes the row-header column sortable by this field. */
  rowHeaderKey?: string;
  statuses?: { value: string; label: string }[];
  statusLabel?: string;
  searchLabel: string;
  emptyTitle: string;
  emptyBody?: string;
  path: string;
  what: string;
  rowActions?: (row: T) => ReactNode;
  /** Enables row selection and a bulk action bar. */
  bulk?: (selected: T[], clear: () => void) => ReactNode;
  pageSize?: number;
  /** Bump to refetch after a change. */
  revision?: number;
};

const PAGE_SIZE = 10;

/** Searchable, filterable, sortable and paginated operations table. */
export function OpsTable<T extends { id: string }>(props: Props<T>) {
  const { caption, sourceKey, fetchPage, columns, statuses, searchLabel, path, what, rowActions, bulk, revision = 0 } = props;
  const pageSize = props.pageSize ?? PAGE_SIZE;
  const id = useId();
  const [input, setInput] = useState("");
  const [q, setQ] = useState("");
  const [status, setStatus] = useState("");
  const [sort, setSort] = useState<{ key: string; dir: "asc" | "desc" } | null>(null);
  const [page, setPage] = useState(1);
  const [selected, setSelected] = useState<Set<string>>(new Set());

  // Debounce remote search.
  useEffect(() => {
    const t = window.setTimeout(() => {
      setQ(input.trim());
      setPage(1);
    }, 250);
    return () => window.clearTimeout(t);
  }, [input]);

  const query: ListQuery = { q, status, sort: sort?.key, dir: sort?.dir, page, pageSize };
  // One key per source; query changes refetch in place so the table doesn't flash.
  const { load, reload } = useLoad(sourceKey, () => fetchPage(query), `${revision}|${JSON.stringify(query)}`);

  const filtered = Boolean(q || status);
  const items = load.status === "ready" ? load.data.items : [];
  const total = load.status === "ready" ? load.data.total : 0;
  const lastPage = Math.max(1, Math.ceil(total / pageSize));
  const chosen = items.filter((r) => selected.has(r.id));
  const busy = load.status === "ready" && load.refreshing;

  function toggleSort(key: string) {
    setSort((s) => (s?.key !== key ? { key, dir: "asc" } : s.dir === "asc" ? { key, dir: "desc" } : null));
    setPage(1);
  }

  return (
    <section aria-labelledby={`${id}-caption`} className="rounded-2xl border border-border">
      <div className="flex flex-wrap items-end gap-3 border-b border-border p-3 sm:p-4">
        <div className="min-w-0 flex-1 basis-56">
          <label htmlFor={`${id}-q`} className="text-sm font-medium">
            {searchLabel}
          </label>
          <div className="relative mt-1">
            <Search aria-hidden="true" className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-secondary" />
            <input
              id={`${id}-q`}
              type="search"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              className={`${fieldClass} pl-9`}
            />
          </div>
        </div>
        {statuses ? (
          <div className="basis-40">
            <label htmlFor={`${id}-status`} className="text-sm font-medium">
              {props.statusLabel ?? "Status"}
            </label>
            <select
              id={`${id}-status`}
              value={status}
              onChange={(e) => {
                setStatus(e.target.value);
                setPage(1);
              }}
              className={`${fieldClass} mt-1`}
            >
              <option value="">All</option>
              {statuses.map((s) => (
                <option key={s.value} value={s.value}>
                  {s.label}
                </option>
              ))}
            </select>
          </div>
        ) : null}
        <button type="button" onClick={reload} className={buttonClass.secondary} aria-label={`Refresh ${what}`}>
          <RefreshCw aria-hidden="true" className={`size-4 ${load.status === "ready" && load.refreshing ? "motion-safe:animate-spin" : ""}`} />
          <span className="sr-only sm:not-sr-only">Refresh</span>
        </button>
      </div>

      {bulk && chosen.length > 0 ? (
        <div className="flex flex-wrap items-center gap-3 border-b border-border bg-elevated px-3 py-2 sm:px-4">
          <p className="text-[15px]">{chosen.length} selected</p>
          {bulk(chosen, () => setSelected(new Set()))}
        </div>
      ) : null}

      {load.status === "ready" && load.stale ? (
        <p role="status" className="flex flex-wrap items-center gap-2 border-b border-border px-4 py-2 text-sm text-warning">
          Couldn&apos;t refresh. Showing the last-known list.
          <button type="button" onClick={reload} className="h-9 underline underline-offset-4">
            Try again
          </button>
        </p>
      ) : null}

      {load.status === "loading" ? (
        <div aria-busy="true" aria-label={`Loading ${what}`} className="space-y-2 p-4 motion-safe:animate-pulse">
          {Array.from({ length: 5 }, (_, i) => (
            <div key={i} className="h-10 rounded-lg bg-surface" />
          ))}
        </div>
      ) : load.status === "error" ? (
        <div className="p-4">
          <LoadFailure error={load.error} path={path} onRetry={reload} what={what} />
        </div>
      ) : items.length === 0 ? (
        <div className="p-4">
          {filtered ? (
            <StatePanel
              title="Nothing matches these filters"
              action={{
                label: "Clear filters",
                onClick: () => {
                  setInput("");
                  setQ("");
                  setStatus("");
                  setPage(1);
                },
              }}
            />
          ) : (
            <StatePanel title={props.emptyTitle} body={props.emptyBody} />
          )}
        </div>
      ) : (
        <div role="region" aria-labelledby={`${id}-caption`} aria-busy={busy} tabIndex={0} className={`relative overflow-x-auto ${busy ? "opacity-60" : ""}`}>
          <table className="w-full min-w-[36rem] text-left text-[15px] tabular-nums">
            <caption id={`${id}-caption`} className="sr-only">
              {caption}
            </caption>
            <thead className="bg-elevated text-sm text-secondary">
              <tr>
                {bulk ? (
                  <th scope="col" className="w-12 px-3 py-2">
                    <input
                      type="checkbox"
                      aria-label="Select all on this page"
                      checked={chosen.length === items.length}
                      onChange={(e) => setSelected(e.target.checked ? new Set(items.map((r) => r.id)) : new Set())}
                      className="size-5"
                    />
                  </th>
                ) : null}
                <SortHeader label={props.rowHeaderLabel} sortKey={props.rowHeaderKey} sort={sort} onSort={toggleSort} />
                {columns.map((c) => (
                  <SortHeader key={c.key} label={c.label} sortKey={c.sortable ? c.key : undefined} sort={sort} onSort={toggleSort} align={c.align} />
                ))}
                {rowActions ? (
                  <th scope="col" className="px-3 py-2 text-right font-medium">
                    <span className="sr-only">Actions</span>
                  </th>
                ) : null}
              </tr>
            </thead>
            <tbody>
              {items.map((row) => (
                <tr key={row.id} className="border-t border-border align-middle">
                  {bulk ? (
                    <td className="px-3 py-2">
                      <input
                        type="checkbox"
                        aria-label={`Select ${props.rowName(row)}`}
                        checked={selected.has(row.id)}
                        onChange={(e) =>
                          setSelected((s) => {
                            const next = new Set(s);
                            if (e.target.checked) next.add(row.id);
                            else next.delete(row.id);
                            return next;
                          })
                        }
                        className="size-5"
                      />
                    </td>
                  ) : null}
                  <th scope="row" className="px-3 py-2 font-medium">
                    {props.rowName(row)}
                  </th>
                  {columns.map((c) => (
                    <td key={c.key} className={`px-3 py-2 ${c.align === "right" ? "text-right" : ""}`}>
                      {c.render ? c.render(row) : String((row as Record<string, unknown>)[c.key] ?? "—")}
                    </td>
                  ))}
                  {rowActions ? <td className="px-3 py-1 text-right whitespace-nowrap">{rowActions(row)}</td> : null}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border px-3 py-2 sm:px-4">
        <p role="status" aria-live="polite" className="text-sm text-secondary">
          {load.status === "ready"
            ? total === 0
              ? "No results"
              : `Showing ${(load.data.page - 1) * pageSize + 1}–${Math.min(load.data.page * pageSize, total)} of ${total}`
            : " "}
        </p>
        <nav aria-label={`${caption} pages`} className="flex items-center gap-2">
          <button
            type="button"
            disabled={page <= 1 || load.status !== "ready"}
            onClick={() => setPage((p) => Math.max(1, p - 1))}
            className={buttonClass.secondary}
          >
            Previous
          </button>
          <span className="text-sm text-secondary">
            Page {page} of {lastPage}
          </span>
          <button
            type="button"
            disabled={page >= lastPage || load.status !== "ready"}
            onClick={() => setPage((p) => p + 1)}
            className={buttonClass.secondary}
          >
            Next
          </button>
        </nav>
      </div>
    </section>
  );
}

function SortHeader({
  label,
  sortKey,
  sort,
  onSort,
  align,
}: {
  label: string;
  sortKey?: string;
  sort: { key: string; dir: "asc" | "desc" } | null;
  onSort: (key: string) => void;
  align?: "right";
}) {
  const active = sortKey && sort?.key === sortKey ? sort.dir : null;
  return (
    <th
      scope="col"
      aria-sort={active === "asc" ? "ascending" : active === "desc" ? "descending" : undefined}
      className={`px-3 py-2 font-medium ${align === "right" ? "text-right" : ""}`}
    >
      {sortKey ? (
        <button type="button" onClick={() => onSort(sortKey)} className="inline-flex h-9 items-center gap-1 hover:text-foreground">
          {label}
          {active === "asc" ? (
            <ArrowUp aria-hidden="true" className="size-3.5" />
          ) : active === "desc" ? (
            <ArrowDown aria-hidden="true" className="size-3.5" />
          ) : (
            <ArrowUpDown aria-hidden="true" className="size-3.5 opacity-50" />
          )}
        </button>
      ) : (
        label
      )}
    </th>
  );
}
