import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireAuth } from "@/lib/auth/session";
import { getDb } from "@/lib/db/sqlite";
import { getIstNowIso } from "@/lib/format/date";
import { handleApiError } from "@/lib/http/response";
import { enforceTrafficControl, runSerializedWrite } from "@/lib/http/traffic-control";
import { appendAuditLog } from "@/lib/services/shared";

const patchCategorySchema = z.object({
  description: z.string().min(1),
  direction: z.enum(["IN", "OUT", "NEUTRAL"]).optional(),
  affectsSellableStock: z.boolean().optional(),
  countsAsSale: z.boolean().optional(),
  isDefinitionPending: z.boolean().optional(),
});

export async function PATCH(
  req: NextRequest,
  context: { params: Promise<{ code: string }> }
) {
  try {
    enforceTrafficControl(req, "write");
    const db = getDb();
    const actor = requireAuth(req, db, "settings.manage");
    const { code } = await context.params;
    const normCode = code.trim().toUpperCase();
    const body = patchCategorySchema.parse(await req.json());

    const updated = await runSerializedWrite(() =>
      db.transaction(() => {
        const existing = db
          .prepare(`SELECT * FROM stock_categories WHERE code = ?`)
          .get(normCode) as Record<string, unknown> | undefined;
        if (!existing) throw new Error(`Stock category "${normCode}" not found`);

        const now = getIstNowIso();
        db.prepare(
          `UPDATE stock_categories
           SET description = ?,
               direction = COALESCE(?, direction),
               affects_sellable_stock = COALESCE(?, affects_sellable_stock),
               counts_as_sale = COALESCE(?, counts_as_sale),
               is_definition_pending = COALESCE(?, is_definition_pending),
               updated_at = ?
           WHERE code = ?`
        ).run(
          body.description.trim(),
          body.direction ?? null,
          body.affectsSellableStock === undefined ? null : body.affectsSellableStock ? 1 : 0,
          body.countsAsSale === undefined ? null : body.countsAsSale ? 1 : 0,
          body.isDefinitionPending === undefined ? 0 : body.isDefinitionPending ? 1 : 0,
          now,
          normCode
        );

        const nextRow = db.prepare(`SELECT * FROM stock_categories WHERE code = ?`).get(normCode);
        appendAuditLog(db, {
          actor,
          tableName: "stock_categories",
          recordId: null,
          action: "UPDATE",
          oldData: existing,
          newData: nextRow,
          reason: `Configured stock category ${normCode}`,
        });
        return nextRow;
      })()
    );

    return NextResponse.json({ category: updated });
  } catch (error) {
    return handleApiError(error);
  }
}

