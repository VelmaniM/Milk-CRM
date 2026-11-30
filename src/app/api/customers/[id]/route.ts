import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireAuth } from "@/lib/auth/session";
import { getDb } from "@/lib/db/sqlite";
import { getIstNowIso } from "@/lib/format/date";
import { parsePaise } from "@/lib/format/decimal";
import { handleApiError } from "@/lib/http/response";
import { enforceTrafficControl, runSerializedWrite } from "@/lib/http/traffic-control";
import { appendAuditLog } from "@/lib/services/shared";

const patchCustomerSchema = z.object({
  name: z.string().min(2).max(120).optional(),
  phone: z.string().optional(),
  customerType: z.enum(["MONTHLY_SUBSCRIBER", "SHOP", "WALK_IN"]).optional(),
  routeId: z.string().nullable().optional(),
  address: z.string().optional(),
  openingBalance: z.union([z.string(), z.number()]).optional(),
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
    const body = patchCustomerSchema.parse(await req.json());

    const updated = await runSerializedWrite(() =>
      db.transaction(() => {
      const existing = db
        .prepare(`SELECT * FROM customers WHERE id = ? AND deleted_at IS NULL`)
        .get(id) as Record<string, unknown> | undefined;
      if (!existing) throw new Error(`Customer "${id}" not found`);

      if (body.routeId) {
        const route = db
          .prepare(`SELECT id FROM delivery_routes WHERE id = ? AND is_active = 1`)
          .get(body.routeId);
        if (!route) throw new Error(`Route "${body.routeId}" not found`);
      }

      const now = getIstNowIso();
      const openingPaise =
        body.openingBalance !== undefined ? parsePaise(body.openingBalance) : undefined;

      db.prepare(
        `UPDATE customers
         SET name = COALESCE(?, name),
             phone = COALESCE(?, phone),
             customer_type = COALESCE(?, customer_type),
             route_id = CASE WHEN ? THEN ? ELSE route_id END,
             address = COALESCE(?, address),
             opening_balance_paise = COALESCE(?, opening_balance_paise),
             is_active = COALESCE(?, is_active),
             updated_at = ?
         WHERE id = ?`
      ).run(
        body.name?.trim() ?? null,
        body.phone ?? null,
        body.customerType ?? null,
        body.routeId !== undefined ? 1 : 0,
        body.routeId ?? null,
        body.address ?? null,
        openingPaise ?? null,
        body.isActive === undefined ? null : body.isActive ? 1 : 0,
        now,
        id
      );

      const nextRow = db.prepare(`SELECT * FROM customers WHERE id = ?`).get(id);
      appendAuditLog(db, {
        actor,
        tableName: "customers",
        recordId: id,
        action: "UPDATE",
        oldData: existing,
        newData: nextRow,
      });
      return nextRow;
      })()
    );

    return NextResponse.json({ customer: updated });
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
        .prepare(`SELECT * FROM customers WHERE id = ? AND deleted_at IS NULL`)
        .get(id);
      if (!existing) throw new Error(`Customer "${id}" not found`);

      const now = getIstNowIso();
      db.prepare(
        `UPDATE customers SET is_active = 0, deleted_at = ?, updated_at = ? WHERE id = ?`
      ).run(now, now, id);
      appendAuditLog(db, {
        actor,
        tableName: "customers",
        recordId: id,
        action: "DELETE",
        oldData: existing,
        newData: null,
        reason: "Customer soft-deleted",
      });
      return { deleted: true, id };
      })()
    );

    return NextResponse.json(result);
  } catch (error) {
    return handleApiError(error);
  }
}

