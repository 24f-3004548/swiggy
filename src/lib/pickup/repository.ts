import { callRpc } from "@/lib/operations/rpc";
import type { QuadSupabaseClient } from "@/lib/supabase/server";
import type { Bag, BagCollect, BagRecover, BagVerify, StaffHub, VerifyResult } from "./types";

/**
 * Hub staff pickup access. Hub scope and roles are enforced by the database;
 * bags outside the viewer's hubs look nonexistent. Responses never carry a
 * pickup code or student identity, and codes are never logged here.
 */

export const listStaffHubs = (supabase: QuadSupabaseClient) =>
  callRpc<{ hubs: StaffHub[] }>(supabase, "staff_hubs", {});

export const listStaffBags = (supabase: QuadSupabaseClient, hubId: string) =>
  callRpc<{ items: Bag[]; serverTime: string }>(supabase, "staff_bags", { p_hub_id: hubId });

/** Every verification outcome is a 200 result so attempt counts persist. */
export const verifyBag = (supabase: QuadSupabaseClient, bagId: string, body: BagVerify) =>
  callRpc<VerifyResult>(supabase, "staff_verify", {
    p_bag_id: bagId,
    p_code: body.code,
    p_request_id: body.requestId,
  });

export const recoverBag = (supabase: QuadSupabaseClient, bagId: string, body: BagRecover) =>
  callRpc<Bag>(supabase, "staff_recover", {
    p_bag_id: bagId,
    p_reason: body.reason,
    p_request_id: body.requestId,
  });

export const collectStaffBag = (supabase: QuadSupabaseClient, bagId: string, body: BagCollect) =>
  callRpc<Bag>(supabase, "staff_collect", { p_bag_id: bagId, p_request_id: body.requestId });
