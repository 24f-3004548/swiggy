import { callRpc } from "@/lib/operations/rpc";
import type { QuadSupabaseClient } from "@/lib/supabase/server";
import type { CircleDetail, CircleList } from "./types";

/** Account-mode Food Circles access. Identity comes from auth.uid(). */

export type CircleAction = "join" | "leave" | "hide" | "show";

export function listCircles(supabase: QuadSupabaseClient, hubId: string) {
  return callRpc<CircleList>(supabase, "list_circles", { p_hub_id: hubId });
}

export function getCircle(supabase: QuadSupabaseClient, circleId: string, hubId: string) {
  return callRpc<CircleDetail>(supabase, "get_circle", { p_circle_id: circleId, p_hub_id: hubId });
}

export function circleAction(
  supabase: QuadSupabaseClient,
  circleId: string,
  hubId: string,
  action: CircleAction,
  requestId: string,
) {
  return callRpc<CircleDetail>(supabase, "circle_action", {
    p_circle_id: circleId,
    p_hub_id: hubId,
    p_action: action,
    p_request_id: requestId,
  });
}
