"use client";

import { useState } from "react";
import { History } from "lucide-react";
import { useLoad } from "@/components/ops/use-load";
import { ApiError } from "@/lib/client/api";
import type { OpsAdapter } from "@/lib/client/ops-api";
import type { AuditRow } from "@/lib/client/ops-types";
import { formatWhen } from "./admin-resources";

export function describeValue(value: unknown): string {
  if (value === null || value === undefined) return "—";
  if (Array.isArray(value)) return value.join(" · ");
  if (typeof value === "boolean") return value ? "Yes" : "No";
  return String(value);
}

export function describeChange(row: AuditRow): string {
  if (!row.after) return row.action;
  return Object.entries(row.after)
    .filter(([key]) => key !== "id")
    .map(([key, after]) => (row.before && key in row.before ? `${key}: ${describeValue(row.before[key])} → ${describeValue(after)}` : `${key}: ${describeValue(after)}`))
    .join("; ");
}

/** Lazy change history for one record, opened from its edit dialog. */
export function ChangeHistory({ adapter, entityId, version }: { adapter: OpsAdapter; entityId: string; version: number }) {
  const [open, setOpen] = useState(false);
  return (
    <details className="mt-4 border-t border-border pt-3" onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary className="inline-flex h-11 cursor-pointer items-center gap-2 text-[15px] font-medium">
        <History aria-hidden="true" className="size-4" />
        Change history
      </summary>
      {open ? <HistoryList adapter={adapter} entityId={entityId} version={version} /> : null}
    </details>
  );
}

function HistoryList({ adapter, entityId, version }: { adapter: OpsAdapter; entityId: string; version: number }) {
  const { load, reload } = useLoad(`history:${entityId}:${version}`, () => adapter.admin.audit({ entityId, pageSize: 20 }));
  if (load.status === "loading") return <p className="py-2 text-sm text-secondary">Loading history…</p>;
  if (load.status === "error") {
    return (
      <p role="alert" className="py-2 text-sm text-error">
        {load.error instanceof ApiError && load.error.status === 403 ? "You can't view this history." : "Couldn't load history."}{" "}
        <button type="button" onClick={reload} className="h-9 underline underline-offset-4">
          Try again
        </button>
      </p>
    );
  }
  if (load.data.items.length === 0) return <p className="py-2 text-sm text-secondary">No changes recorded since setup.</p>;
  return (
    <ol className="mt-1 space-y-2 text-sm">
      {load.data.items.map((row) => (
        <li key={row.id} className="rounded-lg bg-elevated p-2">
          <p className="font-medium">
            {row.actor} · {row.action}
          </p>
          <p className="text-secondary">{describeChange(row)}</p>
          <p className="text-xs text-secondary">{formatWhen(row.at)}</p>
        </li>
      ))}
    </ol>
  );
}
