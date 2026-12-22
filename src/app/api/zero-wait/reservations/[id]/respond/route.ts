import { assertSameOrigin, handle, json, readJson, requireUser } from "@/lib/marketplace/api";
import { respondReservation } from "@/lib/scheduling/repository";
import { parseReservationId, parseReservationResponse } from "@/lib/scheduling/schemas";

/** Accepts or declines a proposed window change. Declining cancels the reservation. */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    assertSameOrigin(request);
    const { supabase } = await requireUser();
    const reservationId = parseReservationId((await params).id);
    const body = parseReservationResponse(await readJson(request));
    return json(await respondReservation(supabase, reservationId, body));
  });
}
