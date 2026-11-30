import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireAuth } from "@/lib/auth/session";
import { getDb } from "@/lib/db/sqlite";
import { handleApiError } from "@/lib/http/response";
import { enforceTrafficControl, runSerializedWrite } from "@/lib/http/traffic-control";
import { postInventoryMovementsBatch } from "@/lib/services/trading";

const itemSchema = z.object({
  productId: z.string().min(1),
  categoryCode: z.string().min(1),
  movementType: z.enum(["MANUAL_ADJUSTMENT", "REVERSAL"]).default("MANUAL_ADJUSTMENT"),
  quantityDelta: z.union([z.string(), z.number()]),
  unitCost: z.union([z.string(), z.number()]).optional(),
  movementDate: z.string(),
  reversedMovementId: z.string().optional(),
  allowNegativeStock: z.boolean().optional(),
  reason: z.string().min(1),
});

const batchSchema = z.object({
  items: z.array(itemSchema).min(1),
});

export async function POST(req: NextRequest) {
  try {
    enforceTrafficControl(req, "write");
    const db = getDb();
    const actor = requireAuth(req, db, "inventory.write");
    const body = batchSchema.parse(await req.json());
    const movements = await runSerializedWrite(() => postInventoryMovementsBatch(db, actor, body.items));
    return NextResponse.json({ movements }, { status: 201 });
  } catch (error) {
    return handleApiError(error);
  }
}
