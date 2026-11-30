import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireAuth } from "@/lib/auth/session";
import { getDb } from "@/lib/db/sqlite";
import { handleApiError } from "@/lib/http/response";
import { enforceTrafficControl, runSerializedWrite } from "@/lib/http/traffic-control";
import { adjustCashClosing } from "@/lib/services/cash-reports";

const schema = z.object({
  closingDate: z.string(),
  adjustmentDelta: z.union([z.string(), z.number()]),
  reason: z.string().min(1),
});

export async function POST(req: NextRequest) {
  try {
    enforceTrafficControl(req, "write");
    const db = getDb();
    const actor = requireAuth(req, db, "cash.adjust");
    const body = schema.parse(await req.json());
    const result = await runSerializedWrite(() => adjustCashClosing(db, actor, body));
    return NextResponse.json(result, { status: 201 });
  } catch (error) {
    return handleApiError(error);
  }
}
