import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireAuth } from "@/lib/auth/session";
import { getDb } from "@/lib/db/sqlite";
import { handleApiError } from "@/lib/http/response";
import { enforceTrafficControl, runSerializedWrite } from "@/lib/http/traffic-control";
import { deleteExpense, updateExpense } from "@/lib/services/cash-reports";

const patchSchema = z.object({
  category: z.string().min(1).optional(),
  paymentMode: z.enum(["CASH", "GPAY", "BANK"]).optional(),
  amount: z.union([z.string(), z.number()]).optional(),
  description: z.string().min(1).optional(),
});

export async function PATCH(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    enforceTrafficControl(req, "write");
    const db = getDb();
    const actor = requireAuth(req, db, "cash.close");
    const { id } = await context.params;
    const body = patchSchema.parse(await req.json());
    const expense = await runSerializedWrite(() => updateExpense(db, actor, id, body));
    return NextResponse.json({ expense });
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
    const actor = requireAuth(req, db, "cash.close");
    const { id } = await context.params;
    const res = await runSerializedWrite(() => deleteExpense(db, actor, id));
    return NextResponse.json(res);
  } catch (error) {
    return handleApiError(error);
  }
}

