import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireAuth } from "@/lib/auth/session";
import { getDb } from "@/lib/db/sqlite";
import { handleApiError } from "@/lib/http/response";
import { enforceTrafficControl, runSerializedWrite } from "@/lib/http/traffic-control";
import { closeDailyCash } from "@/lib/services/cash-reports";

const schema = z.object({
  closingDate: z.string(),
  actualCashInHand: z.union([z.string(), z.number()]),
  notes: z.string().optional(),
});

export async function POST(req: NextRequest) {
  try {
    enforceTrafficControl(req, "write");
    const db = getDb();
    const actor = requireAuth(req, db, "cash.close");
    const body = schema.parse(await req.json());
    const closing = await runSerializedWrite(() => closeDailyCash(db, actor, body));
    return NextResponse.json({ closing }, { status: 201 });
  } catch (error) {
    return handleApiError(error);
  }
}
