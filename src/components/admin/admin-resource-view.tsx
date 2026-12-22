"use client";

import { useCallback, useRef, useState } from "react";
import { Clock, Pencil, Plus } from "lucide-react";
import { ConfirmDialog, OpsDialog, buttonClass, fieldClass } from "@/components/ops/ops-dialog";
import { OpsFrame, isStale, mutationMessage } from "@/components/ops/ops-frame";
import { OpsTable } from "@/components/ops/ops-table";
import { useLoad } from "@/components/ops/use-load";
import { useRequestIds } from "@/components/ops/use-ops";
import { ADMIN_EDITABLE, type OpsAdapter } from "@/lib/client/ops-api";
import type { AdminEntity, AdminPatch, CapacityRow, FeeSchedulePaise, IncidentRow } from "@/lib/client/ops-types";
import { DelayDialog } from "./delay-dialog";
import { RESOURCES, SEVERITY, type AnyRow, type FieldDef, type ResourceConfig } from "./admin-resources";
import { ChangeHistory } from "./change-history";
import { AdminOpsNav } from "./ops-nav";

export const ADMIN_DEMO_ROLES = ["admin", "ambassador", "staff", "vendor", "student"] as const;

const PATHS: Record<AdminEntity, string> = {
  campuses: "/admin/campuses",
  hubs: "/admin/hubs",
  restaurants: "/admin/restaurants",
  "fee-rules": "/admin/fees",
  flags: "/admin/flags",
  capacity: "/admin/capacity",
  incidents: "/admin/incidents",
};

export function AdminResourceView({ entity }: { entity: AdminEntity }) {
  const config = RESOURCES[entity];
  return (
    <OpsFrame
      area="admin"
      defaultRole="admin"
      demoRoles={[...ADMIN_DEMO_ROLES]}
      allowedRoles={["admin"]}
      title={config.title}
      description={config.description}
      path={PATHS[entity]}
      nav={<AdminOpsNav />}
    >
      {(ops) => <ResourceBody config={config} adapter={ops.adapter} sourceKey={ops.key} path={PATHS[entity]} />}
    </OpsFrame>
  );
}

