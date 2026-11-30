import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireAuth } from "@/lib/auth/session";
import { getDb } from "@/lib/db/sqlite";
import { getIstNowIso, getIstToday, isValidDateStr } from "@/lib/format/date";
import { parsePaise, parseQtyMilli } from "@/lib/format/decimal";
import { handleApiError } from "@/lib/http/response";
import { cachedRead, enforceTrafficControl, runSerializedWrite } from "@/lib/http/traffic-control";
import { listCustomers } from "@/lib/services/crm-queries";
import { appendAuditLog, newId } from "@/lib/services/shared";

const createCustomerSchema = z.object({
  code: z.string().min(2).max(30).optional(),
  name: z.string().min(2).max(120),
  phone: z.string().optional(),
  customerType: z.enum(["MONTHLY_SUBSCRIBER", "SHOP", "WALK_IN"]),
  routeId: z.string().optional(),
  address: z.string().optional(),
  openingBalance: z.union([z.string(), z.number()]).optional(),
  subscription: z
    .object({
      productId: z.string().min(1),
      dailyQty: z.union([z.string(), z.number()]),
      effectiveFrom: z.string().optional(),
    })
    .optional(),
});

export async function GET(req: NextRequest) {
  try {
    enforceTrafficControl(req, "read");
    const db = getDb();
    requireAuth(req, db, "masters.read");
    const today = getIstToday();
    const from = req.nextUrl.searchParams.get("from") ?? `${today.slice(0, 7)}-01`;
    const to = req.nextUrl.searchParams.get("to") ?? today;

    const customers = await cachedRead(db, `customers:${from}:${to}`, () =>
      listCustomers(db, from, to)
    );
    return NextResponse.json({ customers });
  } catch (error) {
    return handleApiError(error);
  }
}

export async function POST(req: NextRequest) {
  try {
    enforceTrafficControl(req, "write");
    const db = getDb();
    const actor = requireAuth(req, db, "masters.write");
    const body = createCustomerSchema.parse(await req.json());

    const created = await runSerializedWrite(() =>
      db.transaction(() => {
        if (body.routeId) {
          const route = db
            .prepare(`SELECT id FROM delivery_routes WHERE id = ? AND is_active = 1`)
            .get(body.routeId);
          if (!route) throw new Error(`Route "${body.routeId}" not found`);
        }

        const now = getIstNowIso();
        const today = getIstToday();
        const id = newId("cust");
        const count = (db.prepare(`SELECT COUNT(*) as c FROM customers`).get() as { c: number }).c;
        const code = (body.code ?? `CUS${String(count + 1).padStart(3, "0")}`).trim().toUpperCase();
        const openingPaise =
          body.openingBalance !== undefined ? parsePaise(body.openingBalance) : 0;

        db.prepare(
          `INSERT INTO customers (id, code, name, phone, customer_type, route_id, address, opening_balance_paise, is_active, created_at, updated_at, created_by)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?)`
        ).run(
          id,
          code,
          body.name.trim(),
          body.phone ?? "",
          body.customerType,
          body.routeId ?? null,
          body.address ?? "",
          openingPaise,
          now,
          now,
          actor.id
        );

        if (body.subscription) {
          const prod = db
            .prepare(`SELECT id FROM products WHERE id = ? AND is_active = 1`)
            .get(body.subscription.productId);
          if (!prod) throw new Error(`Product "${body.subscription.productId}" not found`);

          const eff = body.subscription.effectiveFrom ?? today;
          if (!isValidDateStr(eff)) throw new Error(`Invalid subscription effectiveFrom "${eff}"`);
          const qtyMilli = parseQtyMilli(body.subscription.dailyQty);
          if (qtyMilli <= 0) throw new Error("Subscription dailyQty must be greater than 0");

          db.prepare(
            `INSERT INTO customer_subscriptions (id, customer_id, product_id, daily_qty_milli, effective_from, is_active, created_at, updated_at, created_by)
             VALUES (?, ?, ?, ?, ?, 1, ?, ?, ?)`
          ).run(newId("sub"), id, body.subscription.productId, qtyMilli, eff, now, now, actor.id);
        }

        const row = db.prepare(`SELECT * FROM customers WHERE id = ?`).get(id);
        appendAuditLog(db, {
          actor,
          tableName: "customers",
          recordId: id,
          action: "INSERT",
          oldData: null,
          newData: row,
        });
        return row;
      })()
    );

    return NextResponse.json({ customer: created }, { status: 201 });
  } catch (error) {
    return handleApiError(error);
  }
}
