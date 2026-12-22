import { assertSameOrigin, handle, json, readJson, requireUser } from "@/lib/marketplace/api";
import { RESERVE_CONFLICT_MESSAGES, listReservations, reserveWindow } from "@/lib/scheduling/repository";
import { parseReservationCreate } from "@/lib/scheduling/schemas";
import type { ReserveConflict } from "@/lib/scheduling/types";

/** The student's reservations, upcoming first. */
export async function GET() {
  return handle(async () => {
    const { supabase } = await requireUser();
    return json(await listReservations(supabase));
  });
}

/** Reserves a pickup window. A full or closed window returns 409 with alternatives. */
export async function POST(request: Request) {
  return handle(async () => {
    assertSameOrigin(request);
    const { supabase } = await requireUser();
    const body = parseReservationCreate(await readJson(request));
    const result = await reserveWindow(supabase, body);
    if ("outcome" in result) {
      const conflict: ReserveConflict = {
        error: { code: result.outcome, message: RESERVE_CONFLICT_MESSAGES[result.outcome] },
        alternatives: result.alternatives,
      };
      return json(conflict, 409);
    }
    return json(result.reservation, 201);
  });
}
