import { assertSameOrigin, handle, json, readJson, requireUser } from "@/lib/marketplace/api";
import { getReport, updateReport } from "@/lib/moderation/repository";
import { parseModerationUpdate, parseReportId } from "@/lib/moderation/schemas";

type Context = { params: Promise<{ id: string }> };

/** One confidential report with its audit trail. */
export async function GET(_request: Request, { params }: Context) {
  return handle(async () => {
    const { supabase } = await requireUser();
    const reportId = parseReportId((await params).id);
    return json(await getReport(supabase, reportId));
  });
}

/** Changes a report's status or resolution note. 409 stale_version on a version mismatch. */
export async function PATCH(request: Request, { params }: Context) {
  return handle(async () => {
    assertSameOrigin(request);
    const { supabase } = await requireUser();
    const reportId = parseReportId((await params).id);
    const body = parseModerationUpdate(await readJson(request));
    return json(await updateReport(supabase, reportId, body));
  });
}
