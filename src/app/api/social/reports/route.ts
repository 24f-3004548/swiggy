import { assertSameOrigin, handle, json, readJson, requireUser } from "@/lib/marketplace/api";
import { createReport } from "@/lib/social/repository";
import { parseReportCreate } from "@/lib/social/schemas";

/** Files a confidential report. Retrying with the same requestId returns the same receipt. */
export async function POST(request: Request) {
  return handle(async () => {
    assertSameOrigin(request);
    const { supabase } = await requireUser();
    const body = parseReportCreate(await readJson(request));
    return json(await createReport(supabase, body), 201);
  });
}
