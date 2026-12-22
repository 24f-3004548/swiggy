import type { CapacityDelay, CapacityRow } from "@/lib/operations/types";
import { callRpc } from "@/lib/operations/rpc";
import type { QuadSupabaseClient } from "@/lib/supabase/server";
import type { SlotQuery } from "./schemas";
import type {
  Reservation,
  ReservationChange,
  ReservationCreate,
  ReservationList,
  ReservationResponse,
  ReserveConflictCode,
  Slot,
  SlotList,
} from "./types";

/**
 * Account-mode Zero-Wait access. Capacity, prices and totals are computed by
 * the database; identity comes from auth.uid().
 */

type ReservationEnvelope = { reservation: Reservation; serverTime: string };

export type ReserveResult =
  | { reservation: Reservation }
  | { outcome: ReserveConflictCode; alternatives: Slot[] };

export const RESERVE_CONFLICT_MESSAGES: Record<ReserveConflictCode, string> = {
  slot_full: "That window just filled up. Choose another time.",
  slot_expired: "That window has closed. Choose a later time.",
};

export function listSlots(supabase: QuadSupabaseClient, query: SlotQuery) {
  return callRpc<SlotList>(supabase, "list_slots", {
    p_hub_id: query.hubId,
    p_restaurant_id: query.restaurantId,
    p_date: query.date,
  });
}

export async function reserveWindow(supabase: QuadSupabaseClient, body: ReservationCreate): Promise<ReserveResult> {
  const data = await callRpc<ReservationEnvelope | { outcome: ReserveConflictCode; alternatives: Slot[] }>(
    supabase,
    "reserve_window",
    {
      p_window_id: body.slotId,
      p_hub_id: body.hubId,
      p_restaurant_id: body.restaurantId,
      p_lines: body.lines,
      p_request_id: body.requestId,
    },
  );
  if ("outcome" in data) return { outcome: data.outcome, alternatives: data.alternatives ?? [] };
  return { reservation: data.reservation };
}

export function listReservations(supabase: QuadSupabaseClient) {
  return callRpc<ReservationList>(supabase, "list_reservations", {});
}

export async function getReservation(supabase: QuadSupabaseClient, reservationId: string): Promise<Reservation> {
  const data = await callRpc<ReservationEnvelope>(supabase, "get_reservation", { p_reservation_id: reservationId });
  return data.reservation;
}

export async function cancelReservation(
  supabase: QuadSupabaseClient,
  reservationId: string,
  body: ReservationChange,
): Promise<Reservation> {
  const data = await callRpc<ReservationEnvelope>(supabase, "cancel_reservation", {
    p_reservation_id: reservationId,
    p_version: body.version,
    p_request_id: body.requestId,
  });
  return data.reservation;
}

export async function respondReservation(
  supabase: QuadSupabaseClient,
  reservationId: string,
  body: ReservationResponse,
): Promise<Reservation> {
  const data = await callRpc<ReservationEnvelope>(supabase, "respond_reservation", {
    p_reservation_id: reservationId,
    p_accept: body.accept,
    p_version: body.version,
    p_request_id: body.requestId,
  });
  return data.reservation;
}

export function delayWindow(supabase: QuadSupabaseClient, windowId: string, body: CapacityDelay) {
  return callRpc<CapacityRow>(supabase, "delay_window", {
    p_window_id: windowId,
    p_minutes: body.minutes,
    p_reason: body.reason,
    p_version: body.version,
    p_request_id: body.requestId,
  });
}
