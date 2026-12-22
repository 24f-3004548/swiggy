import { callRpc } from "@/lib/operations/rpc";
import type { QuadSupabaseClient } from "@/lib/supabase/server";
import type {
  BlockCreate,
  BlockList,
  DineChange,
  DineEventList,
  DineEventResult,
  ReportCreate,
  ReportReceipt,
  SocialSettings,
  SocialSettingsPatch,
} from "./types";

/**
 * Account-mode social safety and DineTogether access. Identity comes from
 * auth.uid() inside each security-definer function; arguments never carry it.
 */

const SETTING_KEYS = ["enabled", "discoverable", "openSeatVisible", "showInCircles"] as const;

export function getSocialSettings(supabase: QuadSupabaseClient) {
  return callRpc<SocialSettings>(supabase, "get_social_settings", {});
}

export function updateSocialSettings(supabase: QuadSupabaseClient, body: SocialSettingsPatch) {
  const patch: Partial<Record<(typeof SETTING_KEYS)[number], boolean>> = {};
  for (const key of SETTING_KEYS) {
    if (body[key] !== undefined) patch[key] = body[key];
  }
  return callRpc<SocialSettings>(supabase, "update_social_settings", {
    p_patch: patch,
    p_version: body.version,
    p_request_id: body.requestId,
  });
}

export function listBlocks(supabase: QuadSupabaseClient) {
  return callRpc<BlockList>(supabase, "list_blocks", {});
}

export function blockPerson(supabase: QuadSupabaseClient, body: BlockCreate) {
  return callRpc<BlockList>(supabase, "block_person", {
    p_social_id: body.socialId,
    p_request_id: body.requestId,
  });
}

export function unblockPerson(supabase: QuadSupabaseClient, socialId: string) {
  return callRpc<BlockList>(supabase, "unblock_person", { p_social_id: socialId });
}

export function createReport(supabase: QuadSupabaseClient, body: ReportCreate) {
  return callRpc<ReportReceipt>(supabase, "create_report", {
    p_target_type: body.targetType,
    p_target_id: body.targetId,
    p_category: body.category,
    p_details: body.details,
    p_request_id: body.requestId,
  });
}

export function listDiningEvents(supabase: QuadSupabaseClient, hubId: string) {
  return callRpc<DineEventList>(supabase, "list_dining_events", { p_hub_id: hubId });
}

export function getDiningEvent(supabase: QuadSupabaseClient, eventId: string) {
  return callRpc<DineEventResult>(supabase, "get_dining_event", { p_event_id: eventId });
}

export function changeDiningEvent(
  supabase: QuadSupabaseClient,
  action: "join" | "leave",
  eventId: string,
  body: DineChange,
) {
  return callRpc<DineEventResult>(supabase, action === "join" ? "join_dining_event" : "leave_dining_event", {
    p_event_id: eventId,
    p_request_id: body.requestId,
  });
}
