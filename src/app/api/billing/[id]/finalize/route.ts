import { NextRequest, NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth/session";
import { getDb } from "@/lib/db/sqlite";
import { handleApiError } from "@/lib/http/response";
import { enforceTrafficControl, runSerializedWrite } from "@/lib/http/traffic-control";
import { finalizeMonthlyInvoice } from "@/lib/services/delivery-billing";

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    enforceTrafficControl(req, "write");
    const db = getDb();
    const actor = requireAuth(req, db, "billing.finalize");
    const { id } = await context.params;
    const invoice = await runSerializedWrite(() => finalizeMonthlyInvoice(db, actor, id));
    return NextResponse.json({ invoice });
  } catch (error) {
    return handleApiError(error);
  }
}
