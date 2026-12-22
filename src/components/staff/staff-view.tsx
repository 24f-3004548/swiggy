"use client";

import { useEffect, useId, useRef, useState } from "react";
import { CheckCircle2, Lock, PackageCheck, RefreshCw, Truck } from "lucide-react";
import { DemoBadge } from "@/components/demo-badge";
import { ConfirmDialog, OpsDialog, buttonClass, fieldClass } from "@/components/ops/ops-dialog";
import { LoadFailure, OpsFrame, mutationMessage } from "@/components/ops/ops-frame";
import { useLoad } from "@/components/ops/use-load";
import { useRequestIds } from "@/components/ops/use-ops";
import { StatePanel } from "@/components/ui/state-panel";
import { ApiError } from "@/lib/client/api";
import type { OpsAdapter } from "@/lib/client/ops-api";
import { MAX_ATTEMPTS, type Bag, type StaffHub } from "@/lib/client/ops-types";
import { useInvalidation } from "@/components/use-invalidation";
import { hubLabelById } from "@/lib/client/campus";

const POLL_MS = 20_000;
const PATH = "/staff";

export function StaffView() {
  return (
    <OpsFrame
      area="staff"
      defaultRole="staff"
      demoRoles={["staff", "vendor", "ambassador", "admin", "student"]}
      allowedRoles={["staff", "admin"]}
      title="Hub pickup"
      description="Check each student's pickup code before handing over a bag. Codes are never shown here; the student reads theirs out."
      path={PATH}
    >
      {(ops) => <StaffBody adapter={ops.adapter} sourceKey={ops.key} simulated={ops.simulated} />}
    </OpsFrame>
  );
}

function StaffBody({ adapter, sourceKey, simulated }: { adapter: OpsAdapter; sourceKey: string; simulated: boolean }) {
  const hubs = useLoad(`hubs:${sourceKey}`, () => adapter.staff.hubs());
  const [chosen, setChosen] = useState<string | null>(null);

  if (hubs.load.status === "loading") {
    return <div aria-busy="true" aria-label="Loading hubs" className="h-24 rounded-2xl bg-surface motion-safe:animate-pulse" />;
  }
  if (hubs.load.status === "error") return <LoadFailure error={hubs.load.error} path={PATH} onRetry={hubs.reload} what="your hubs" />;
  const list = hubs.load.data.hubs;
  if (list.length === 0) {
    return <StatePanel title="No hubs assigned to you" body="Ask a campus admin to assign you to a pickup hub." />;
  }
  const hub = list.find((h) => h.id === chosen) ?? list[0];
  return (
    <div className="space-y-6">
      <HubSelector hubs={list} value={hub.id} onChange={setChosen} />
      <HubBags key={hub.id} adapter={adapter} hub={hub} sourceKey={sourceKey} simulated={simulated} />
    </div>
  );
}

function HubSelector({ hubs, value, onChange }: { hubs: StaffHub[]; value: string; onChange: (id: string) => void }) {
  return (
    <div className="max-w-sm">
      <label htmlFor="staff-hub" className="text-sm font-medium">
        Your hub
      </label>
      <select id="staff-hub" value={value} onChange={(e) => onChange(e.target.value)} className={`${fieldClass} mt-1`}>
        {hubs.map((h) => (
          <option key={h.id} value={h.id}>
            {h.name} · {h.campusName}
          </option>
        ))}
      </select>
    </div>
  );
}

type Tab = "incoming" | "ready";

const BAG_KINDS = ["bags"] as const;

