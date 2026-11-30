import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireAuth } from "@/lib/auth/session";
import { getDb } from "@/lib/db/sqlite";
import { handleApiError } from "@/lib/http/response";
import { cachedRead, enforceTrafficControl, runSerializedWrite } from "@/lib/http/traffic-control";
import { listSales } from "@/lib/services/crm-queries";
import { recordSale } from "@/lib/services/trading";

const saleSchema = z.object({
  saleDate: z.string(),
  customerId: z.string().optional(),
  routeId: z.string().optional(),
  paymentMode: z.enum(["CASH", "GPAY", "CREDIT"]),
  categoryCode: z.string().optional(),
  allowNegativeStock: z.boolean().optional(),
  negativeOverrideReason: z.string().optional(),
  notes: z.string().optional(),
  items: z
    .array(
      z.object({
        productId: z.string().min(1),
        quantity: z.union([z.string(), z.number()]),
        unitPrice: z.union([z.string(), z.number()]).optional(),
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

    const sales = await cachedRead(db, `sales:${from ?? ""}:${to ?? ""}`, () =>
      listSales(db, from, to)
    );
    return NextResponse.json({ sales });
  } catch (error) {
    return handleApiError(error);
  }
}

export async function POST(req: NextRequest) {
  try {
    enforceTrafficControl(req, "write");
    const db = getDb();
    const actor = requireAuth(req, db, "sales.write");
    const body = saleSchema.parse(await req.json());
    const sale = await runSerializedWrite(() => recordSale(db, actor, body));
    return NextResponse.json({ sale }, { status: 201 });
  } catch (error) {
    return handleApiError(error);
  }
}
