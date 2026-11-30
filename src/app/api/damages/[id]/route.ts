import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireAuth } from "@/lib/auth/session";
import { getDb } from "@/lib/db/sqlite";
import { handleApiError } from "@/lib/http/response";
import { enforceTrafficControl, runSerializedWrite } from "@/lib/http/traffic-control";
import { cancelDamage, updateDamage } from "@/lib/services/returns-damages";

const patchSchema = z.object({
  quantity: z.union([z.string(), z.number()]).optional(),
  reason: z.string().min(1).optional(),
  batchRef: z.string().optional(),
});

export async function PATCH(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    enforceTrafficControl(req, "write");
    const db = getDb();
    const actor = requireAuth(req, db, "deliveries.write");
    const { id } = await context.params;
    const body = patchSchema.parse(await req.json());
    const damage = await runSerializedWrite(() => updateDamage(db, actor, id, body));
    return NextResponse.json({ damage });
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
    const actor = requireAuth(req, db, "damages.approve");
    const { id } = await context.params;
    const res = await runSerializedWrite(() => cancelDamage(db, actor, id));
    return NextResponse.json(res);
  } catch (error) {
    return handleApiError(error);
  }
}