function HubBags({ adapter, hub, sourceKey, simulated }: { adapter: OpsAdapter; hub: StaffHub; sourceKey: string; simulated: boolean }) {
  const { load, reload, set } = useLoad(`bags:${sourceKey}:${hub.id}`, () => adapter.staff.bags(hub.id));
  useInvalidation(simulated ? null : `staff:${hub.id}`, BAG_KINDS, reload);
  const [tab, setTab] = useState<Tab>("ready");
  const [announce, setAnnounce] = useState("");
  const id = useId();

  // Poll while visible so new arrivals appear without a manual refresh.
  useEffect(() => {
    const timer = window.setInterval(() => {
      if (document.visibilityState === "visible") reload();
    }, POLL_MS);
    return () => window.clearInterval(timer);
  }, [reload]);

  const replace = (bag: Bag) => set((d) => ({ ...d, items: d.items.map((b) => (b.id === bag.id ? bag : b)) }));

  if (load.status === "loading") {
    return (
      <div aria-busy="true" aria-label="Loading bags" className="space-y-3 motion-safe:animate-pulse">
        {Array.from({ length: 3 }, (_, i) => (
          <div key={i} className="h-28 rounded-2xl bg-surface" />
        ))}
      </div>
    );
  }
  if (load.status === "error") return <LoadFailure error={load.error} path={PATH} onRetry={reload} what="bags" />;

  const bags = load.data.items;
  const incoming = bags.filter((b) => b.status === "incoming");
  const active = bags.filter((b) => b.status === "ready" || b.status === "locked");
  const collected = bags.filter((b) => b.status === "collected");
  const tabs: { id: Tab; label: string; count: number }[] = [
    { id: "incoming", label: "Incoming", count: incoming.length },
    { id: "ready", label: "Ready", count: active.length },
  ];

  return (
    <section aria-labelledby={`${id}-hub`}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 id={`${id}-hub`} className="text-xl font-semibold tracking-tight">
          {hubLabelById(hub.id)}
        </h2>
        <button type="button" onClick={reload} className={buttonClass.secondary}>
          <RefreshCw aria-hidden="true" className={`size-4 ${load.refreshing ? "motion-safe:animate-spin" : ""}`} />
          Refresh
        </button>
      </div>
      {load.stale ? (
        <p role="status" className="mt-2 text-sm text-warning">
          Couldn&apos;t refresh. Showing the last-known bags.
        </p>
      ) : null}
      <p role="status" aria-live="polite" className="sr-only">
        {announce}
      </p>

      <div role="tablist" aria-label="Bags" className="mt-4 inline-flex rounded-xl bg-surface p-1">
        {tabs.map((t) => (
          <button
            key={t.id}
            id={`${id}-tab-${t.id}`}
            role="tab"
            type="button"
            aria-selected={tab === t.id}
            aria-controls={`${id}-panel-${t.id}`}
            onClick={() => setTab(t.id)}
            className={`h-11 rounded-lg px-4 text-[15px] font-medium ${
              tab === t.id ? "bg-raised text-foreground shadow-sm" : "text-secondary hover:text-foreground"
            }`}
          >
            {t.label} ({t.count})
          </button>
        ))}
      </div>

      <div role="tabpanel" id={`${id}-panel-${tab}`} aria-labelledby={`${id}-tab-${tab}`} className="mt-4">
        {tab === "incoming" ? (
          incoming.length === 0 ? (
            <StatePanel title="Nothing on the way" body="Bags heading to this hub appear here before they arrive." />
          ) : (
            <ul className="grid gap-3 md:grid-cols-2">
              {incoming.map((bag) => (
                <li key={bag.id} className="rounded-2xl border border-border p-4">
                  <BagHeading bag={bag} />
                  <p className="mt-2 flex items-center gap-2 text-[15px] text-secondary">
                    <Truck aria-hidden="true" className="size-4" />
                    On the way{bag.eta ? `, ${bag.eta} (estimate)` : ""}. Codes can be checked once it arrives.
                  </p>
                </li>
              ))}
            </ul>
          )
        ) : active.length === 0 && collected.length === 0 ? (
          <StatePanel title="No bags waiting" body="Bags that reach this hub appear here for pickup." />
        ) : (
          <>
            {active.length === 0 ? (
              <p className="text-[15px] text-secondary">Every bag at this hub has been collected.</p>
            ) : (
              <ul className="grid gap-3 md:grid-cols-2">
                {active.map((bag) => (
                  <li key={bag.id}>
                    <BagCard
                      bag={bag}
                      adapter={adapter}
                      simulated={simulated}
                      onBag={replace}
                      onAnnounce={setAnnounce}
                      onRefresh={reload}
                    />
                  </li>
                ))}
              </ul>
            )}
            {collected.length > 0 ? (
              <details className="mt-6">
                <summary className="inline-flex h-11 cursor-pointer items-center text-[15px] font-medium">
                  Collected ({collected.length})
                </summary>
                <ul className="mt-2 divide-y divide-border rounded-2xl border border-border">
                  {collected.map((bag) => (
                    <li key={bag.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 text-[15px]">
                      <span>
                        <span className="font-semibold">{bag.orderRef}</span> · {bag.restaurant}
                      </span>
                      <span className="inline-flex items-center gap-1 text-success">
                        <CheckCircle2 aria-hidden="true" className="size-4" /> Collected
                      </span>
                    </li>
                  ))}
                </ul>
              </details>
            ) : null}
          </>
        )}
      </div>
    </section>
  );
}

function BagHeading({ bag }: { bag: Bag }) {
  return (
    <div className="flex flex-wrap items-start justify-between gap-2">
      <div>
        <h3 className="text-lg font-semibold tracking-tight">{bag.orderRef}</h3>
        <p className="text-[15px] text-secondary">
          {bag.restaurant} · {bag.itemCount} {bag.itemCount === 1 ? "item" : "items"}
          {bag.kind === "reservation" ? " · Zero-Wait reservation" : ""}
        </p>
      </div>
      <div className="flex flex-wrap gap-1.5">
        {bag.alternateFrom ? (
          <span className="rounded-md border border-border-strong px-1.5 py-0.5 text-xs font-medium">
            Alternate pickup · moved from {bag.alternateFrom}
          </span>
        ) : null}
        {bag.assistance ? (
          <span className="rounded-md border border-border-strong px-1.5 py-0.5 text-xs font-medium">
            {bag.assistance === "step_free" ? "Step-free handoff requested" : "Staff handoff requested"}
          </span>
        ) : null}
      </div>
    </div>
  );
}

type CardProps = {
  bag: Bag;
  adapter: OpsAdapter;
  simulated: boolean;
  onBag: (bag: Bag) => void;
  onAnnounce: (text: string) => void;
  onRefresh: () => void;
};

function BagCard({ bag, adapter, simulated, onBag, onAnnounce, onRefresh }: CardProps) {
  const [code, setCode] = useState("");
  /** The code passed its expiry; staff recovery issues the student a new one. */
  const [expired, setExpired] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [recovering, setRecovering] = useState(false);
  const [confirmCollect, setConfirmCollect] = useState(false);
  const [collectError, setCollectError] = useState<string | null>(null);
  const guard = useRef(false);
  const { idFor, done } = useRequestIds();
  const inputId = `code-${bag.id}`;

  async function verify() {
    if (guard.current) return;
    if (!/^\d{4}$/.test(code)) {
      setFeedback("Enter the 4-digit code the student reads out.");
      return;
    }
    guard.current = true;
    setBusy(true);
    setFeedback(null);
    const key = `verify:${bag.id}:${bag.attemptsLeft}:${code}`;
    try {
      // 200 for every outcome; each branch carries the authoritative bag.
      const result = await adapter.staff.verify(bag.id, { code, requestId: idFor(key) });
      done(key);
      setCode("");
      onBag(result.bag);
      if (result.ok) {
        onAnnounce(`${bag.orderRef} verified. Hand it over and mark it collected.`);
      } else if (result.code === "locked") {
        onAnnounce(`${bag.orderRef} is locked.`);
      } else if (result.code === "expired") {
        setExpired(true);
        onAnnounce(`${bag.orderRef}: the code has expired.`);
      } else {
        const left = result.attemptsLeft;
        setFeedback(`Wrong code. ${left} ${left === 1 ? "attempt" : "attempts"} left before this bag locks.`);
      }
    } catch (e) {
      if (e instanceof ApiError && e.status === 409) onRefresh();
      setFeedback(mutationMessage(e));
    } finally {
      guard.current = false;
      setBusy(false);
    }
  }

  async function collect() {
    if (guard.current) return;
    guard.current = true;
    setBusy(true);
    setCollectError(null);
    const key = `collect:${bag.id}`;
    try {
      const next = await adapter.staff.collect(bag.id, { requestId: idFor(key) });
      done(key);
      setConfirmCollect(false);
      onBag(next);
      onAnnounce(`${bag.orderRef} collected.`);
    } catch (e) {
      if (e instanceof ApiError && e.code === "already_collected") {
        setConfirmCollect(false);
        onBag({ ...bag, status: "collected" });
        onAnnounce(`${bag.orderRef} was already collected.`);
      } else {
        setCollectError(mutationMessage(e));
      }
    } finally {
      guard.current = false;
      setBusy(false);
    }
  }

  return (
    <article aria-labelledby={`${bag.id}-title`} className="h-full rounded-2xl border border-border p-4">
      <span id={`${bag.id}-title`} className="sr-only">
        Bag {bag.orderRef}
      </span>
      <BagHeading bag={bag} />

      {bag.status === "ready" && expired ? (
        <div className="mt-3 rounded-xl border border-warning/40 p-3">
          <p className="text-[15px] font-medium text-warning">This pickup code has expired</p>
          <p className="mt-1 text-sm text-secondary">
            Check the student&apos;s college ID, then recover the bag. The student gets a new code in their order.
          </p>
          <button type="button" onClick={() => setRecovering(true)} className={`${buttonClass.secondary} mt-3`}>
            Recover with ID check
          </button>
        </div>
      ) : bag.status === "locked" ? (
        <div className="mt-3 rounded-xl border border-error/40 p-3">
          <p className="flex items-center gap-2 text-[15px] font-medium text-error">
            <Lock aria-hidden="true" className="size-4" />
            Locked after {MAX_ATTEMPTS} wrong codes
          </p>
          <p className="mt-1 text-sm text-secondary">Check the student&apos;s college ID against the order before recovering it.</p>
          <button type="button" onClick={() => setRecovering(true)} className={`${buttonClass.secondary} mt-3`}>
            Recover with ID check
          </button>
        </div>
      ) : bag.verified ? (
        <div className="mt-3">
          <p className="flex items-center gap-2 text-[15px] font-medium text-success">
            <CheckCircle2 aria-hidden="true" className="size-4" />
            Code verified
          </p>
          <button type="button" onClick={() => setConfirmCollect(true)} className={`${buttonClass.primary} mt-3`}>
            <PackageCheck aria-hidden="true" className="size-4" />
            Mark collected
          </button>
        </div>
      ) : (
        <form
          className="mt-3"
          onSubmit={(e) => {
            e.preventDefault();
            void verify();
          }}
        >
          <label htmlFor={inputId} className="text-sm font-medium">
            Pickup code for {bag.orderRef}
          </label>
          <div className="mt-1 flex gap-2">
            <input
              id={inputId}
              type="text"
              inputMode="numeric"
              pattern="[0-9]*"
              autoComplete="off"
              maxLength={4}
              value={code}
              aria-invalid={feedback ? true : undefined}
              aria-describedby={`${inputId}-help`}
              onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, 4))}
              className={`${fieldClass} w-32 font-mono tracking-[0.3em]`}
            />
            <button type="submit" disabled={busy} className={buttonClass.primary}>
              {busy ? "Checking…" : "Verify"}
            </button>
          </div>
          <p id={`${inputId}-help`} className="mt-1 text-sm text-secondary">
            {bag.attemptsLeft} of {MAX_ATTEMPTS} attempts left.
          </p>
          {feedback ? (
            <p role="alert" className="mt-1 text-[15px] text-error">
              {feedback}
            </p>
          ) : null}
        </form>
      )}

      {simulated && adapter.demoHandoffCode && bag.status !== "collected" ? (
        <DemoHandoff code={adapter.demoHandoffCode(bag.id)} orderRef={bag.orderRef} />
      ) : null}

      <RecoveryDialog
        open={recovering}
        bag={bag}
        adapter={adapter}
        onClose={() => setRecovering(false)}
        onRecovered={(next) => {
          setRecovering(false);
          setFeedback(null);
          setExpired(false);
          onBag(next);
          onAnnounce(`${bag.orderRef} recovered. The student has a new code and ${MAX_ATTEMPTS} attempts.`);
        }}
      />
      <ConfirmDialog
        open={confirmCollect}
        title={`Mark ${bag.orderRef} collected?`}
        description="Only after the bag is in the student's hands. This completes the order and can't be undone here."
        confirmLabel="Mark collected"
        busy={busy}
        error={collectError}
        onCancel={() => setConfirmCollect(false)}
        onConfirm={() => void collect()}
      />
    </article>
  );
}

