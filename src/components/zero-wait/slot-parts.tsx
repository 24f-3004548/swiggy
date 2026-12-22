import { CircleCheck, CircleSlash, Clock, Hourglass, TriangleAlert } from "lucide-react";
import type { ReservationStatus, Slot, SlotStatus } from "@/lib/client/zero-wait-types";
import { formatCampusRange } from "@/lib/client/zero-wait-api";

const SLOT_COPY: Record<SlotStatus, { label: string; tone: string; Icon: typeof Clock }> = {
  open: { label: "Available", tone: "text-success", Icon: CircleCheck },
  limited: { label: "Few left", tone: "text-warning", Icon: Hourglass },
  full: { label: "Full", tone: "text-secondary", Icon: CircleSlash },
  expired: { label: "Expired", tone: "text-secondary", Icon: Clock },
};

export const SLOT_STATUS_LABEL: Record<SlotStatus, string> = {
  open: SLOT_COPY.open.label,
  limited: SLOT_COPY.limited.label,
  full: SLOT_COPY.full.label,
  expired: SLOT_COPY.expired.label,
};

/** Capacity in words and an icon, never color alone. */
export function SlotStatusTag({ status }: { status: SlotStatus }) {
  const { label, tone, Icon } = SLOT_COPY[status];
  return (
    <span className={`inline-flex items-center gap-1 text-sm font-medium ${tone}`}>
      <Icon aria-hidden="true" className="size-4" />
      {label}
    </span>
  );
}

export function slotWindow(slot: Slot) {
  return formatCampusRange(slot.startsAt, slot.endsAt);
}

export function slotArrival(slot: Slot) {
  return formatCampusRange(slot.estimatedArrival.from, slot.estimatedArrival.to);
}

export const RESERVATION_COPY: Record<ReservationStatus, string> = {
  reserved: "Window reserved",
  preparing: "Being prepared",
  delayed: "Running late",
  ready: "Estimated at the hub",
  collected: "Collected",
  cancelled: "Cancelled",
};

export function ReservationStatusTag({ status }: { status: ReservationStatus }) {
  const Icon =
    status === "delayed" ? TriangleAlert : status === "cancelled" ? CircleSlash : status === "reserved" ? Clock : CircleCheck;
  const tone = status === "delayed" ? "text-warning" : status === "cancelled" ? "text-secondary" : "text-foreground";
  return (
    <span className={`inline-flex items-center gap-1 text-sm font-medium ${tone}`}>
      <Icon aria-hidden="true" className="size-4" />
      {RESERVATION_COPY[status]}
    </span>
  );
}
