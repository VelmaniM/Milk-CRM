import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireAuth } from "@/lib/auth/session";
import { getDb } from "@/lib/db/sqlite";
import { getIstNowIso } from "@/lib/format/date";
import { handleApiError } from "@/lib/http/response";
import { enforceTrafficControl, runSerializedWrite } from "@/lib/http/traffic-control";
import { appendAuditLog } from "@/lib/services/shared";

const patchSchema = z.object({
  name: z.string().min(2).max(120).optional(),
  phone: z.string().optional(),
  address: z.string().optional(),
});

export async function PATCH(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    enforceTrafficControl(req, "write");
    const db = getDb();
    const actor = requireAuth(req, db, "masters.write");
    const { id } = await context.params;
    const body = patchSchema.parse(await req.json());

    const updated = await runSerializedWrite(() =>
      db.transaction(() => {
      const existing = db
        .prepare(`SELECT * FROM suppliers WHERE id = ? AND deleted_at IS NULL`)
        .get(id);
      if (!existing) throw new Error(`Supplier "${id}" not found`);

      const now = getIstNowIso();
      db.prepare(
        `UPDATE suppliers
         SET name = COALESCE(?, name), phone = COALESCE(?, phone), address = COALESCE(?, address), updated_at = ?
         WHERE id = ?`
      ).run(body.name?.trim() ?? null, body.phone ?? null, body.address ?? null, now, id);

      const nextRow = db.prepare(`SELECT * FROM suppliers WHERE id = ?`).get(id);
      appendAuditLog(db, {
        actor,
        tableName: "suppliers",
        recordId: id,
        action: "UPDATE",
        oldData: existing,
        newData: nextRow,
      });
      return nextRow;
      })()
    );

    return NextResponse.json({ supplier: updated });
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
    const actor = requireAuth(req, db, "masters.write");
    const { id } = await context.params;

    const result = await runSerializedWrite(() =>
      db.transaction(() => {
      const existing = db
        .prepare(`SELECT * FROM suppliers WHERE id = ? AND deleted_at IS NULL`)
        .get(id);
      if (!existing) throw new Error(`Supplier "${id}" not found`);

      const now = getIstNowIso();
      db.prepare(
        `UPDATE suppliers SET is_active = 0, deleted_at = ?, updated_at = ? WHERE id = ?`
      ).run(now, now, id);
      appendAuditLog(db, {
        actor,
        tableName: "suppliers",
        recordId: id,
        action: "DELETE",
        oldData: existing,
        newData: null,
        reason: "Supplier soft-deleted",
      });
      return { deleted: true, id };
      })()
    );

    return NextResponse.json(result);
  } catch (error) {
    return handleApiError(error);
  }
}

