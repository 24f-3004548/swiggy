import type { NextRequest } from "next/server";
import { handle, json, requireUser } from "@/lib/marketplace/api";
import { MarketplaceError } from "@/lib/marketplace/errors";
import { observedAnalytics, syntheticAnalytics } from "@/lib/analytics/repository";

const RANGES = new Set(["7d", "30d", "all"]);

/**
 * Campus analytics. dataset=synthetic is a labelled competition fixture open to
 * anyone. dataset=observed needs an administrator account.
 */
export async function GET(request: NextRequest) {
  return handle(async () => {
    const params = request.nextUrl.searchParams;
    const range = params.get("range") ?? "7d";
    const dataset = params.get("dataset") ?? "observed";
    if (!RANGES.has(range) || (dataset !== "observed" && dataset !== "synthetic")) {
      throw new MarketplaceError("invalid_request", "Use range 7d, 30d or all and dataset observed or synthetic.");
    }
    const typedRange = range as "7d" | "30d" | "all";
    if (dataset === "synthetic") return json(syntheticAnalytics(typedRange));
    const { supabase } = await requireUser();
    return json(await observedAnalytics(supabase, typedRange));
  });
}