function ResourceBody({ config, adapter, sourceKey, path }: { config: ResourceConfig; adapter: OpsAdapter; sourceKey: string; path: string }) {
  const [revision, setRevision] = useState(0);
  const [editing, setEditing] = useState<AnyRow | null>(null);
  const [creating, setCreating] = useState(false);
  const [delaying, setDelaying] = useState<AnyRow | null>(null);
  const [announce, setAnnounce] = useState("");
  const [bulkRows, setBulkRows] = useState<{ rows: AnyRow[]; clear: () => void } | null>(null);
  const [bulkBusy, setBulkBusy] = useState(false);
  const [bulkError, setBulkError] = useState<string | null>(null);
  const bulkGuard = useRef(false);
  const { idFor, done } = useRequestIds();

  const fetchPage = useCallback(
    (q: Parameters<OpsAdapter["admin"]["list"]>[1]) =>
      adapter.admin.list(config.entity, q) as unknown as Promise<{ items: AnyRow[]; total: number; page: number; pageSize: number }>,
    [adapter, config.entity],
  );

  async function runBulk() {
    if (!bulkRows || !config.bulk || bulkGuard.current) return;
    bulkGuard.current = true;
    setBulkBusy(true);
    setBulkError(null);
    let failed = 0;
    for (const row of bulkRows.rows) {
      const key = `bulk:${row.id}:${JSON.stringify(config.bulk.patch)}`;
      try {
        const patch = { ...config.bulk.patch, version: row.version, requestId: idFor(key) } as AdminPatch[typeof config.entity];
        await adapter.admin.update(config.entity, row.id, patch);
        done(key);
      } catch {
        failed += 1;
      }
    }
    bulkGuard.current = false;
    setBulkBusy(false);
    setRevision((n) => n + 1);
    if (failed) {
      setBulkError(`${failed} of ${bulkRows.rows.length} couldn't be changed. They may have changed since you selected them. Review and try again.`);
      return;
    }
    setAnnounce(`${bulkRows.rows.length} ${config.singular}${bulkRows.rows.length === 1 ? "" : "s"} updated.`);
    bulkRows.clear();
    setBulkRows(null);
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p role="status" aria-live="polite" className="text-[15px] text-success">
          {announce}
        </p>
        {config.create ? (
          <button type="button" onClick={() => setCreating(true)} className={buttonClass.primary}>
            <Plus aria-hidden="true" className="size-4" />
            {config.create === "fee-rule" ? "New fee rule" : "Log incident"}
          </button>
        ) : null}
      </div>
      <OpsTable<AnyRow>
        caption={config.title}
        sourceKey={sourceKey}
        revision={revision}
        fetchPage={fetchPage}
        columns={config.columns}
        rowName={config.rowName}
        rowHeaderLabel={config.rowHeaderLabel}
        rowHeaderKey={config.rowHeaderKey}
        statuses={config.statuses}
        searchLabel={config.searchLabel}
        emptyTitle={config.emptyTitle}
        path={path}
        what={config.title.toLowerCase()}
        rowActions={(row) => (
          <>
            {config.delay ? (
              <button
                type="button"
                onClick={() => setDelaying(row)}
                aria-label={`Report delay for ${config.rowName(row)}`}
                className="inline-flex h-11 items-center gap-1.5 rounded-lg px-3 text-[15px] font-medium hover:bg-surface"
              >
                <Clock aria-hidden="true" className="size-4" />
                Delay
              </button>
            ) : null}
            <button
              type="button"
              onClick={() => setEditing(row)}
              aria-label={`Edit ${config.rowName(row)}`}
              className="inline-flex h-11 items-center gap-1.5 rounded-lg px-3 text-[15px] font-medium hover:bg-surface"
            >
              <Pencil aria-hidden="true" className="size-4" />
              Edit
            </button>
          </>
        )}
        bulk={
          config.bulk
            ? (rows, clear) => (
                <button
                  type="button"
                  onClick={() => {
                    setBulkError(null);
                    setBulkRows({ rows, clear });
                  }}
                  className={buttonClass.secondary}
                >
                  {config.bulk!.label}
                </button>
              )
            : undefined
        }
      />
      {editing ? (
        <EditDialog
          key={editing.id}
          config={config}
          adapter={adapter}
          row={editing}
          onClose={() => setEditing(null)}
          onSaved={(row) => {
            setEditing(null);
            setRevision((n) => n + 1);
            setAnnounce(`Saved ${config.rowName(row)}.`);
          }}
        />
      ) : null}
      {delaying ? (
        <DelayDialog
          key={delaying.id}
          adapter={adapter}
          row={delaying as unknown as CapacityRow}
          onClose={() => setDelaying(null)}
          onSaved={(row) => {
            setDelaying(null);
            setRevision((n) => n + 1);
            setAnnounce(`Reported a ${row.delayMinutes}-minute delay for ${row.window}. Affected students are notified.`);
          }}
        />
      ) : null}
      {creating && config.create === "fee-rule" ? (
        <CreateFeeRule
          adapter={adapter}
          onClose={() => setCreating(false)}
          onCreated={(name) => {
            setCreating(false);
            setRevision((n) => n + 1);
            setAnnounce(`Created draft rule ${name}.`);
          }}
        />
      ) : null}
      {creating && config.create === "incident" ? (
        <CreateIncident
          adapter={adapter}
          onClose={() => setCreating(false)}
          onCreated={(row) => {
            setCreating(false);
            setRevision((n) => n + 1);
            setAnnounce(`Logged incident: ${row.title}.`);
          }}
        />
      ) : null}
      {config.bulk ? (
        <ConfirmDialog
          open={bulkRows !== null}
          title={config.bulk.title}
          description={bulkRows ? config.bulk.body(bulkRows.rows.length) : ""}
          confirmLabel={config.bulk.label}
          tone="danger"
          busy={bulkBusy}
          error={bulkError}
          onCancel={() => setBulkRows(null)}
          onConfirm={() => void runBulk()}
        />
      ) : null}
    </div>
  );
}

function editableValues(config: ResourceConfig, row: AnyRow) {
  const values: Record<string, unknown> = {};
  for (const f of config.fields) values[f.key] = row[f.key];
  return values;
}

function same(a: unknown, b: unknown) {
  return JSON.stringify(a) === JSON.stringify(b);
}

