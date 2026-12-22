"use client";

import type { ReactNode } from "react";
import type { Column } from "@/components/ops/ops-table";
import type { AdminEntity } from "@/lib/client/ops-types";
import { formatRupees } from "@/lib/demo/format";

export type AnyRow = { id: string; version: number; updatedAt: string } & Record<string, unknown>;

export type FieldDef = {
  key: string;
  label: string;
  type: "text" | "number" | "select" | "checkbox" | "schedule";
  options?: { value: string; label: string }[];
  min?: number;
  max?: number;
  hint?: string;
};

export type ResourceConfig = {
  entity: AdminEntity;
  title: string;
  description: string;
  singular: string;
  searchLabel: string;
  statuses: { value: string; label: string }[];
  rowHeaderLabel: string;
  rowHeaderKey: string;
  rowName: (row: AnyRow) => string;
  columns: Column<AnyRow>[];
  fields: FieldDef[];
  /** Returns confirmation copy when a change is destructive or consequential. */
  confirm?: (row: AnyRow, changes: Record<string, unknown>) => { title: string; body: string; label: string } | null;
  bulk?: { label: string; patch: Record<string, unknown>; title: string; body: (n: number) => string };
  create?: "fee-rule" | "incident";
  /** Capacity rows offer "Report delay" (POST /api/admin/capacity/:id/delay). */
  delay?: boolean;
  emptyTitle: string;
};

export function StatusPill({ value, tone }: { value: string; tone?: "good" | "warn" | "bad" | "neutral" }) {
  const cls =
    tone === "good"
      ? "border-success/40 text-success"
      : tone === "warn"
        ? "border-warning/40 text-warning"
        : tone === "bad"
          ? "border-error/40 text-error"
          : "border-border-strong text-secondary";
  return <span className={`inline-flex rounded-md border px-1.5 py-0.5 text-xs font-medium ${cls}`}>{value}</span>;
}

const label = (options: { value: string; label: string }[], v: unknown) => options.find((o) => o.value === v)?.label ?? String(v);

function statusColumn(options: { value: string; label: string }[], tones: Record<string, "good" | "warn" | "bad" | "neutral">): Column<AnyRow> {
  return {
    key: "status",
    label: "Status",
    sortable: true,
    render: (r) => <StatusPill value={label(options, r.status)} tone={tones[String(r.status)]} />,
  };
}

const updated: Column<AnyRow> = {
  key: "updatedAt",
  label: "Updated",
  sortable: true,
  render: (r) => formatWhen(String(r.updatedAt)),
};

export function formatWhen(iso: string) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  return new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" }).format(d);
}

export function formatSchedule(s: unknown): ReactNode {
  if (!Array.isArray(s)) return "—";
  return s.map((p: number) => formatRupees(p)).join(" · ");
}

const CAMPUS_STATUS = [
  { value: "active", label: "Active" },
  { value: "onboarding", label: "Onboarding" },
  { value: "paused", label: "Paused" },
];
const HUB_STATUS = [
  { value: "open", label: "Open" },
  { value: "paused", label: "Paused" },
  { value: "closed", label: "Closed" },
];
const RESTAURANT_STATUS = [
  { value: "live", label: "Live" },
  { value: "paused", label: "Paused" },
  { value: "offboarded", label: "Offboarded" },
];
const FEE_STATUS = [
  { value: "draft", label: "Draft" },
  { value: "active", label: "Active" },
  { value: "retired", label: "Retired" },
];
const FLAG_STATUS = [
  { value: "on", label: "On" },
  { value: "off", label: "Off" },
];
const CAPACITY_EDIT_STATUS = [
  { value: "open", label: "Open" },
  { value: "full", label: "Full" },
  { value: "paused", label: "Paused" },
];
/** "Delayed" is set by the delay action, not by editing. */
const CAPACITY_STATUS = [...CAPACITY_EDIT_STATUS, { value: "delayed", label: "Delayed" }];
const INCIDENT_STATUS = [
  { value: "open", label: "Open" },
  { value: "investigating", label: "Investigating" },
  { value: "resolved", label: "Resolved" },
];
export const SEVERITY = [
  { value: "low", label: "Low" },
  { value: "medium", label: "Medium" },
  { value: "high", label: "High" },
];

