"use client";

import { useRef, useState } from "react";
import { AlertTriangle, Info, RefreshCw } from "lucide-react";
import { ConfirmDialog, buttonClass, fieldClass } from "@/components/ops/ops-dialog";
import { LoadFailure, OpsFrame, isStale, mutationMessage } from "@/components/ops/ops-frame";
import { useLoad } from "@/components/ops/use-load";
import { useRequestIds } from "@/components/ops/use-ops";
import { StatePanel } from "@/components/ui/state-panel";
import { ApiError } from "@/lib/client/api";
import type { OpsAdapter } from "@/lib/client/ops-api";
import type { BatchStatus, VendorBatch, VendorDemand, VendorMenuItem } from "@/lib/client/ops-types";
import { formatRupees } from "@/lib/demo/format";
import { useInvalidation } from "@/components/use-invalidation";
import { DelayDialog } from "@/components/admin/delay-dialog";

const PATH = "/vendor";

export function VendorView() {
  return (
    <OpsFrame
      area="vendor"
      defaultRole="vendor"
      demoRoles={["vendor", "staff", "ambassador", "admin", "student"]}
      allowedRoles={["vendor"]}
      title="Vendor dashboard"
      description="Consolidated batches for your restaurant only. No student names, pickup codes or payment details."
      path={PATH}
    >
      {(ops) => <VendorBody adapter={ops.adapter} sourceKey={ops.key} />}
    </OpsFrame>
  );
}

function VendorBody({ adapter, sourceKey }: { adapter: OpsAdapter; sourceKey: string }) {
  // Null asks the server for its default (the first restaurant in scope).
  const [rid, setRid] = useState<string | null>(null);
  // Bumped after changes so alerts, menu and demand refresh in place.
  const [revision, setRevision] = useState(0);
  const [menuRevision, setMenuRevision] = useState(0);
  const key = `${sourceKey}:${rid ?? "default"}`;
  return (
    <div className="space-y-10">
      {/* Reserved footprints (overview, queue) keep later sections still while each panel loads. */}
      <div className="min-h-[12.5rem]">
        <Overview adapter={adapter} rid={rid} sourceKey={key} token={revision} onRestaurant={setRid} />
      </div>
      <div key={key} className="space-y-10">
        <div className="grid grid-cols-[minmax(0,1fr)] gap-10 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
          <PrepQueue
            adapter={adapter}
            rid={rid}
            sourceKey={key}
            onChanged={() => {
              setRevision((n) => n + 1);
              setMenuRevision((n) => n + 1);
            }}
          />
          <MenuAvailability adapter={adapter} rid={rid} sourceKey={key} token={menuRevision} onChanged={() => setRevision((n) => n + 1)} />
        </div>
        <Demand adapter={adapter} rid={rid} sourceKey={key} token={revision} />
      </div>
    </div>
  );
}

function Section({ id, title, action, children }: { id: string; title: string; action?: React.ReactNode; children: React.ReactNode }) {
  return (
    <section aria-labelledby={id}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id={id} className="text-xl font-semibold tracking-tight">
          {title}
        </h2>
        {action}
      </div>
      <div className="mt-3">{children}</div>
    </section>
  );
}

function Skeleton({ label, rows = 3 }: { label: string; rows?: number }) {
  return (
    <div aria-busy="true" aria-label={label} className="space-y-2 motion-safe:animate-pulse">
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className="h-16 rounded-2xl bg-surface" />
      ))}
    </div>
  );
}

/** Same footprint as the loaded overview: heading, three stat cards and one alert. */
function OverviewSkeleton() {
  return (
    <div aria-busy="true" aria-label="Loading overview" className="motion-safe:animate-pulse">
      <div className="h-7 w-48 rounded-lg bg-surface" />
      <div className="mt-3 grid gap-3 sm:grid-cols-3">
        {Array.from({ length: 3 }, (_, i) => (
          <div key={i} className="h-[5.5rem] rounded-2xl bg-surface" />
        ))}
      </div>
      <div className="mt-3 h-11 rounded-xl bg-surface" />
    </div>
  );
}

