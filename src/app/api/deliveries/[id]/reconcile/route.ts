import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireAuth } from "@/lib/auth/session";
import { getDb } from "@/lib/db/sqlite";
import { handleApiError } from "@/lib/http/response";
import { enforceTrafficControl, runSerializedWrite } from "@/lib/http/traffic-control";
import { reconcileDailyDelivery } from "@/lib/services/delivery-billing";

const schema = z.object({
  reconciliationNote: z.string().default("Day-end reconciled"),
});

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    enforceTrafficControl(req, "write");
    const db = getDb();
    const actor = requireAuth(req, db, "deliveries.write");
    const { id } = await context.params;
    const body = schema.parse(await req.json());
    const delivery = await runSerializedWrite(() =>
      reconcileDailyDelivery(db, actor, id, body.reconciliationNote)
    );
    return NextResponse.json({ delivery });
  } catch (error) {
    return handleApiError(error);
  }
}