/** Browser demo only: stands in for the student reading their code aloud. */
function DemoHandoff({ code, orderRef }: { code: string | null; orderRef: string }) {
  // The code enters the page only while this is open.
  const [open, setOpen] = useState(false);
  return (
    <details className="mt-3 rounded-xl border border-dashed border-border-strong px-3" onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary className="flex h-11 cursor-pointer items-center gap-2 text-sm font-medium">
        <DemoBadge label="Demo handoff" />
        What the simulated student says
      </summary>
      {open ? (
        <p className="pb-3 text-sm text-secondary">
          For {orderRef}, the simulated student reads out{" "}
          <span className="font-mono font-semibold text-foreground">{code ?? "—"}</span>. Real codes never appear on staff screens.
        </p>
      ) : null}
    </details>
  );
}

function RecoveryDialog({
  open,
  bag,
  adapter,
  onClose,
  onRecovered,
}: {
  open: boolean;
  bag: Bag;
  adapter: OpsAdapter;
  onClose: () => void;
  onRecovered: (bag: Bag) => void;
}) {
  const [reason, setReason] = useState("");
  const [idChecked, setIdChecked] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const guard = useRef(false);
  const { idFor, done } = useRequestIds();

  async function recover() {
    if (guard.current) return;
    if (!idChecked) {
      setError("Confirm you checked the student's college ID.");
      return;
    }
    if (reason.trim().length < 10) {
      setError("Give a reason of at least 10 characters.");
      return;
    }
    guard.current = true;
    setBusy(true);
    setError(null);
    const key = `recover:${bag.id}:${reason.trim()}`;
    try {
      // The ID check is a required on-screen confirmation; the contract body carries only the reason.
      const next = await adapter.staff.recover(bag.id, { reason: reason.trim(), requestId: idFor(key) });
      done(key);
      setReason("");
      setIdChecked(false);
      onRecovered(next);
    } catch (e) {
      setError(mutationMessage(e));
    } finally {
      guard.current = false;
      setBusy(false);
    }
  }

  return (
    <OpsDialog
      open={open}
      title={`Recover ${bag.orderRef}`}
      description="Use this only when the student is in front of you. Recovery issues the student a new code, resets the attempts and is recorded for review."
      onClose={onClose}
      footer={
        <>
          <button type="button" onClick={onClose} className={buttonClass.secondary}>
            Cancel
          </button>
          <button type="submit" form={`recover-${bag.id}`} disabled={busy} className={buttonClass.primary}>
            {busy ? "Saving…" : "Unlock bag"}
          </button>
        </>
      }
    >
      <form
        id={`recover-${bag.id}`}
        onSubmit={(e) => {
          e.preventDefault();
          void recover();
        }}
        className="space-y-4"
      >
        <label className="flex min-h-11 items-start gap-3 text-[15px]">
          <input type="checkbox" checked={idChecked} onChange={(e) => setIdChecked(e.target.checked)} className="mt-0.5 size-5" />
          I checked the student&apos;s college ID and it matches this order.
        </label>
        <div>
          <label htmlFor={`reason-${bag.id}`} className="text-sm font-medium">
            Reason
          </label>
          <textarea
            id={`reason-${bag.id}`}
            rows={3}
            maxLength={300}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            aria-describedby={`reason-${bag.id}-hint`}
            className="mt-1 w-full rounded-xl border border-border-strong bg-background px-3 py-2 text-[15px] focus:border-foreground"
          />
          <p id={`reason-${bag.id}-hint`} className="mt-1 text-sm text-secondary">
            For example, &ldquo;Student mistyped an old code.&rdquo; Don&apos;t include the code or ID number.
          </p>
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
