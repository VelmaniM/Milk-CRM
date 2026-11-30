import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireAuth } from "@/lib/auth/session";
import { getDb } from "@/lib/db/sqlite";
import { getIstNowIso, isValidDateStr } from "@/lib/format/date";
import { handleApiError } from "@/lib/http/response";
import { enforceTrafficControl, runSerializedWrite } from "@/lib/http/traffic-control";
import { appendAuditLog, newId } from "@/lib/services/shared";

const schema = z.object({
  pauseStart: z.string(),
  pauseEnd: z.string(),
  reason: z.string().default("Customer pause"),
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

    if (!isValidDateStr(body.pauseStart) || !isValidDateStr(body.pauseEnd)) {
      throw new Error("pauseStart and pauseEnd must be YYYY-MM-DD");
    }
    if (body.pauseEnd < body.pauseStart) {
      throw new Error("pauseEnd cannot be earlier than pauseStart");
    }

    const created = await runSerializedWrite(() =>
      db.transaction(() => {
        const cust = db.prepare(`SELECT id FROM customers WHERE id = ?`).get(customerId);
        if (!cust) throw new Error(`Customer "${customerId}" not found`);

        const now = getIstNowIso();
        const pauseId = newId("pause");
        db.prepare(
          `INSERT INTO subscription_pauses (
            id, customer_id, pause_start, pause_end, reason, created_at, updated_at, created_by
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
        ).run(pauseId, customerId, body.pauseStart, body.pauseEnd, body.reason, now, now, actor.id);

        const row = db.prepare(`SELECT * FROM subscription_pauses WHERE id = ?`).get(pauseId);
        appendAuditLog(db, {
          actor,
          tableName: "subscription_pauses",
          recordId: pauseId,
          action: "INSERT",
          oldData: null,
          newData: row,
        });
        return row;
      })()
    );

    return NextResponse.json({ pause: created }, { status: 201 });
  } catch (error) {
    return handleApiError(error);
  }
}

