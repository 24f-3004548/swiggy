import { callRpc } from "@/lib/operations/rpc";
import type { QuadSupabaseClient } from "@/lib/supabase/server";
import { routinePatch } from "./schemas";
import type { NotificationList, Routine, RoutineCreate, RoutineList, RoutineSkip, RoutineUpdate } from "./types";

/**
 * Account-mode routine and notification access. A routine never places an
 * order; identity comes from auth.uid().
 */

export function listRoutines(supabase: QuadSupabaseClient) {
  return callRpc<RoutineList>(supabase, "list_routines", {});
}

export function createRoutine(supabase: QuadSupabaseClient, body: RoutineCreate) {
  return callRpc<Routine>(supabase, "create_routine", {
    p_name: body.name,
    p_preset: body.preset,
    p_weekdays: body.weekdays,
    p_time: body.time,
    p_restaurant_id: body.restaurantId,
    p_hub_id: body.hubId,
    p_reminders: body.reminders ?? null,
    p_request_id: body.requestId,
  });
}

export function updateRoutine(supabase: QuadSupabaseClient, routineId: string, body: RoutineUpdate) {
  return callRpc<Routine>(supabase, "update_routine", {
    p_routine_id: routineId,
    p_patch: routinePatch(body),
    p_version: body.version,
    p_request_id: body.requestId,
  });
}

export async function cancelRoutine(supabase: QuadSupabaseClient, routineId: string): Promise<void> {
  await callRpc<null>(supabase, "cancel_routine", { p_routine_id: routineId });
}

export function skipRoutine(supabase: QuadSupabaseClient, routineId: string, body: RoutineSkip) {
  return callRpc<Routine>(supabase, "skip_routine", {
    p_routine_id: routineId,
    p_date: body.date,
    p_skip: body.skip ?? true,
    p_version: body.version,
    p_request_id: body.requestId,
  });
}

export function listNotifications(supabase: QuadSupabaseClient) {
  return callRpc<NotificationList>(supabase, "list_notifications", {});
}

export async function readNotification(supabase: QuadSupabaseClient, notificationId: string): Promise<void> {
  await callRpc<null>(supabase, "read_notification", { p_notification_id: notificationId });
}
