import { callRpc } from "@/lib/operations/rpc";
import type { QuadSupabaseClient } from "@/lib/supabase/server";
import type {
  BatchStatusUpdate,
  BatchUnavailable,
  MenuAvailability,
  UnavailableResult,
  VendorBatch,
  VendorDemand,
  VendorMenuItem,
  VendorOverview,
} from "./types";

/**
 * Vendor operations. Restaurant scope comes from server-side role
 * assignments; a null restaurant selects the vendor's default. Responses are
 * consolidated batches only: no student names, codes or payments.
 */

type Scope = string | null;

export const getVendorOverview = (supabase: QuadSupabaseClient, restaurantId: Scope) =>
  callRpc<VendorOverview>(supabase, "vendor_overview", { p_restaurant_id: restaurantId });

export const getVendorMenu = (supabase: QuadSupabaseClient, restaurantId: Scope) =>
  callRpc<{ items: VendorMenuItem[] }>(supabase, "vendor_menu", { p_restaurant_id: restaurantId });

export const setMenuAvailability = (supabase: QuadSupabaseClient, itemId: string, body: MenuAvailability) =>
  callRpc<VendorMenuItem>(supabase, "vendor_set_availability", {
    p_item_id: itemId,
    p_available: body.available,
    p_version: body.version,
    p_request_id: body.requestId,
  });

export const getVendorOrders = (supabase: QuadSupabaseClient, restaurantId: Scope) =>
  callRpc<{ batches: VendorBatch[]; serverTime: string }>(supabase, "vendor_orders", {
    p_restaurant_id: restaurantId,
  });

export const setBatchStatus = (supabase: QuadSupabaseClient, batchId: string, body: BatchStatusUpdate) =>
  callRpc<VendorBatch>(supabase, "vendor_set_batch_status", {
    p_batch_id: batchId,
    p_status: body.status,
    p_version: body.version,
    p_request_id: body.requestId,
  });

export const markBatchItemUnavailable = (supabase: QuadSupabaseClient, batchId: string, body: BatchUnavailable) =>
  callRpc<UnavailableResult>(supabase, "vendor_mark_unavailable", {
    p_batch_id: batchId,
    p_item_id: body.itemId,
    p_version: body.version,
    p_request_id: body.requestId,
  });

export const getVendorDemand = (supabase: QuadSupabaseClient, restaurantId: Scope) =>
  callRpc<VendorDemand>(supabase, "vendor_demand", { p_restaurant_id: restaurantId });
