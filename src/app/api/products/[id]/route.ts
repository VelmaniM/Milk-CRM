import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireAuth } from "@/lib/auth/session";
import { getDb } from "@/lib/db/sqlite";
import { getIstNowIso, getIstToday, isValidDateStr } from "@/lib/format/date";
import { formatPaise, parsePaise } from "@/lib/format/decimal";
import { handleApiError } from "@/lib/http/response";
import { enforceTrafficControl, runSerializedWrite } from "@/lib/http/traffic-control";
import { appendAuditLog, newId } from "@/lib/services/shared";

const patchProductSchema = z.object({
  name: z.string().min(2).max(100).optional(),
  unit: z.string().min(1).max(30).optional(),
  currentRate: z.union([z.string(), z.number()]).optional(),
  effectiveFrom: z.string().optional(),
  reason: z.string().optional(),
  isActive: z.boolean().optional(),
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
    const body = patchProductSchema.parse(await req.json());

    const updated = await runSerializedWrite(() =>
      db.transaction(() => {
      const existing = db
        .prepare(`SELECT * FROM products WHERE id = ? AND deleted_at IS NULL`)
        .get(id) as Record<string, unknown> | undefined;
      if (!existing) throw new Error(`Product "${id}" not found`);

      const now = getIstNowIso();
      if (body.name !== undefined || body.unit !== undefined) {
        db.prepare(
          `UPDATE products
           SET name = COALESCE(?, name), unit = COALESCE(?, unit), updated_at = ?
           WHERE id = ?`
        ).run(
          body.name?.trim() ?? null,
          body.unit ? body.unit.trim().toUpperCase() : null,
          now,
          id
        );
      }
      if (body.currentRate !== undefined) {
        const ratePaise = parsePaise(body.currentRate);
        if (ratePaise < 0) throw new Error("currentRate cannot be negative");

        const effectiveFrom = body.effectiveFrom ?? getIstToday();
        if (!isValidDateStr(effectiveFrom)) {
          throw new Error(`Invalid effectiveFrom date "${effectiveFrom}"`);
        }

        db.prepare(`UPDATE products SET current_rate_paise = ?, updated_at = ? WHERE id = ?`).run(
          ratePaise,
          now,
          id
        );
        db.prepare(
          `INSERT INTO product_rate_history (id, product_id, rate_paise, effective_from, reason, created_at, updated_at, created_by)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
        ).run(
          newId("rh"),
          id,
          ratePaise,
          effectiveFrom,
          body.reason ?? "Rate updated",
          now,
          now,
          actor.id
        );
      }

      if (body.isActive !== undefined) {
        db.prepare(`UPDATE products SET is_active = ?, updated_at = ? WHERE id = ?`).run(
          body.isActive ? 1 : 0,
          now,
          id
        );
      }

      const nextRow = db.prepare(`SELECT * FROM products WHERE id = ?`).get(id) as {
        id: string;
        code: string;
        name: string;
        current_rate_paise: number;
        is_active: number;
      };

      appendAuditLog(db, {
        actor,
        tableName: "products",
        recordId: id,
        action: "UPDATE",
        oldData: existing,
        newData: nextRow,
        reason: body.reason,
      });

      return {
        id: nextRow.id,
        code: nextRow.code,
        name: nextRow.name,
        currentRate: formatPaise(nextRow.current_rate_paise),
        isActive: Boolean(nextRow.is_active),
      };
      })()
    );

    return NextResponse.json({ product: updated });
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
        .prepare(`SELECT * FROM products WHERE id = ? AND deleted_at IS NULL`)
        .get(id);
      if (!existing) throw new Error(`Product "${id}" not found`);

      const now = getIstNowIso();
      db.prepare(
        `UPDATE products SET is_active = 0, deleted_at = ?, updated_at = ? WHERE id = ?`
      ).run(now, now, id);
      appendAuditLog(db, {
        actor,
        tableName: "products",
        recordId: id,
        action: "DELETE",
        oldData: existing,
        newData: null,
        reason: "Product soft-deleted",
      });
      return { deleted: true, id };
      })()
    );

    return NextResponse.json(result);
  } catch (error) {
    return handleApiError(error);
  }
}

