import type { QuadSupabaseClient } from "@/lib/supabase/server";
import { callRpc } from "./rpc";
import type { ParsedPatch } from "./schemas";
import type {
  AdminEntity,
  AdminRowMap,
  AmbassadorMetrics,
  AuditRow,
  EscalationCreate,
  FeedbackCreate,
  FeeRuleCreate,
  FeeRuleRow,
  IncidentCreate,
  IncidentRow,
  ListQuery,
  Onboarding,
  OnboardingTask,
  Page,
  TaskUpdate,
} from "./types";

/**
 * Thin wrappers over the campus administration and ambassador database
 * functions (supabase/migrations/*_campus_administration.sql). Role and
 * campus scope are enforced there: QA403 → forbidden, rows outside scope →
 * QA450 → unknown_entity.
 */

/** Scheduler and settlement health for administrators (`public.maintenance_status`). */
export type MaintenanceStatus = {
  /** Last finished maintenance run, or null if none has run. */
  lastRunAt: string | null;
  /** Failures recorded by the most recent run. */
  lastFailures: number;
  /** Whether pg_cron is installed to run maintenance every minute. */
  scheduler: boolean;
  /** Open pools more than two minutes past their close time. */
  stalledPools: number;
  /** Checkouts more than two minutes past their confirmation deadline. */
  stalledCheckouts: number;
  serverTime: string;
};

export function adminList<E extends AdminEntity>(
  supabase: QuadSupabaseClient,
  entity: E,
  query: ListQuery,
): Promise<Page<AdminRowMap[E]>> {
  return callRpc(supabase, "admin_list", {
    p_entity: entity,
    p_q: query.q ?? null,
    p_status: query.status ?? null,
    p_sort: query.sort ?? null,
    p_dir: query.dir ?? null,
    p_page: query.page ?? null,
    p_page_size: query.pageSize ?? null,
  });
}

export function adminUpdate<E extends AdminEntity>(
  supabase: QuadSupabaseClient,
  entity: E,
  id: string,
  change: ParsedPatch<E>,
): Promise<AdminRowMap[E]> {
  return callRpc(supabase, "admin_update", {
    p_entity: entity,
    p_id: id,
    p_patch: change.patch,
    p_version: change.version,
    p_request_id: change.requestId,
  });
}

export function adminCreateFeeRule(supabase: QuadSupabaseClient, input: FeeRuleCreate): Promise<FeeRuleRow> {
  return callRpc(supabase, "admin_create_fee_rule", {
    p_campus_id: input.campusId ?? null,
    p_name: input.name,
    p_schedule: input.schedulePaise,
    p_effective_from: input.effectiveFrom,
    p_request_id: input.requestId,
  });
}

export function adminCreateIncident(supabase: QuadSupabaseClient, input: IncidentCreate): Promise<IncidentRow> {
  return callRpc(supabase, "admin_create_incident", {
    p_hub_id: input.hubId,
    p_title: input.title,
    p_severity: input.severity,
    p_request_id: input.requestId,
  });
}

export function adminAudit(
  supabase: QuadSupabaseClient,
  query: Pick<ListQuery, "entityId" | "page" | "pageSize">,
): Promise<Page<AuditRow>> {
  return callRpc(supabase, "admin_audit", {
    p_entity_id: query.entityId ?? null,
    p_page: query.page ?? null,
    p_page_size: query.pageSize ?? null,
  });
}

export function maintenanceStatus(supabase: QuadSupabaseClient): Promise<MaintenanceStatus> {
  return callRpc(supabase, "maintenance_status", {});
}

export function ambassadorOnboarding(supabase: QuadSupabaseClient): Promise<Onboarding> {
  return callRpc(supabase, "ambassador_onboarding", {});
}

export function ambassadorSetTask(
  supabase: QuadSupabaseClient,
  taskId: string,
  update: TaskUpdate,
): Promise<OnboardingTask> {
  return callRpc(supabase, "ambassador_set_task", {
    p_task_id: taskId,
    p_done: update.done,
    p_version: update.version,
    p_request_id: update.requestId,
  });
}

export function ambassadorFeedback(supabase: QuadSupabaseClient, input: FeedbackCreate): Promise<{ id: string }> {
  return callRpc(supabase, "ambassador_feedback", {
    p_hub_id: input.hubId,
    p_category: input.category,
    p_rating: input.rating,
    p_note: input.note,
    p_request_id: input.requestId,
  });
}

export function ambassadorEscalate(supabase: QuadSupabaseClient, input: EscalationCreate): Promise<IncidentRow> {
  return callRpc(supabase, "ambassador_escalate", {
    p_hub_id: input.hubId,
    p_severity: input.severity,
    p_summary: input.summary,
    p_request_id: input.requestId,
  });
}

export function ambassadorMetrics(supabase: QuadSupabaseClient): Promise<AmbassadorMetrics> {
  return callRpc(supabase, "ambassador_metrics", {});
}
