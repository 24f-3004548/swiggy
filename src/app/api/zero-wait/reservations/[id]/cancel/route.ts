import { assertSameOrigin, handle, json, readJson, requireUser } from "@/lib/marketplace/api";
import { cancelReservation } from "@/lib/scheduling/repository";
import { parseReservationChange, parseReservationId } from "@/lib/scheduling/schemas";

/** Cancels a reservation and releases its capacity. Retrying with the same requestId is safe. */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    assertSameOrigin(request);
    const { supabase } = await requireUser();
    const reservationId = parseReservationId((await params).id);
    const body = parseReservationChange(await readJson(request));
    return json(await cancelReservation(supabase, reservationId, body));
  });
}
