import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireAuth } from "@/lib/auth/session";
import { getDb } from "@/lib/db/sqlite";
import { getIstNowIso, getIstToday } from "@/lib/format/date";
import { parsePaise } from "@/lib/format/decimal";
import { handleApiError } from "@/lib/http/response";
import { cachedRead, enforceTrafficControl, runSerializedWrite } from "@/lib/http/traffic-control";
import { listProducts } from "@/lib/services/crm-queries";
import { appendAuditLog, newId } from "@/lib/services/shared";

const createProductSchema = z.object({
  code: z.string().min(2).max(20),
  name: z.string().min(2).max(100),
  unit: z.string().default("PACKET"),
  currentRate: z.union([z.string(), z.number()]).default("0.00"),
  hsnCode: z.string().optional(),
  gstRateBps: z.number().int().min(0).max(2800).optional(),
});

export async function GET(req: NextRequest) {
  try {
    enforceTrafficControl(req, "read");
    const db = getDb();
    requireAuth(req, db, "masters.read");
    const products = await cachedRead(db, "products", () => listProducts(db));
    return NextResponse.json({ products });
  } catch (error) {
    return handleApiError(error);
  }
}

export async function POST(req: NextRequest) {
  try {
    enforceTrafficControl(req, "write");
    const db = getDb();
    const actor = requireAuth(req, db, "masters.write");
    const body = createProductSchema.parse(await req.json());
    const ratePaise = parsePaise(body.currentRate);
    if (ratePaise < 0) throw new Error("currentRate cannot be negative");

    const now = getIstNowIso();
    const today = getIstToday();
    const id = newId("prod");
    const code = body.code.trim().toUpperCase();

    const created = await runSerializedWrite(() =>
      db.transaction(() => {
        db.prepare(
          `INSERT INTO products (id, code, name, unit, current_rate_paise, hsn_code, gst_rate_bps, is_active, created_at, updated_at, created_by)
           VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?)`
        ).run(
          id,
          code,
          body.name.trim(),
          body.unit.trim().toUpperCase(),
          ratePaise,
          body.hsnCode ?? "",
          body.gstRateBps ?? 0,
          now,
          now,
          actor.id
        );

        db.prepare(
          `INSERT INTO product_rate_history (id, product_id, rate_paise, effective_from, reason, created_at, updated_at, created_by)
           VALUES (?, ?, ?, ?, 'Initial product creation', ?, ?, ?)`
        ).run(newId("rh"), id, ratePaise, today, now, now, actor.id);

        const row = db.prepare(`SELECT * FROM products WHERE id = ?`).get(id);
        appendAuditLog(db, {
          actor,
          tableName: "products",
          recordId: id,
          action: "INSERT",
          oldData: null,
          newData: row,
        });
        return row;
      })()
    );

    return NextResponse.json({ product: created }, { status: 201 });
  } catch (error) {
    return handleApiError(error);
  }
}