function EditDialog({
  config,
  adapter,
  row: initial,
  onClose,
  onSaved,
}: {
  config: ResourceConfig;
  adapter: OpsAdapter;
  row: AnyRow;
  onClose: () => void;
  onSaved: (row: AnyRow) => void;
}) {
  const [base, setBase] = useState(initial);
  const [values, setValues] = useState(() => editableValues(config, initial));
  const [error, setError] = useState<string | null>(null);
  const [stale, setStale] = useState(false);
  const [busy, setBusy] = useState(false);
  const [confirming, setConfirming] = useState<{ title: string; body: string; label: string } | null>(null);
  const guard = useRef(false);
  const { idFor, done } = useRequestIds();

  // Only fields the contract allows for this entity; anything else would be a 400.
  const changes: Record<string, unknown> = {};
  for (const f of config.fields) {
    if (ADMIN_EDITABLE[config.entity].includes(f.key) && !same(values[f.key], base[f.key])) changes[f.key] = values[f.key];
  }
  const dirty = Object.keys(changes).length > 0;

  async function save() {
    if (guard.current || !dirty) return;
    guard.current = true;
    setBusy(true);
    setError(null);
    const key = `${base.id}:${base.version}:${JSON.stringify(changes)}`;
    try {
      const patch = { ...changes, version: base.version, requestId: idFor(key) } as AdminPatch[typeof config.entity];
      const saved = (await adapter.admin.update(config.entity, base.id, patch)) as unknown as AnyRow;
      done(key);
      setConfirming(null);
      onSaved(saved);
    } catch (e) {
      setConfirming(null);
      if (isStale(e)) setStale(true);
      setError(mutationMessage(e));
    } finally {
      guard.current = false;
      setBusy(false);
    }
  }

  async function reviewLatest() {
    setBusy(true);
    try {
      const page = await adapter.admin.list(config.entity, { q: base.id, pageSize: 100 });
      const latest = (page.items as unknown as AnyRow[]).find((r) => r.id === base.id);
      if (!latest) {
        setError("This record no longer exists.");
        return;
      }
      // Keep the operator's edits on top of the latest saved values.
      setValues({ ...editableValues(config, latest), ...changes });
      setBase(latest);
      setStale(false);
      setError(null);
    } catch (e) {
      setError(mutationMessage(e));
    } finally {
      setBusy(false);
    }
  }

  function submit() {
    const ask = config.confirm?.(base, changes) ?? null;
    if (ask) setConfirming(ask);
    else void save();
  }

  return (
    <>
      <OpsDialog
        open={!confirming}
        title={`Edit ${config.rowName(base)}`}
        onClose={() => {
          if (!confirming) onClose();
        }}
        footer={
          <>
            <button type="button" onClick={onClose} className={buttonClass.secondary}>
              Cancel
            </button>
            <button type="submit" form="ops-edit-form" disabled={busy || !dirty || stale} className={buttonClass.primary}>
              {busy ? "Saving…" : "Save changes"}
            </button>
          </>
        }
      >
        <form
          id="ops-edit-form"
          onSubmit={(e) => {
            e.preventDefault();
            submit();
          }}
          className="space-y-4"
        >
          {config.fields.map((f) => (
            <Field key={f.key} field={f} value={values[f.key]} onChange={(v) => setValues((s) => ({ ...s, [f.key]: v }))} />
          ))}
          {error ? (
            <div role="alert" className="rounded-xl border border-error/40 p-3 text-[15px] text-error">
              <p>{error}</p>
              {stale ? (
                <button type="button" onClick={() => void reviewLatest()} disabled={busy} className={`${buttonClass.text} text-foreground`}>
                  Review the latest
                </button>
              ) : null}
            </div>
          ) : null}
          {!dirty && !error ? <p className="text-sm text-secondary">Change a field to save.</p> : null}
        </form>
        <ChangeHistory adapter={adapter} entityId={base.id} version={base.version} />
      </OpsDialog>
      <ConfirmDialog
        open={confirming !== null}
        title={confirming?.title ?? ""}
        description={confirming?.body ?? ""}
        confirmLabel={confirming?.label ?? "Confirm"}
        tone="danger"
        busy={busy}
        onCancel={() => setConfirming(null)}
        onConfirm={() => void save()}
      />
    </>
  );
}

