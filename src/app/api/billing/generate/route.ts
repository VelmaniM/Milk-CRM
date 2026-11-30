import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireAuth } from "@/lib/auth/session";
import { getDb } from "@/lib/db/sqlite";
import { handleApiError } from "@/lib/http/response";
import { enforceTrafficControl, runSerializedWrite } from "@/lib/http/traffic-control";
import { generateMonthlyInvoice } from "@/lib/services/delivery-billing";

const schema = z.object({
  customerId: z.string().min(1),
  billingMonth: z.string().regex(/^\d{4}-\d{2}$/),
  discount: z.union([z.string(), z.number()]).optional(),
});

export async function POST(req: NextRequest) {
  try {
    enforceTrafficControl(req, "write");
    const db = getDb();
    const actor = requireAuth(req, db, "billing.write");
    const body = schema.parse(await req.json());
    const result = await runSerializedWrite(() => generateMonthlyInvoice(db, actor, body));
    return NextResponse.json(result, { status: result.idempotentHit ? 200 : 201 });
  } catch (error) {
    return handleApiError(error);
  }
}
