/**
 * Moderation review shared contract (issue #11). Worker B owns these definitions.
 *
 * Reports are confidential. Only moderators (and admins) assigned to the
 * report's campus can read them; everyone else gets 403 `forbidden`. Every
 * status or note change appends an audit entry in the same transaction.
 *
 * Routes:
 *   GET   /api/moderation/reports?status&page  → ModerationReportList (pageSize 20, newest first)
 *   GET   /api/moderation/reports/:id          → ModerationReport
 *   PATCH /api/moderation/reports/:id  ModerationUpdate → ModerationReport. 409 stale_version.
 *   POST  /api/moderation/actions      ModerationAction → 204 (hide an event or circle, or restrict discovery for a person)
 */
import type { ReportCategory, ReportStatus, ReportTargetType } from "@/lib/social/types";

export type ModerationReportSummary = {
  id: string;
  targetType: ReportTargetType;
  targetId: string;
  /** Display label for the target, e.g. an event title or "First L.". */
  targetLabel: string;
  category: ReportCategory;
  status: ReportStatus;
  createdAt: string;
  updatedAt: string;
};

export type ModerationReportList = {
  reports: ModerationReportSummary[];
  page: number;
  pageSize: number;
  total: number;
};

export type ModerationAuditEntry = {
  id: string;
  at: string;
  /** Role label, never a student identity. */
  actorLabel: string;
  action: "created" | "status_changed" | "note_updated" | "action_taken";
  fromStatus: ReportStatus | null;
  toStatus: ReportStatus | null;
  note: string | null;
};

export type ModerationReport = ModerationReportSummary & {
  /** Confidential. Shown only in the moderator review UI. */
  details: string;
  /** "Student" plus an opaque short reference; never a name or email. */
  reporterLabel: string;
  resolutionNote: string | null;
  version: number;
  audit: ModerationAuditEntry[];
};

export type ModerationUpdate = {
  status: ReportStatus;
  resolutionNote: string | null;
  version: number;
  requestId: string;
};

export type ModerationAction = {
  reportId: string;
  action: "hide_event" | "hide_circle" | "restrict_person";
  note: string;
  requestId: string;
};

export const MODERATION_PAGE_SIZE = 20;