function Field({ field, value, onChange }: { field: FieldDef; value: unknown; onChange: (v: unknown) => void }) {
  const id = `field-${field.key}`;
  const hint = field.hint ? <p id={`${id}-hint`} className="mt-1 text-sm text-secondary">{field.hint}</p> : null;
  if (field.type === "checkbox") {
    return (
      <label className="flex min-h-11 items-center gap-3 text-[15px]">
        <input type="checkbox" checked={Boolean(value)} onChange={(e) => onChange(e.target.checked)} className="size-5" />
        {field.label}
      </label>
    );
  }
  if (field.type === "schedule") {
    const schedule = (Array.isArray(value) ? value : [0, 0, 0, 0]) as number[];
    const labels = ["1 student", "2 students", "3 students", "4 or more"];
    const rising = schedule.some((p, i) => i > 0 && p > schedule[i - 1]);
    return (
      <fieldset aria-describedby={`${id}-hint`}>
        <legend className="text-sm font-medium">{field.label}</legend>
        <div className="mt-1 grid grid-cols-2 gap-2 sm:grid-cols-4">
          {labels.map((l, i) => (
            <label key={l} className="text-sm text-secondary">
              {l} (₹)
              <input
                type="number"
                inputMode="numeric"
                min={0}
                step={1}
                value={Math.round((schedule[i] ?? 0) / 100)}
                aria-invalid={rising}
                onChange={(e) => {
                  const next = [...schedule];
                  next[i] = Math.max(0, Math.round(Number(e.target.value) || 0)) * 100;
                  onChange(next);
                }}
                className={`${fieldClass} mt-1 text-foreground`}
              />
            </label>
          ))}
        </div>
        {hint}
        {rising ? <p className="mt-1 text-sm text-error">Fees can&apos;t rise as more students join.</p> : null}
      </fieldset>
    );
  }
  return (
    <div>
      <label htmlFor={id} className="text-sm font-medium">
        {field.label}
      </label>
      {field.type === "select" ? (
        <select id={id} value={String(value ?? "")} onChange={(e) => onChange(e.target.value)} className={`${fieldClass} mt-1`}>
          {field.options?.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </select>
      ) : field.type === "number" ? (
        <input
          id={id}
          type="number"
          inputMode="numeric"
          min={field.min}
          max={field.max}
          step={1}
          aria-describedby={field.hint ? `${id}-hint` : undefined}
          value={typeof value === "number" ? value : ""}
          onChange={(e) => onChange(e.target.value === "" ? 0 : Math.round(Number(e.target.value)))}
          className={`${fieldClass} mt-1`}
        />
      ) : (
        <input id={id} type="text" value={String(value ?? "")} onChange={(e) => onChange(e.target.value)} className={`${fieldClass} mt-1`} />
      )}
      {hint}
    </div>
  );
}

function CreateFeeRule({ adapter, onClose, onCreated }: { adapter: OpsAdapter; onClose: () => void; onCreated: (name: string) => void }) {
  const [name, setName] = useState("");
  const [schedule, setSchedule] = useState<number[]>([4000, 2000, 1000, 0]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const guard = useRef(false);
  const { idFor, done } = useRequestIds();

  async function create() {
    if (guard.current) return;
    if (!name.trim()) {
      setError("Enter a name.");
      return;
    }
    guard.current = true;
    setBusy(true);
    setError(null);
    const key = `fee:${name}:${schedule.join(",")}`;
    try {
      await adapter.admin.createFeeRule({
        name: name.trim(),
        schedulePaise: schedule as FeeSchedulePaise,
        effectiveFrom: new Date().toISOString(),
        requestId: idFor(key),
      });
      done(key);
      onCreated(name.trim());
    } catch (e) {
      setError(mutationMessage(e));
    } finally {
      guard.current = false;
      setBusy(false);
    }
  }

  return (
    <OpsDialog
      open
      title="New fee rule"
      description="New rules start as drafts. Activating one is a separate, confirmed step."
      onClose={onClose}
      footer={
        <>
          <button type="button" onClick={onClose} className={buttonClass.secondary}>
            Cancel
          </button>
          <button type="submit" form="fee-create-form" disabled={busy} className={buttonClass.primary}>
            {busy ? "Saving…" : "Create draft"}
          </button>
        </>
      }
    >
      <form
        id="fee-create-form"
        onSubmit={(e) => {
          e.preventDefault();
          void create();
        }}
        className="space-y-4"
      >
        <div>
          <label htmlFor="fee-name" className="text-sm font-medium">
            Name
          </label>
          <input id="fee-name" value={name} onChange={(e) => setName(e.target.value)} className={`${fieldClass} mt-1`} />
        </div>
        <Field
          field={{ key: "schedulePaise", label: "Delivery fee per student", type: "schedule", hint: "Whole rupees for 1, 2, 3 and 4 or more students." }}
          value={schedule}
          onChange={(v) => setSchedule(v as number[])}
        />
        {error ? (
          <p role="alert" className="text-[15px] text-error">
            {error}
          </p>
        ) : null}
      </form>
    </OpsDialog>
  );
}

function CreateIncident({ adapter, onClose, onCreated }: { adapter: OpsAdapter; onClose: () => void; onCreated: (row: IncidentRow) => void }) {
  const [title, setTitle] = useState("");
  const hubs = useLoad("incident-hubs", () => adapter.admin.list("hubs", { pageSize: 100, sort: "name" }));
  const hubOptions = hubs.load.status === "ready" ? hubs.load.data.items.map((h) => ({ id: h.id, name: h.name })) : [];
  const [chosenHub, setHubId] = useState<string | null>(null);
  const hubId = chosenHub ?? hubOptions[0]?.id ?? "";
  const [severity, setSeverity] = useState<IncidentRow["severity"]>("medium");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const guard = useRef(false);
  const { idFor, done } = useRequestIds();

  async function create() {
    if (guard.current) return;
    if (!title.trim()) {
      setError("Describe the incident.");
      return;
    }
    if (!hubId) {
      setError("Choose a hub.");
      return;
    }
    guard.current = true;
    setBusy(true);
    setError(null);
    const key = `inc:${title}:${hubId}:${severity}`;
    try {
      const row = await adapter.admin.createIncident({ title: title.trim(), hubId, severity, requestId: idFor(key) });
      done(key);
      onCreated(row);
    } catch (e) {
      setError(mutationMessage(e));
    } finally {
      guard.current = false;
      setBusy(false);
    }
  }

  return (
    <OpsDialog
      open
      title="Log incident"
      description="Don't include student names, phone numbers or pickup codes."
      onClose={onClose}
      footer={
        <>
          <button type="button" onClick={onClose} className={buttonClass.secondary}>
            Cancel
          </button>
          <button type="submit" form="incident-create-form" disabled={busy} className={buttonClass.primary}>
            {busy ? "Saving…" : "Log incident"}
          </button>
        </>
      }
    >
      <form
        id="incident-create-form"
        onSubmit={(e) => {
          e.preventDefault();
          void create();
        }}
        className="space-y-4"
      >
        <div>
          <label htmlFor="incident-title" className="text-sm font-medium">
            What happened
          </label>
          <input id="incident-title" maxLength={120} value={title} onChange={(e) => setTitle(e.target.value)} className={`${fieldClass} mt-1`} />
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label htmlFor="incident-hub" className="text-sm font-medium">
              Hub
            </label>
            <select
              id="incident-hub"
              value={hubId}
              disabled={hubOptions.length === 0}
              onChange={(e) => setHubId(e.target.value)}
              className={`${fieldClass} mt-1`}
            >
              {hubOptions.length === 0 ? <option value="">{hubs.load.status === "loading" ? "Loading hubs…" : "No hubs available"}</option> : null}
              {hubOptions.map((h) => (
                <option key={h.id} value={h.id}>
                  {h.name}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="incident-severity" className="text-sm font-medium">
              Severity
            </label>
            <select
              id="incident-severity"
              value={severity}
              onChange={(e) => setSeverity(e.target.value as IncidentRow["severity"])}
              className={`${fieldClass} mt-1`}
            >
              {SEVERITY.map((s) => (
                <option key={s.value} value={s.value}>
                  {s.label}
                </option>
              ))}
            </select>
          </div>
        </div>
        {error ? (
          <p role="alert" className="text-[15px] text-error">
            {error}
          </p>
        ) : null}
      </form>
    </OpsDialog>
  );
}
