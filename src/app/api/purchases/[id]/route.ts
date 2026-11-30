import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireAuth } from "@/lib/auth/session";
import { getDb } from "@/lib/db/sqlite";
import { handleApiError } from "@/lib/http/response";
import { enforceTrafficControl, runSerializedWrite } from "@/lib/http/traffic-control";
import { reversePurchase, updatePurchase } from "@/lib/services/trading";

const patchPurchaseSchema = z.object({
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
    .default([]),
});

export async function PATCH(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    enforceTrafficControl(req, "write");
    const db = getDb();
    const actor = requireAuth(req, db, "purchases.write");
    const { id } = await context.params;
    const body = patchPurchaseSchema.parse(await req.json());
    const purchase = await runSerializedWrite(() => updatePurchase(db, actor, id, body));
    return NextResponse.json({ purchase });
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
    const actor = requireAuth(req, db, "purchases.write");
    const { id } = await context.params;
    const purchase = await runSerializedWrite(() => reversePurchase(db, actor, id));
    return NextResponse.json({ purchase });
  } catch (error) {
    return handleApiError(error);
  }
}

