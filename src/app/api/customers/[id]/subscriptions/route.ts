import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireAuth } from "@/lib/auth/session";
import { getDb } from "@/lib/db/sqlite";
import { getIstNowIso, isValidDateStr } from "@/lib/format/date";
import { parseQtyMilli } from "@/lib/format/decimal";
import { handleApiError } from "@/lib/http/response";
import { enforceTrafficControl, runSerializedWrite } from "@/lib/http/traffic-control";
import { appendAuditLog, newId } from "@/lib/services/shared";

const schema = z.object({
  productId: z.string().min(1),
  dailyQty: z.union([z.string(), z.number()]),
  effectiveFrom: z.string(),
  effectiveTo: z.string().optional(),
});

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    enforceTrafficControl(req, "write");
    const db = getDb();
    const actor = requireAuth(req, db, "masters.write");
    const { id: customerId } = await context.params;
    const body = schema.parse(await req.json());

    if (!isValidDateStr(body.effectiveFrom)) {
      throw new Error(`Invalid effectiveFrom "${body.effectiveFrom}"`);
    }
    if (body.effectiveTo && !isValidDateStr(body.effectiveTo)) {
      throw new Error(`Invalid effectiveTo "${body.effectiveTo}"`);
    }

    const qtyMilli = parseQtyMilli(body.dailyQty);
    if (qtyMilli <= 0) throw new Error("dailyQty must be greater than 0");

    const created = await runSerializedWrite(() =>
      db.transaction(() => {
        const cust = db.prepare(`SELECT id FROM customers WHERE id = ?`).get(customerId);
        if (!cust) throw new Error(`Customer "${customerId}" not found`);
        const prod = db.prepare(`SELECT id FROM products WHERE id = ?`).get(body.productId);
        if (!prod) throw new Error(`Product "${body.productId}" not found`);

        const now = getIstNowIso();
        const subId = newId("sub");
        db.prepare(
          `INSERT INTO customer_subscriptions (
            id, customer_id, product_id, daily_qty_milli, effective_from, effective_to, is_active, created_at, updated_at, created_by
          ) VALUES (?, ?, ?, ?, ?, ?, 1, ?, ?, ?)`
        ).run(subId, customerId, body.productId, qtyMilli, body.effectiveFrom, body.effectiveTo ?? null, now, now, actor.id);

        const row = db.prepare(`SELECT * FROM customer_subscriptions WHERE id = ?`).get(subId);
        appendAuditLog(db, {
          actor,
          tableName: "customer_subscriptions",
          recordId: subId,
          action: "INSERT",
          oldData: null,
          newData: row,
        });
        return row;
      })()
    );

    return NextResponse.json({ subscription: created }, { status: 201 });
  } catch (error) {
    return handleApiError(error);
  }
}