export const RESOURCES: Record<AdminEntity, ResourceConfig> = {
  campuses: {
    entity: "campuses",
    title: "Campuses",
    description: "Campuses in your scope, their status and hub count.",
    singular: "campus",
    searchLabel: "Search campuses",
    statuses: CAMPUS_STATUS,
    rowHeaderLabel: "Campus",
    rowHeaderKey: "name",
    rowName: (r) => String(r.name),
    columns: [
      { key: "city", label: "City", sortable: true },
      statusColumn(CAMPUS_STATUS, { active: "good", onboarding: "neutral", paused: "warn" }),
      { key: "hubCount", label: "Hubs", sortable: true, align: "right" },
      updated,
    ],
    fields: [
      { key: "name", label: "Name", type: "text" },
      { key: "city", label: "City", type: "text" },
      { key: "status", label: "Status", type: "select", options: CAMPUS_STATUS },
    ],
    confirm: (row, c) =>
      c.status === "paused"
        ? { title: `Pause ${row.name}?`, body: "Students on this campus can't start pools or check out until it's active again. Orders already placed continue.", label: "Pause campus" }
        : null,
    emptyTitle: "No campuses in your scope",
  },
  hubs: {
    entity: "hubs",
    title: "Pickup hubs",
    description: "Hub status, step-free access and bag capacity per pickup window.",
    singular: "hub",
    searchLabel: "Search hubs",
    statuses: HUB_STATUS,
    rowHeaderLabel: "Hub",
    rowHeaderKey: "name",
    rowName: (r) => String(r.name),
    columns: [
      { key: "campusName", label: "Campus", sortable: true },
      statusColumn(HUB_STATUS, { open: "good", paused: "warn", closed: "bad" }),
      { key: "accessible", label: "Step-free", sortable: true, render: (r) => (r.accessible ? "Yes" : "No") },
      { key: "bagCapacity", label: "Bags per window", sortable: true, align: "right" },
      updated,
    ],
    fields: [
      { key: "name", label: "Name", type: "text" },
      { key: "status", label: "Status", type: "select", options: HUB_STATUS },
      { key: "accessible", label: "Step-free access and seating", type: "checkbox" },
      { key: "bagCapacity", label: "Bags per pickup window", type: "number", min: 0, max: 1000 },
    ],
    confirm: (row, c) =>
      c.status === "closed" || c.status === "paused"
        ? {
            title: `${c.status === "closed" ? "Close" : "Pause"} ${row.name}?`,
            body: "New pools and orders can't choose this hub. Students with bags on the way keep their pickup and are told about any change.",
            label: c.status === "closed" ? "Close hub" : "Pause hub",
          }
        : null,
    bulk: { label: "Pause selected", patch: { status: "paused" }, title: "Pause these hubs?", body: (n) => `${n} ${n === 1 ? "hub" : "hubs"} will stop accepting new pools. Bags already on the way are unaffected.` },
    emptyTitle: "No hubs in your scope",
  },
  restaurants: {
    entity: "restaurants",
    title: "Restaurants",
    description: "Restaurant partners on your campuses and their typical preparation time.",
    singular: "restaurant",
    searchLabel: "Search restaurants",
    statuses: RESTAURANT_STATUS,
    rowHeaderLabel: "Restaurant",
    rowHeaderKey: "name",
    rowName: (r) => String(r.name),
    columns: [
      { key: "campusName", label: "Campus", sortable: true },
      statusColumn(RESTAURANT_STATUS, { live: "good", paused: "warn", offboarded: "bad" }),
      { key: "prepMinutes", label: "Typical prep (min)", sortable: true, align: "right" },
      updated,
    ],
    fields: [
      { key: "status", label: "Status", type: "select", options: RESTAURANT_STATUS },
      { key: "prepMinutes", label: "Typical preparation minutes", type: "number", min: 0, max: 240, hint: "Used for estimates only." },
    ],
    confirm: (row, c) =>
      c.status === "offboarded"
        ? { title: `Offboard ${row.name}?`, body: "The restaurant disappears from student menus. Open orders must be completed or refunded first.", label: "Offboard" }
        : c.status === "paused"
          ? { title: `Pause ${row.name}?`, body: "Students can't order from this restaurant until it's live again.", label: "Pause" }
          : null,
    emptyTitle: "No restaurants in your scope",
  },
  "fee-rules": {
    entity: "fee-rules",
    title: "Fee rules",
    description: "Delivery-fee ladders per participant count. Only one active rule applies per campus.",
    singular: "fee rule",
    searchLabel: "Search fee rules",
    statuses: FEE_STATUS,
    rowHeaderLabel: "Rule",
    rowHeaderKey: "name",
    rowName: (r) => String(r.name),
    columns: [
      statusColumn(FEE_STATUS, { active: "good", draft: "neutral", retired: "bad" }),
      { key: "schedulePaise", label: "1 · 2 · 3 · 4+ students", render: (r) => formatSchedule(r.schedulePaise) },
      { key: "effectiveFrom", label: "Effective from", sortable: true, render: (r) => formatWhen(String(r.effectiveFrom)) },
      updated,
    ],
    fields: [
      { key: "name", label: "Name", type: "text" },
      { key: "status", label: "Status", type: "select", options: FEE_STATUS },
      { key: "schedulePaise", label: "Delivery fee per student", type: "schedule", hint: "Whole rupees for 1, 2, 3 and 4 or more students. Fees can't rise as more join." },
    ],
    confirm: (row, c) =>
      c.status === "active"
        ? { title: `Activate ${row.name}?`, body: "New quotes use this ladder. Pools already locked keep their confirmed fees.", label: "Activate rule" }
        : c.status === "retired"
          ? { title: `Retire ${row.name}?`, body: "This rule stops applying to new quotes.", label: "Retire rule" }
          : c.schedulePaise && row.status === "active"
            ? { title: "Change an active fee ladder?", body: "New quotes use the new fees straight away. Locked pools keep their confirmed fees.", label: "Change fees" }
            : null,
    create: "fee-rule",
    emptyTitle: "No fee rules yet",
  },
  flags: {
    entity: "flags",
    title: "Feature flags",
    description: "Roll features out per campus.",
    singular: "flag",
    searchLabel: "Search flags",
    statuses: FLAG_STATUS,
    rowHeaderLabel: "Flag",
    rowHeaderKey: "key",
    rowName: (r) => String(r.key),
    columns: [
      { key: "description", label: "What it controls" },
      statusColumn(FLAG_STATUS, { on: "good", off: "neutral" }),
      { key: "rolloutPercent", label: "Rollout", sortable: true, align: "right", render: (r) => `${String(r.rolloutPercent)}%` },
      updated,
    ],
    fields: [
      { key: "status", label: "Status", type: "select", options: FLAG_STATUS },
      { key: "rolloutPercent", label: "Rollout percent", type: "number", min: 0, max: 100 },
    ],
    confirm: (row, c) =>
      c.status === "off"
        ? { title: `Turn off ${row.key}?`, body: "Students lose access to this feature on the next refresh.", label: "Turn off" }
        : null,
    bulk: { label: "Turn off selected", patch: { status: "off" }, title: "Turn off these flags?", body: (n) => `${n} ${n === 1 ? "feature" : "features"} will be hidden from students on the next refresh.` },
    emptyTitle: "No feature flags",
  },
  capacity: {
    entity: "capacity",
    title: "Capacity",
    description: "Preparation and rider capacity per Zero-Wait window. Rider capacity is simulated in the prototype.",
    singular: "window",
    searchLabel: "Search windows",
    statuses: CAPACITY_STATUS,
    rowHeaderLabel: "Window",
    rowHeaderKey: "window",
    rowName: (r) => `${String(r.window)} ${String(r.restaurantName)} at ${String(r.hubName)}`,
    columns: [
      statusColumn(CAPACITY_STATUS, { open: "good", full: "warn", paused: "neutral", delayed: "bad" }),
      { key: "delayMinutes", label: "Delay", sortable: true, align: "right", render: (r) => (Number(r.delayMinutes) > 0 ? `+${String(r.delayMinutes)} min` : "—") },
      { key: "reserved", label: "Reserved", sortable: true, align: "right" },
      { key: "prepCapacity", label: "Prep capacity", sortable: true, align: "right" },
      { key: "riderCapacity", label: "Riders (simulated)", sortable: true, align: "right" },
    ],
    fields: [
      { key: "status", label: "Status", type: "select", options: CAPACITY_EDIT_STATUS },
      { key: "prepCapacity", label: "Preparation capacity (orders)", type: "number", min: 0, max: 1000 },
      { key: "riderCapacity", label: "Rider capacity (simulated)", type: "number", min: 0, max: 100 },
    ],
    confirm: (row, c) =>
      c.status === "paused"
        ? { title: "Pause this window?", body: "Students can't reserve it. Existing reservations stay and students are offered alternatives; no one is moved silently.", label: "Pause window" }
        : typeof c.prepCapacity === "number" && c.prepCapacity < Number(row.reserved)
          ? { title: "Capacity below reservations?", body: `${String(row.reserved)} orders are already reserved. Students over the new limit will be asked to choose another window.`, label: "Lower capacity" }
          : null,
    delay: true,
    emptyTitle: "No scheduled windows",
  },
  incidents: {
    entity: "incidents",
    title: "Incidents",
    description: "Operational issues raised by admins, ambassadors and hub staff.",
    singular: "incident",
    searchLabel: "Search incidents",
    statuses: INCIDENT_STATUS,
    rowHeaderLabel: "Incident",
    rowHeaderKey: "title",
    rowName: (r) => String(r.title),
    columns: [
      { key: "hubName", label: "Hub", sortable: true },
      { key: "severity", label: "Severity", sortable: true, render: (r) => <StatusPill value={label(SEVERITY, r.severity)} tone={r.severity === "high" ? "bad" : r.severity === "medium" ? "warn" : "neutral"} /> },
      statusColumn(INCIDENT_STATUS, { open: "warn", investigating: "neutral", resolved: "good" }),
      { key: "source", label: "Raised by", render: (r) => (r.source === "ambassador" ? "Ambassador" : r.source === "staff" ? "Hub staff" : "Admin") },
      { key: "createdAt", label: "Opened", sortable: true, render: (r) => formatWhen(String(r.createdAt)) },
    ],
    fields: [
      { key: "status", label: "Status", type: "select", options: INCIDENT_STATUS },
      { key: "severity", label: "Severity", type: "select", options: SEVERITY },
    ],
    confirm: (row, c) =>
      c.status === "resolved" ? { title: "Resolve this incident?", body: "It moves out of the open queue. The person who raised it is told.", label: "Resolve" } : null,
    create: "incident",
    emptyTitle: "No incidents",
  },
};
