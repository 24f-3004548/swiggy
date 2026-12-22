"use client";

import { useRef, useState } from "react";
import { OpsDialog, buttonClass, fieldClass } from "@/components/ops/ops-dialog";
import { isStale, mutationMessage } from "@/components/ops/ops-frame";
import { useRequestIds } from "@/components/ops/use-ops";
import type { OpsAdapter } from "@/lib/client/ops-api";
import type { CapacityRow } from "@/lib/client/ops-types";

type Target = Pick<CapacityRow, "id" | "version" | "window" | "hubName" | "restaurantName">;

/**
 * Reports a preparation delay for one Zero-Wait window. The server delays each
 * reservation and offers students alternatives; nobody is moved silently.
 */
export function DelayDialog({
  adapter,
  row,
  onClose,
  onSaved,
}: {
  adapter: OpsAdapter;
  row: Target;
  onClose: () => void;
  onSaved: (row: CapacityRow) => void;
}) {
  const [minutes, setMinutes] = useState(15);
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const guard = useRef(false);
  const { idFor, done } = useRequestIds();

  async function submit() {
    if (guard.current) return;
    if (!Number.isInteger(minutes) || minutes < 5 || minutes > 120) {
      setError("Enter a delay of 5 to 120 minutes.");
      return;
    }
    if (reason.trim().length < 5) {
      setError("Give a short reason students will see.");
      return;
    }
    guard.current = true;
    setBusy(true);
    setError(null);
    const key = `delay:${row.id}:${row.version}:${minutes}:${reason.trim()}`;
    try {
      const saved = await adapter.admin.delay(row.id, { minutes, reason: reason.trim(), version: row.version, requestId: idFor(key) });
      done(key);
      onSaved(saved);
    } catch (e) {
      setError(isStale(e) ? "This window changed since you opened it. Close and review the latest." : mutationMessage(e));
    } finally {
      guard.current = false;
      setBusy(false);
    }
  }

  return (
    <OpsDialog
      open
      title={`Report a delay for ${row.window}`}
      description={`${row.restaurantName} at ${row.hubName}. Students with reservations see the revised estimate and can choose another window or cancel. Times stay estimates.`}
      onClose={onClose}
      footer={
        <>
          <button type="button" onClick={onClose} className={buttonClass.secondary}>
            Cancel
          </button>
          <button type="submit" form={`delay-${row.id}`} disabled={busy} className={buttonClass.danger}>
            {busy ? "Saving…" : "Report delay"}
          </button>
        </>
      }
    >
      <form
        id={`delay-${row.id}`}
        onSubmit={(e) => {
          e.preventDefault();
          void submit();
        }}
        className="space-y-4"
      >
        <div>
          <label htmlFor={`delay-minutes-${row.id}`} className="text-sm font-medium">
            Delay in minutes
          </label>
          <input
            id={`delay-minutes-${row.id}`}
            type="number"
            inputMode="numeric"
            min={5}
            max={120}
            step={5}
            value={minutes}
            onChange={(e) => setMinutes(Math.round(Number(e.target.value) || 0))}
            className={`${fieldClass} mt-1 w-32`}
          />
        </div>
        <div>
          <label htmlFor={`delay-reason-${row.id}`} className="text-sm font-medium">
            Reason students will see
          </label>
          <input
            id={`delay-reason-${row.id}`}
            maxLength={140}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            className={`${fieldClass} mt-1`}
          />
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