function Overview({
  adapter,
  rid,
  sourceKey,
  token,
  onRestaurant,
}: {
  adapter: OpsAdapter;
  rid: string | null;
  sourceKey: string;
  token: number;
  onRestaurant: (id: string) => void;
}) {
  const { load, reload } = useLoad(`overview:${sourceKey}`, () => adapter.vendor.overview(rid), token);
  if (load.status === "loading") return <OverviewSkeleton />;
  if (load.status === "error") return <LoadFailure error={load.error} path={PATH} onRetry={reload} what="your overview" />;
  const o = load.data;
  const stats = [
    { label: "Open batches", value: String(o.openBatches) },
    { label: "Items to prepare", value: String(o.itemsToPrepare) },
    { label: "Next dispatch window", value: o.nextDispatch ?? "None" },
  ];
  return (
    <Section
      id="vendor-overview"
      title={o.restaurant.name}
      action={
        o.restaurants.length > 1 ? (
          <div>
            <label htmlFor="vendor-restaurant" className="sr-only">
              Restaurant
            </label>
            <select
              id="vendor-restaurant"
              value={o.restaurant.id}
              onChange={(e) => onRestaurant(e.target.value)}
              className={`${fieldClass} w-auto min-w-48`}
            >
              {o.restaurants.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.name}
                </option>
              ))}
            </select>
          </div>
        ) : null
      }
    >
      <ul className="grid gap-3 sm:grid-cols-3">
        {stats.map((s) => (
          <li key={s.label} className="rounded-2xl border border-border p-4">
            <p className="text-sm text-secondary">{s.label}</p>
            <p className="mt-1 text-2xl font-semibold tabular-nums">{s.value}</p>
          </li>
        ))}
      </ul>
      {o.alerts.length > 0 ? (
        <ul aria-label="Alerts" className="mt-3 space-y-2">
          {o.alerts.map((a) => (
            <li
              key={a.id}
              className={`flex items-start gap-2 rounded-xl border px-3 py-2 text-[15px] ${a.tone === "warning" ? "border-warning/40" : "border-border"}`}
            >
              {a.tone === "warning" ? (
                <AlertTriangle aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-warning" />
              ) : (
                <Info aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-secondary" />
              )}
              <span>
                <span className="sr-only">{a.tone === "warning" ? "Warning: " : "Note: "}</span>
                {a.message}
              </span>
            </li>
          ))}
        </ul>
      ) : null}
    </Section>
  );
}

const STATUS_LABEL: Record<BatchStatus, string> = {
  new: "New",
  accepted: "Accepted",
  preparing: "Preparing",
  ready_for_dispatch: "Ready for dispatch",
};
const NEXT: Partial<Record<BatchStatus, { status: BatchStatus; label: string }>> = {
  new: { status: "accepted", label: "Accept batch" },
  accepted: { status: "preparing", label: "Start preparing" },
  preparing: { status: "ready_for_dispatch", label: "Ready for dispatch" },
};

// Realtime signals for this restaurant (account mode); polling and manual refresh still work.
const BATCH_KINDS = ["batches"] as const;
const MENU_KINDS = ["menu"] as const;

