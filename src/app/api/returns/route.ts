import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireAuth } from "@/lib/auth/session";
import { getDb } from "@/lib/db/sqlite";
import { handleApiError } from "@/lib/http/response";
import { cachedRead, enforceTrafficControl, runSerializedWrite } from "@/lib/http/traffic-control";
import { listReturns } from "@/lib/services/crm-queries";
import { recordReturn } from "@/lib/services/returns-damages";

const returnSchema = z.object({
  returnDate: z.string(),
  routeId: z.string().optional(),
  customerId: z.string().optional(),
  reason: z.string().min(1),
  items: z
    .array(
      z.object({
        productId: z.string().min(1),
        quantity: z.union([z.string(), z.number()]),
      })
    )
    .min(1),
});

export async function GET(req: NextRequest) {
  try {
    enforceTrafficControl(req, "read");
    const db = getDb();
    requireAuth(req, db, "masters.read");
    const from = req.nextUrl.searchParams.get("from");
    const to = req.nextUrl.searchParams.get("to");

    const returns = await cachedRead(db, `returns:${from ?? ""}:${to ?? ""}`, () =>
      listReturns(db, from, to)
    );
    return NextResponse.json({ returns });
  } catch (error) {
    return handleApiError(error);
  }
}

export async function POST(req: NextRequest) {
  try {
    enforceTrafficControl(req, "write");
    const db = getDb();
    const actor = requireAuth(req, db, "deliveries.write");
    const body = returnSchema.parse(await req.json());
    const returnRecord = await runSerializedWrite(() => recordReturn(db, actor, body));
    return NextResponse.json({ returnRecord }, { status: 201 });
  } catch (error) {
    return handleApiError(error);
  }
}
