import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireAuth } from "@/lib/auth/session";
import { getDb } from "@/lib/db/sqlite";
import { handleApiError } from "@/lib/http/response";
import { cachedRead, enforceTrafficControl, runSerializedWrite } from "@/lib/http/traffic-control";
import { listExpenses } from "@/lib/services/crm-queries";
import { recordExpense } from "@/lib/services/cash-reports";

const expenseSchema = z.object({
  expenseDate: z.string(),
  category: z.string().min(1),
  paymentMode: z.enum(["CASH", "GPAY", "BANK"]),
  amount: z.union([z.string(), z.number()]),
  description: z.string().min(1),
});

export async function GET(req: NextRequest) {
  try {
    enforceTrafficControl(req, "read");
    const db = getDb();
    requireAuth(req, db, "masters.read");
    const from = req.nextUrl.searchParams.get("from");
    const to = req.nextUrl.searchParams.get("to");

    const expenses = await cachedRead(db, `expenses:${from ?? ""}:${to ?? ""}`, () =>
      listExpenses(db, from, to)
    );
    return NextResponse.json({ expenses });
  } catch (error) {
    return handleApiError(error);
  }
}

export async function POST(req: NextRequest) {
  try {
    enforceTrafficControl(req, "write");
    const db = getDb();
    const actor = requireAuth(req, db, "cash.close");
    const body = expenseSchema.parse(await req.json());
    const expense = await runSerializedWrite(() => recordExpense(db, actor, body));
    return NextResponse.json({ expense }, { status: 201 });
  } catch (error) {
    return handleApiError(error);
  }
}
