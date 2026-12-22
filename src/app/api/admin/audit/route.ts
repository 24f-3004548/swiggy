import type { NextRequest } from "next/server";
import { handle, json, requireUser } from "@/lib/marketplace/api";
import { adminAudit } from "@/lib/operations/repository";
import { parseAuditQuery } from "@/lib/operations/schemas";

/** Change history on the caller's campuses, newest first. Actors appear as role labels only. */
export async function GET(request: NextRequest) {
  return handle(async () => {
    const query = parseAuditQuery(request.nextUrl.searchParams);
    const { supabase } = await requireUser();
    return json(await adminAudit(supabase, query));
  });
}
