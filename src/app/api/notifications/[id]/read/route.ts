import { NextResponse } from "next/server";
import { assertSameOrigin, handle, requireUser } from "@/lib/marketplace/api";
import { readNotification } from "@/lib/routines/repository";
import { parseNotificationId } from "@/lib/routines/schemas";

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    assertSameOrigin(request);
    const { supabase } = await requireUser();
    const notificationId = parseNotificationId((await params).id);
    await readNotification(supabase, notificationId);
    return new NextResponse(null, { status: 204, headers: { "Cache-Control": "private, no-store" } });
  });
}
