import type { NextRequest } from "next/server";
import { assertSameOrigin, handle, json, readJson, requireUser } from "@/lib/marketplace/api";
import { MarketplaceError } from "@/lib/marketplace/errors";
import { adminCreateFeeRule, adminCreateIncident, adminList } from "@/lib/operations/repository";
import {
  parseAdminEntity,
  parseFeeRuleCreate,
  parseIncidentCreate,
  parseListQuery,
} from "@/lib/operations/schemas";

type Context = { params: Promise<{ entity: string }> };

/** One page of an admin list, limited to the caller's campuses. */
export async function GET(request: NextRequest, { params }: Context) {
  return handle(async () => {
    const entity = parseAdminEntity((await params).entity);
    const query = parseListQuery(entity, request.nextUrl.searchParams);
    const { supabase } = await requireUser();
    return json(await adminList(supabase, entity, query));
  });
}

/** Creates a fee rule (as a draft) or an incident. Other lists are not created here. */
export async function POST(request: Request, { params }: Context) {
  return handle(async () => {
    assertSameOrigin(request);
    const entity = parseAdminEntity((await params).entity);
    if (entity !== "fee-rules" && entity !== "incidents") {
      throw new MarketplaceError("invalid_request", "Only fee rules and incidents can be created here.");
    }
    const { supabase } = await requireUser();
    const body = await readJson(request);
    if (entity === "fee-rules") return json(await adminCreateFeeRule(supabase, parseFeeRuleCreate(body)), 201);
    return json(await adminCreateIncident(supabase, parseIncidentCreate(body)), 201);
  });
}
