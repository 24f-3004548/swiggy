import type { NextRequest } from "next/server";
import { handle, json, requireUser } from "@/lib/marketplace/api";
import { listReports } from "@/lib/moderation/repository";
import { parseReportListQuery } from "@/lib/moderation/schemas";

/** Reports on the moderator's campuses, newest first. 403 forbidden for everyone else. */
export async function GET(request: NextRequest) {
  return handle(async () => {
    const { supabase } = await requireUser();
    const { status, page } = parseReportListQuery(request.nextUrl.searchParams);
    return json(await listReports(supabase, status, page));
  });
}
