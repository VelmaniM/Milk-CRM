import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireAuth } from "@/lib/auth/session";
import { getDb } from "@/lib/db/sqlite";
import { handleApiError } from "@/lib/http/response";
import { cachedRead, enforceTrafficControl, runSerializedWrite } from "@/lib/http/traffic-control";
import { listMovements } from "@/lib/services/crm-queries";
import { postInventoryMovement } from "@/lib/services/trading";

const movementSchema = z.object({
  productId: z.string().min(1),
  categoryCode: z.string().min(1),
  movementType: z.enum(["MANUAL_ADJUSTMENT", "REVERSAL"]),
  quantityDelta: z.union([z.string(), z.number()]),
  unitCost: z.union([z.string(), z.number()]).optional(),
  movementDate: z.string(),
  reversedMovementId: z.string().optional(),
  allowNegativeStock: z.boolean().optional(),
  reason: z.string().min(1),
});

export async function GET(req: NextRequest) {
  try {
    enforceTrafficControl(req, "read");
    const db = getDb();
    requireAuth(req, db, "masters.read");
    const from = req.nextUrl.searchParams.get("from");
    const to = req.nextUrl.searchParams.get("to");

    const movements = await cachedRead(db, `movements:${from ?? ""}:${to ?? ""}`, () =>
      listMovements(db, from, to)
    );
    return NextResponse.json({ movements });
  } catch (error) {
    return handleApiError(error);
  }
}

export async function POST(req: NextRequest) {
  try {
    enforceTrafficControl(req, "write");
    const db = getDb();
    const actor = requireAuth(req, db, "inventory.write");
    const body = movementSchema.parse(await req.json());
    const movement = await runSerializedWrite(() => postInventoryMovement(db, actor, body));
    return NextResponse.json({ movement }, { status: 201 });
  } catch (error) {
    return handleApiError(error);
  }
}