function PrepQueue({ adapter, rid, sourceKey, onChanged }: { adapter: OpsAdapter; rid: string | null; sourceKey: string; onChanged: () => void }) {
  const { load, reload, set } = useLoad(`orders:${sourceKey}`, () => adapter.vendor.orders(rid));
  useInvalidation(adapter.kind === "http" && rid ? `vendor:${rid}` : null, BATCH_KINDS, reload);
  const [announce, setAnnounce] = useState("");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busyId, setBusyId] = useState<string | null>(null);
  const [unavailable, setUnavailable] = useState<{ batch: VendorBatch; itemId: string; name: string } | null>(null);
  const [unavailableError, setUnavailableError] = useState<string | null>(null);
  const guard = useRef(false);
  const { idFor, done } = useRequestIds();

  const replace = (batch: VendorBatch) => set((d) => ({ ...d, batches: d.batches.map((b) => (b.id === batch.id ? batch : b)) }));

  async function advance(batch: VendorBatch) {
    const next = NEXT[batch.status];
    if (!next || guard.current) return;
    guard.current = true;
    setBusyId(batch.id);
    setErrors((e) => ({ ...e, [batch.id]: "" }));
    const key = `status:${batch.id}:${batch.version}:${next.status}`;
    try {
      const saved = await adapter.vendor.setStatus(rid, batch.id, { status: next.status, version: batch.version, requestId: idFor(key) });
      done(key);
      replace(saved);
      setAnnounce(`${batch.ref} is now ${STATUS_LABEL[saved.status].toLowerCase()}.`);
      onChanged();
    } catch (e) {
      setErrors((s) => ({ ...s, [batch.id]: mutationMessage(e) }));
      if (e instanceof ApiError && e.status === 409) reload();
    } finally {
      guard.current = false;
      setBusyId(null);
    }
  }

  async function markUnavailable() {
    if (!unavailable || guard.current) return;
    guard.current = true;
    setBusyId(unavailable.batch.id);
    setUnavailableError(null);
    const key = `unavailable:${unavailable.batch.id}:${unavailable.batch.version}:${unavailable.itemId}`;
    try {
      const result = await adapter.vendor.unavailable(rid, unavailable.batch.id, {
        itemId: unavailable.itemId,
        version: unavailable.batch.version,
        requestId: idFor(key),
      });
      done(key);
      replace(result.batch);
      setAnnounce(`${unavailable.name} marked unavailable. Students will be asked to re-confirm ${unavailable.batch.ref}.`);
      setUnavailable(null);
      onChanged();
    } catch (e) {
      setUnavailableError(mutationMessage(e));
      if (isStale(e)) reload();
    } finally {
      guard.current = false;
      setBusyId(null);
    }
  }

  return (
    <Section
      id="vendor-queue"
      title="Preparation queue"
      action={
        <button type="button" onClick={reload} className={buttonClass.secondary}>
          <RefreshCw aria-hidden="true" className="size-4" />
          Refresh
        </button>
      }
    >
      <p role="status" aria-live="polite" className="text-[15px] text-success empty:hidden">
        {announce}
      </p>
      <div className="min-h-[36rem]">
      {load.status === "loading" ? (
        <div aria-busy="true" aria-label="Loading batches" className="space-y-3 motion-safe:animate-pulse">
          <div className="h-72 rounded-2xl bg-surface" />
          <div className="h-72 rounded-2xl bg-surface" />
        </div>
      ) : load.status === "error" ? (
        <LoadFailure error={load.error} path={PATH} onRetry={reload} what="batches" />
      ) : load.data.batches.length === 0 ? (
        <StatePanel title="No batches right now" body="Consolidated batches appear here when pools at your hubs lock." />
      ) : (
        <ul className="space-y-3">
          {load.data.batches.map((batch) => {
            const next = NEXT[batch.status];
            const blocked = batch.requotePending && next?.status === "ready_for_dispatch";
            return (
              <li key={batch.id}>
                <article aria-labelledby={`${batch.id}-ref`} className="rounded-2xl border border-border p-4">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <h3 id={`${batch.id}-ref`} className="text-lg font-semibold tracking-tight">
                        Batch {batch.ref}
                      </h3>
                      <p className="text-[15px] text-secondary">
                        {batch.hubName} · dispatch {batch.dispatchWindow} · {batch.bagCount} bags
                        {batch.kind === "reservation" ? " · Zero-Wait" : " · Pooled"}
                      </p>
                    </div>
                    <span className="rounded-md border border-border-strong px-1.5 py-0.5 text-xs font-medium">{STATUS_LABEL[batch.status]}</span>
                  </div>
                  {batch.requotePending ? (
                    <p className="mt-2 rounded-lg border border-warning/40 px-3 py-2 text-sm text-warning">
                      Students will be asked to re-confirm. Hold dispatch until they respond.
                    </p>
                  ) : null}
                  <table className="mt-3 w-full text-left text-[15px] tabular-nums">
                    <caption className="sr-only">Items in batch {batch.ref}</caption>
                    <thead className="text-sm text-secondary">
                      <tr>
                        <th scope="col" className="py-1 font-medium">Item</th>
                        <th scope="col" className="py-1 text-right font-medium">Qty</th>
                        <th scope="col" className="py-1">
                          <span className="sr-only">Actions</span>
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {batch.items.map((item) => (
                        <tr key={item.itemId} className="border-t border-border">
                          <th scope="row" className="py-1.5 pr-2 font-normal">{item.name}</th>
                          <td className="py-1.5 text-right">{item.quantity}</td>
                          <td className="py-1 text-right">
                            {batch.status !== "ready_for_dispatch" ? (
                              <button
                                type="button"
                                onClick={() => {
                                  setUnavailableError(null);
                                  setUnavailable({ batch, itemId: item.itemId, name: item.name });
                                }}
                                aria-label={`Mark ${item.name} unavailable in batch ${batch.ref}`}
                                className="inline-flex h-11 items-center px-2 text-sm underline underline-offset-4 hover:text-secondary"
                              >
                                Unavailable
                              </button>
                            ) : null}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  {next ? (
                    <div className="mt-3">
                      <button
                        type="button"
                        disabled={busyId === batch.id || blocked}
                        onClick={() => void advance(batch)}
                        className={buttonClass.primary}
                      >
                        {busyId === batch.id ? "Saving…" : next.label}
                      </button>
                      {blocked ? <p className="mt-1 text-sm text-secondary">Dispatch unlocks after students re-confirm.</p> : null}
                    </div>
                  ) : null}
                  {errors[batch.id] ? (
                    <p role="alert" className="mt-2 text-[15px] text-error">
                      {errors[batch.id]}
                    </p>
                  ) : null}
                </article>
              </li>
            );
          })}
        </ul>
      )}
      </div>
      <ConfirmDialog
        open={unavailable !== null}
        title={`Mark ${unavailable?.name ?? "item"} unavailable?`}
        description={
          <>
            It comes off your menu and out of batch {unavailable?.batch.ref}. Students will be asked to re-confirm with an updated
            price. Nobody is charged for the removed item.
          </>
        }
        confirmLabel="Mark unavailable"
        tone="danger"
        busy={busyId !== null}
        error={unavailableError}
        onCancel={() => setUnavailable(null)}
        onConfirm={() => void markUnavailable()}
      />
    </Section>
  );
}

function MenuAvailability({
  adapter,
  rid,
  sourceKey,
  token,
  onChanged,
}: {
  adapter: OpsAdapter;
  rid: string | null;
  sourceKey: string;
  token: number;
  onChanged: () => void;
}) {
  const { load, reload, set } = useLoad(`menu:${sourceKey}`, () => adapter.vendor.menu(rid), token);
  useInvalidation(adapter.kind === "http" && rid ? `vendor:${rid}` : null, MENU_KINDS, reload);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [announce, setAnnounce] = useState("");
  const pending = useRef(new Set<string>());
  const { idFor, done } = useRequestIds();

  async function toggle(item: VendorMenuItem) {
    if (pending.current.has(item.id)) return;
    pending.current.add(item.id);
    const available = !item.available;
    // Optimistic: reversible and low-risk, rolled back on failure.
    set((d) => ({ items: d.items.map((m) => (m.id === item.id ? { ...m, available } : m)) }));
    setErrors((e) => ({ ...e, [item.id]: "" }));
    const key = `avail:${item.id}:${item.version}:${available}`;
    try {
      const saved = await adapter.vendor.setAvailability(rid, item.id, { available, version: item.version, requestId: idFor(key) });
      done(key);
      set((d) => ({ items: d.items.map((m) => (m.id === saved.id ? saved : m)) }));
      setAnnounce(`${item.name} is ${available ? "available" : "unavailable"}.`);
      onChanged();
    } catch (e) {
      set((d) => ({ items: d.items.map((m) => (m.id === item.id ? item : m)) }));
      setErrors((s) => ({ ...s, [item.id]: isStale(e) ? "This changed since you opened it. Review the latest." : mutationMessage(e) }));
      if (isStale(e)) reload();
    } finally {
      pending.current.delete(item.id);
    }
  }

  return (
    <Section id="vendor-menu" title="Menu availability">
      <p role="status" aria-live="polite" className="sr-only">
        {announce}
      </p>
      {load.status === "loading" ? (
        <Skeleton label="Loading menu" />
      ) : load.status === "error" ? (
        <LoadFailure error={load.error} path={PATH} onRetry={reload} what="your menu" />
      ) : load.data.items.length === 0 ? (
        <StatePanel title="No menu items" body="Items you sell through Quad appear here." />
      ) : (
        <ul className="divide-y divide-border rounded-2xl border border-border">
          {load.data.items.map((item) => (
            <li key={item.id} className="px-4 py-2">
              <div className="flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <p id={`menu-${item.id}`} className="font-medium">
                    {item.name}
                  </p>
                  <p className="text-sm text-secondary">
                    {formatRupees(item.pricePaise)} · {item.available ? "Available" : "Unavailable"}
                  </p>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={item.available}
                  aria-labelledby={`menu-${item.id}`}
                  onClick={() => void toggle(item)}
                  className="inline-flex h-11 w-16 shrink-0 items-center justify-center"
                >
                  <span
                    aria-hidden="true"
                    className={`flex h-7 w-12 items-center rounded-full p-0.5 transition-colors ${item.available ? "bg-success" : "bg-border-strong"}`}
                  >
                    <span className={`size-6 rounded-full bg-background shadow transition-transform ${item.available ? "translate-x-5" : ""}`} />
                  </span>
                </button>
              </div>
              {errors[item.id] ? (
                <p role="alert" className="mt-1 text-sm text-error">
                  {errors[item.id]}
                </p>
              ) : null}
            </li>
          ))}
        </ul>
      )}
    </Section>
  );
}

function Demand({ adapter, rid, sourceKey, token }: { adapter: OpsAdapter; rid: string | null; sourceKey: string; token: number }) {
  const { load, reload } = useLoad(`demand:${sourceKey}`, () => adapter.vendor.demand(rid), token);
  const show = (n: number | null) => (n === null ? "Fewer than 3" : String(n));
  const [delaying, setDelaying] = useState<VendorDemand["windows"][number] | null>(null);
  const [announce, setAnnounce] = useState("");
  return (
    <Section id="vendor-demand" title="Upcoming demand">
      {load.status === "loading" ? (
        <Skeleton label="Loading demand" rows={2} />
      ) : load.status === "error" ? (
        <LoadFailure error={load.error} path={PATH} onRetry={reload} what="demand" />
      ) : (
        <div className="grid grid-cols-[minmax(0,1fr)] gap-6 lg:grid-cols-3">
          <div className="rounded-2xl border border-border p-4">
            <div className="flex items-center justify-between gap-2">
              <h3 className="font-semibold">Workload</h3>
              <span className="rounded-md border border-dashed border-border-strong px-1.5 py-0.5 text-xs font-medium text-secondary">Estimate</span>
            </div>
            <p className="mt-2 text-3xl font-semibold tabular-nums">About {load.data.workload.estimatedMinutes} min</p>
            <p className="mt-1 text-sm text-secondary">{load.data.workload.basis}. Not a commitment to students.</p>
          </div>
          <div className="rounded-2xl border border-border p-4 lg:col-span-2">
            <h3 className="font-semibold">Scheduled Zero-Wait windows</h3>
            {load.data.windows.length === 0 ? (
              <p className="mt-2 text-[15px] text-secondary">No scheduled windows yet.</p>
            ) : (
              <div className="relative overflow-x-auto">
                <table className="mt-2 w-full min-w-[22rem] text-left text-[15px] tabular-nums">
                  <caption className="sr-only">Scheduled windows</caption>
                  <thead className="text-sm text-secondary">
                    <tr>
                      <th scope="col" className="py-1 font-medium">Window</th>
                      <th scope="col" className="py-1 font-medium">Hub</th>
                      <th scope="col" className="py-1 text-right font-medium">Reserved</th>
                      <th scope="col" className="py-1 text-right font-medium">Prep (est.)</th>
                      <th scope="col" className="py-1 text-right font-medium">
                        <span className="sr-only">Actions</span>
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {load.data.windows.map((w) => (
                      <tr key={w.id} className="border-t border-border">
                        <th scope="row" className="py-1.5 font-normal">{w.window}</th>
                        <td className="py-1.5">{w.hubName}</td>
                        <td className="py-1.5 text-right">{show(w.reservedOrders)}</td>
                        <td className="py-1.5 text-right">
                          {w.estimatedPrepMinutes} min
                          {w.delayMinutes > 0 ? <span className="block text-sm text-warning">Delayed +{w.delayMinutes} min</span> : null}
                        </td>
                        <td className="py-1.5 pl-3 text-right">
                          <button
                            type="button"
                            onClick={() => setDelaying(w)}
                            aria-label={`Report delay for ${w.window} at ${w.hubName}`}
                            className="inline-flex h-11 items-center rounded-lg px-2 text-sm font-medium underline underline-offset-4 hover:text-secondary"
                          >
                            Report delay
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
          {delaying ? (
            <DelayDialog
              adapter={adapter}
              row={{ id: delaying.capacityRowId, version: delaying.version, window: delaying.window, hubName: delaying.hubName, restaurantName: "Your restaurant" }}
              onClose={() => setDelaying(null)}
              onSaved={(row) => {
                setDelaying(null);
                setAnnounce(`Delay of ${row.delayMinutes} minutes reported for ${row.window}. Students will be offered alternatives.`);
                reload();
              }}
            />
          ) : null}
          <p aria-live="polite" className="sr-only">
            {announce}
          </p>
          <div className="rounded-2xl border border-border p-4 lg:col-span-3">
            <h3 className="font-semibold">Pooled demand by hub</h3>
            <ul className="mt-2 grid gap-2 sm:grid-cols-2">
              {load.data.pooled.map((p) => (
                <li key={p.hubName} className="rounded-xl bg-elevated px-3 py-2 text-[15px]">
                  <span className="font-medium">{p.hubName}</span>
                  <span className="block text-secondary">
                    Open pools: {show(p.openPools)} · Pooled items: {show(p.pooledItems)}
                  </span>
                </li>
              ))}
            </ul>
            <p className="mt-2 text-xs text-secondary">Counts below {load.data.suppressedBelow} are hidden for privacy.</p>
          </div>
        </div>
      )}
    </Section>
  );
}
