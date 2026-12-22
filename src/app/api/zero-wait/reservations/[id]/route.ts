import { handle, json, requireUser } from "@/lib/marketplace/api";
import { getReservation } from "@/lib/scheduling/repository";
import { parseReservationId } from "@/lib/scheduling/schemas";

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    const { supabase } = await requireUser();
    const reservationId = parseReservationId((await params).id);
    return json(await getReservation(supabase, reservationId));
  });
}
