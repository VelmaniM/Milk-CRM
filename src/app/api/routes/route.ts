import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireAuth } from "@/lib/auth/session";
import { getDb } from "@/lib/db/sqlite";
import { getIstNowIso } from "@/lib/format/date";
import { handleApiError } from "@/lib/http/response";
import { cachedRead, enforceTrafficControl, runSerializedWrite } from "@/lib/http/traffic-control";
import { listRoutes } from "@/lib/services/crm-queries";
import { appendAuditLog, newId } from "@/lib/services/shared";

const createRouteSchema = z.object({
  code: z.string().min(2).max(30),
  name: z.string().min(2).max(100),
  driverName: z.string().optional(),
  sortOrder: z.number().int().optional(),
});

export async function GET(req: NextRequest) {
  try {
    enforceTrafficControl(req, "read");
    const db = getDb();
    requireAuth(req, db, "masters.read");
    const routes = await cachedRead(db, "routes", () => listRoutes(db));
    return NextResponse.json({ routes });
  } catch (error) {
    return handleApiError(error);
  }
}

export async function POST(req: NextRequest) {
  try {
    enforceTrafficControl(req, "write");
    const db = getDb();
    const actor = requireAuth(req, db, "masters.write");
    const body = createRouteSchema.parse(await req.json());
    const now = getIstNowIso();
    const id = newId("route");
    const code = body.code.trim().toUpperCase();

    const created = await runSerializedWrite(() =>
      db.transaction(() => {
        db.prepare(
          `INSERT INTO delivery_routes (id, code, name, driver_name, sort_order, is_active, created_at, updated_at, created_by)
           VALUES (?, ?, ?, ?, ?, 1, ?, ?, ?)`
        ).run(id, code, body.name.trim(), body.driverName ?? "", body.sortOrder ?? 99, now, now, actor.id);

        const row = db.prepare(`SELECT * FROM delivery_routes WHERE id = ?`).get(id);
        appendAuditLog(db, {
          actor,
          tableName: "delivery_routes",
          recordId: id,
          action: "INSERT",
          oldData: null,
          newData: row,
        });
        return row;
      })()
    );

    return NextResponse.json({ route: created }, { status: 201 });
  } catch (error) {
    return handleApiError(error);
  }
}
