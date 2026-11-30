import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireAuth } from "@/lib/auth/session";
import { getDb } from "@/lib/db/sqlite";
import { handleApiError } from "@/lib/http/response";
import { enforceTrafficControl, runSerializedWrite } from "@/lib/http/traffic-control";
import { reverseSale, updateSale } from "@/lib/services/trading";

const patchSaleSchema = z.object({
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
    .default([]),
});

export async function PATCH(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    enforceTrafficControl(req, "write");
    const db = getDb();
    const actor = requireAuth(req, db, "sales.write");
    const { id } = await context.params;
    const body = patchSaleSchema.parse(await req.json());
    const sale = await runSerializedWrite(() => updateSale(db, actor, id, body));
    return NextResponse.json({ sale });
  } catch (error) {
    return handleApiError(error);
  }
}

export async function DELETE(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    enforceTrafficControl(req, "write");
    const db = getDb();
    const actor = requireAuth(req, db, "sales.write");
    const { id } = await context.params;
    const sale = await runSerializedWrite(() => reverseSale(db, actor, id));
    return NextResponse.json({ sale });
  } catch (error) {
    return handleApiError(error);
  }
}

