import { callRpc } from "@/lib/operations/rpc";
import type { QuadSupabaseClient } from "@/lib/supabase/server";
import type { ReportStatus } from "@/lib/social/types";
import type { ModerationAction, ModerationReport, ModerationReportList, ModerationUpdate } from "./types";

/**
 * Moderator review access. The database checks the caller's campus
 * assignment and returns 403/404 for reports outside it.
 */

export function listReports(supabase: QuadSupabaseClient, status: ReportStatus | null, page: number) {
  return callRpc<ModerationReportList>(supabase, "list_reports", { p_status: status, p_page: page });
}

export function getReport(supabase: QuadSupabaseClient, reportId: string) {
  return callRpc<ModerationReport>(supabase, "get_report", { p_report_id: reportId });
}

export function updateReport(supabase: QuadSupabaseClient, reportId: string, body: ModerationUpdate) {
  return callRpc<ModerationReport>(supabase, "update_report", {
    p_report_id: reportId,
    p_status: body.status,
    p_note: body.resolutionNote,
    p_version: body.version,
    p_request_id: body.requestId,
  });
}

export async function takeModerationAction(supabase: QuadSupabaseClient, body: ModerationAction) {
  await callRpc<null>(supabase, "moderation_action", {
    p_report_id: body.reportId,
    p_action: body.action,
    p_note: body.note,
    p_request_id: body.requestId,
  });
}
