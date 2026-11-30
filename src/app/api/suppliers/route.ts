import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireAuth } from "@/lib/auth/session";
import { getDb } from "@/lib/db/sqlite";
import { getIstNowIso } from "@/lib/format/date";
import { handleApiError } from "@/lib/http/response";
import { cachedRead, enforceTrafficControl, runSerializedWrite } from "@/lib/http/traffic-control";
import { listSuppliers } from "@/lib/services/crm-queries";
import { appendAuditLog, newId } from "@/lib/services/shared";

const createSupplierSchema = z.object({
  code: z.string().min(2).max(30).optional(),
  name: z.string().min(2).max(120),
  phone: z.string().optional(),
  address: z.string().optional(),
});

export async function GET(req: NextRequest) {
  try {
    enforceTrafficControl(req, "read");
    const db = getDb();
    requireAuth(req, db, "masters.read");
    const suppliers = await cachedRead(db, "suppliers", () => listSuppliers(db));
    return NextResponse.json({ suppliers });
  } catch (error) {
    return handleApiError(error);
  }
}

export async function POST(req: NextRequest) {
  try {
    enforceTrafficControl(req, "write");
    const db = getDb();
    const actor = requireAuth(req, db, "masters.write");
    const body = createSupplierSchema.parse(await req.json());

    const created = await runSerializedWrite(() =>
      db.transaction(() => {
        const now = getIstNowIso();
        const id = newId("sup");
        const count = (db.prepare(`SELECT COUNT(*) as c FROM suppliers`).get() as { c: number }).c;
        const code = (body.code ?? `SUP${String(count + 1).padStart(3, "0")}`).trim().toUpperCase();

        db.prepare(
          `INSERT INTO suppliers (id, code, name, phone, address, opening_balance_paise, is_active, created_at, updated_at, created_by)
           VALUES (?, ?, ?, ?, ?, 0, 1, ?, ?, ?)`
        ).run(id, code, body.name.trim(), body.phone ?? "", body.address ?? "", now, now, actor.id);

        const row = db.prepare(`SELECT * FROM suppliers WHERE id = ?`).get(id);
        appendAuditLog(db, {
          actor,
          tableName: "suppliers",
          recordId: id,
          action: "INSERT",
          oldData: null,
          newData: row,
        });
        return row;
      })()
    );

    return NextResponse.json({ supplier: created }, { status: 201 });
  } catch (error) {
    return handleApiError(error);
  }
}
