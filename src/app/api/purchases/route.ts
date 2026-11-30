import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireAuth } from "@/lib/auth/session";
import { getDb } from "@/lib/db/sqlite";
import { handleApiError } from "@/lib/http/response";
import { cachedRead, enforceTrafficControl, runSerializedWrite } from "@/lib/http/traffic-control";
import { listPurchases } from "@/lib/services/crm-queries";
import { recordPurchase } from "@/lib/services/trading";

const purchaseSchema = z.object({
  supplierId: z.string().min(1),
  purchaseDate: z.string(),
  categoryCode: z.string().optional(),
  notes: z.string().optional(),
  items: z
    .array(
      z.object({
        productId: z.string().min(1),
        quantity: z.union([z.string(), z.number()]),
        unitCost: z.union([z.string(), z.number()]),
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

    const purchases = await cachedRead(db, `purchases:${from ?? ""}:${to ?? ""}`, () =>
      listPurchases(db, from, to)
    );
    return NextResponse.json({ purchases });
  } catch (error) {
    return handleApiError(error);
  }
}

export async function POST(req: NextRequest) {
  try {
    enforceTrafficControl(req, "write");
    const db = getDb();
    const actor = requireAuth(req, db, "purchases.write");
    const body = purchaseSchema.parse(await req.json());
    const purchase = await runSerializedWrite(() => recordPurchase(db, actor, body));
    return NextResponse.json({ purchase }, { status: 201 });
  } catch (error) {
    return handleApiError(error);
  }
}
