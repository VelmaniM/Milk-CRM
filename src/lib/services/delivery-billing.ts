import type Database from "better-sqlite3";
import type { AuthActor } from "@/lib/auth/session";
import { getIstNowIso, getMonthDateRange, isValidDateStr } from "@/lib/format/date";
import {
  formatPaise,
  formatQty,
  multiplyQtyByRatePaise,
  parseQtyMilli,
} from "@/lib/format/decimal";
import {
  allocateDocNumber,
  appendAuditLog,
  getDerivedStockAndAvgCost,
  getEffectiveProductRatePaise,
  newId,
  reverseReferenceMovements,
} from "@/lib/services/shared";

export interface DailyDeliveryInput {
  deliveryDate: string;
  routeId: string;
  customerId: string;
  allowNegativeStock?: boolean;
  negativeOverrideReason?: string;
  items: Array<{
    productId: string;
    plannedQty: string | number;
    deliveredQty: string | number;
    notDeliveredQty?: string | number;
    notDeliveredReason?: string;
  }>;
}

export function recordDailyDelivery(
  db: Database.Database,
  actor: AuthActor,
  input: DailyDeliveryInput
) {
  if (!isValidDateStr(input.deliveryDate)) {
    throw new Error(`Invalid deliveryDate "${input.deliveryDate}"`);
  }
  if (!input.items.length) {
    throw new Error("Delivery must contain at least one item");
  }
  if (input.allowNegativeStock) {
    if (!actor.permissions.includes("inventory.override_negative")) {
      throw new Error(`Role ${actor.roleCode} lacks inventory.override_negative permission`);
    }
    if (!input.negativeOverrideReason?.trim()) {
      throw new Error("negativeOverrideReason is required when overriding negative stock");
    }
  }

  const tx = db.transaction(() => {
    const route = db
      .prepare(`SELECT id FROM delivery_routes WHERE id = ? AND is_active = 1 AND deleted_at IS NULL`)
      .get(input.routeId);
    if (!route) throw new Error(`Route "${input.routeId}" not found`);

    const customer = db
      .prepare(`SELECT id FROM customers WHERE id = ? AND is_active = 1 AND deleted_at IS NULL`)
      .get(input.customerId);
    if (!customer) throw new Error(`Customer "${input.customerId}" not found`);

    const now = getIstNowIso();
    const deliveryId = newId("del");
    const docNumber = allocateDocNumber(db, "DELIVERY", "DEL", input.deliveryDate, actor.id);

    const preparedItems: Array<{
      id: string;
      productId: string;
      plannedQtyMilli: number;
      deliveredQtyMilli: number;
      notDeliveredQtyMilli: number;
      unitRatePaise: number;
      billableAmountPaise: number;
      unitCogsPaise: number;
      cogsPaise: number;
      notDeliveredReason: string;
    }> = [];

    for (const item of input.items) {
      const prod = db
        .prepare(`SELECT id, name FROM products WHERE id = ? AND is_active = 1 AND deleted_at IS NULL`)
        .get(item.productId) as { id: string; name: string } | undefined;
      if (!prod) throw new Error(`Product "${item.productId}" not found`);

      const plannedMilli = parseQtyMilli(item.plannedQty);
      const deliveredMilli = parseQtyMilli(item.deliveredQty);
      const notDeliveredMilli =
        item.notDeliveredQty !== undefined
          ? parseQtyMilli(item.notDeliveredQty)
          : plannedMilli - deliveredMilli;

      if (plannedMilli < 0 || deliveredMilli < 0 || notDeliveredMilli < 0) {
        throw new Error("Delivery quantities cannot be negative");
      }
      if (deliveredMilli + notDeliveredMilli !== plannedMilli) {
        throw new Error(
          `deliveredQty + notDeliveredQty must equal plannedQty for product ${prod.name}`
        );
      }

      if (deliveredMilli > 0) {
        const stockInfo = getDerivedStockAndAvgCost(db, item.productId)[0];
        const onHandMilli = stockInfo?.onHandMilli ?? 0;
        if (onHandMilli - deliveredMilli < 0 && !input.allowNegativeStock) {
          throw new Error(
            `Negative stock blocked for ${prod.name}: available ${formatQty(onHandMilli)}, delivered ${formatQty(deliveredMilli)}`
          );
        }
      }

      const unitRatePaise = getEffectiveProductRatePaise(
        db,
        item.productId,
        input.deliveryDate,
        input.customerId
      );
      // Rule 9: Not-delivered items are NEVER counted as sales/billable
      const billableAmountPaise = multiplyQtyByRatePaise(deliveredMilli, unitRatePaise);
      const stockInfo = getDerivedStockAndAvgCost(db, item.productId)[0];
      const unitCogsPaise = stockInfo?.weightedAvgCostPaise ?? 0;
      const cogsPaise = multiplyQtyByRatePaise(deliveredMilli, unitCogsPaise);

      preparedItems.push({
        id: newId("deli"),
        productId: item.productId,
        plannedQtyMilli: plannedMilli,
        deliveredQtyMilli: deliveredMilli,
        notDeliveredQtyMilli: notDeliveredMilli,
        unitRatePaise,
        billableAmountPaise,
        unitCogsPaise,
        cogsPaise,
        notDeliveredReason: item.notDeliveredReason ?? "",
      });
    }

    db.prepare(
      `INSERT INTO daily_deliveries (
        id, doc_number, delivery_date, route_id, customer_id, status, created_at, updated_at, created_by
      ) VALUES (?, ?, ?, ?, ?, 'RECORDED', ?, ?, ?)`
    ).run(deliveryId, docNumber, input.deliveryDate, input.routeId, input.customerId, now, now, actor.id);

    const insertItem = db.prepare(
      `INSERT INTO daily_delivery_items (
        id, delivery_id, product_id, planned_qty_milli, delivered_qty_milli, not_delivered_qty_milli,
        unit_rate_paise, billable_amount_paise, cogs_paise, not_delivered_reason, created_at, updated_at, created_by
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    );
    const insertMovement = db.prepare(
      `INSERT INTO inventory_movements (
        id, product_id, category_code, movement_type, qty_delta_milli, unit_cost_paise, value_delta_paise,
        reference_type, reference_id, movement_date, is_reversal, negative_override_reason, created_at, updated_at, created_by
      ) VALUES (?, ?, 'HAND', 'DELIVERY_OUT', ?, ?, ?, 'DELIVERY', ?, ?, 0, ?, ?, ?, ?)`
    );

    for (const item of preparedItems) {
      insertItem.run(
        item.id,
        deliveryId,
        item.productId,
        item.plannedQtyMilli,
        item.deliveredQtyMilli,
        item.notDeliveredQtyMilli,
        item.unitRatePaise,
        item.billableAmountPaise,
        item.cogsPaise,
        item.notDeliveredReason,
        now,
        now,
        actor.id
      );

      // Only delivered quantity leaves stock as sale/delivery; not-delivered never counts as sales!
      if (item.deliveredQtyMilli > 0) {
        insertMovement.run(
          newId("mov"),
          item.productId,
          -item.deliveredQtyMilli,
          item.unitCogsPaise,
          -item.cogsPaise,
          deliveryId,
          input.deliveryDate,
          input.allowNegativeStock ? input.negativeOverrideReason ?? null : null,
          now,
          now,
          actor.id
        );
      }
    }

    const result = {
      id: deliveryId,
      docNumber,
      deliveryDate: input.deliveryDate,
      routeId: input.routeId,
      customerId: input.customerId,
      status: "RECORDED",
      items: preparedItems.map((i) => ({
        id: i.id,
        productId: i.productId,
        plannedQty: formatQty(i.plannedQtyMilli),
        deliveredQty: formatQty(i.deliveredQtyMilli),
        notDeliveredQty: formatQty(i.notDeliveredQtyMilli),
        unitRate: formatPaise(i.unitRatePaise),
        billableAmount: formatPaise(i.billableAmountPaise),
      })),
    };

    appendAuditLog(db, {
      actor,
      tableName: "daily_deliveries",
      recordId: deliveryId,
      action: "INSERT",
      oldData: null,
      newData: result,
    });

    return result;
  });

  return tx();
}

export function reconcileDailyDelivery(
  db: Database.Database,
  actor: AuthActor,
  deliveryId: string,
  reconciliationNote: string
) {
  const tx = db.transaction(() => {
    const existing = db
      .prepare(`SELECT * FROM daily_deliveries WHERE id = ?`)
      .get(deliveryId) as Record<string, unknown> | undefined;
    if (!existing) throw new Error(`Delivery "${deliveryId}" not found`);
    if (existing.status === "RECONCILED") {
      throw new Error(`Delivery "${deliveryId}" is already reconciled`);
    }

    const now = getIstNowIso();
    db.prepare(
      `UPDATE daily_deliveries
       SET status = 'RECONCILED', reconciled_at = ?, reconciled_by = ?, reconciliation_note = ?, updated_at = ?
       WHERE id = ?`
    ).run(now, actor.id, reconciliationNote, now, deliveryId);

    const updated = db.prepare(`SELECT * FROM daily_deliveries WHERE id = ?`).get(deliveryId);
    appendAuditLog(db, {
      actor,
      tableName: "daily_deliveries",
      recordId: deliveryId,
      action: "UPDATE",
      oldData: existing,
      newData: updated,
      reason: reconciliationNote,
    });

    return updated;
  });

  return tx();
}

export interface MonthlyBillingInput {
  customerId: string;
  billingMonth: string; // YYYY-MM
  discount?: string | number;
}

type PartialDeliveryMode = "BILL_ACTUAL_DELIVERED_QTY" | "SKIP_PARTIAL" | "FULL_IF_PARTIAL";

function getPartialDeliveryMode(db: Database.Database): PartialDeliveryMode {
  const row = db
    .prepare(`SELECT value_json FROM app_settings WHERE key = 'billing.partial_delivery_rule'`)
    .get() as { value_json: string } | undefined;
  if (!row) return "BILL_ACTUAL_DELIVERED_QTY";
  try {
    const parsed = JSON.parse(row.value_json) as { mode?: PartialDeliveryMode };
    return parsed.mode ?? "BILL_ACTUAL_DELIVERED_QTY";
  } catch {
    return "BILL_ACTUAL_DELIVERED_QTY";
  }
}

/**
 * Rule 4:
 * Monthly bill = Daily Quantity x Product Rate x Actual Billable Delivery Days.
 * - Calculated per delivery date using rate and quantity effective that day.
 * - Never multiplied by calendar days.
 * - Excludes paused days and approved non-billable days.
 * - Partial deliveries follow configurable rule (billing.partial_delivery_rule).
 * - Idempotent per (customerId, billingMonth); returns existing invoice if already created!
 */
export function generateMonthlyInvoice(
  db: Database.Database,
  actor: AuthActor,
  input: MonthlyBillingInput
) {
  const { startDate, endDate, days } = getMonthDateRange(input.billingMonth);

  const tx = db.transaction(() => {
    const customer = db
      .prepare(`SELECT id, name FROM customers WHERE id = ? AND is_active = 1 AND deleted_at IS NULL`)
      .get(input.customerId) as { id: string; name: string } | undefined;
    if (!customer) throw new Error(`Customer "${input.customerId}" not found`);

    // Idempotency check per customer + month
    const existing = db
      .prepare(`SELECT * FROM monthly_invoices WHERE customer_id = ? AND billing_month = ? AND deleted_at IS NULL`)
      .get(input.customerId, input.billingMonth) as
      | {
          id: string;
          invoice_number: string;
          customer_id: string;
          billing_month: string;
          billable_days: number;
          total_qty_milli: number;
          subtotal_paise: number;
          discount_paise: number;
          gst_paise: number;
          total_amount_paise: number;
          status: string;
        }
      | undefined;

    if (existing) {
      const existingLines = db
        .prepare(`SELECT * FROM monthly_invoice_lines WHERE invoice_id = ? ORDER BY delivery_date ASC`)
        .all(existing.id);
      return {
        idempotentHit: true,
        invoice: {
          id: existing.id,
          invoiceNumber: existing.invoice_number,
          customerId: existing.customer_id,
          billingMonth: existing.billing_month,
          billableDays: existing.billable_days,
          totalQty: formatQty(existing.total_qty_milli),
          subtotal: formatPaise(existing.subtotal_paise),
          discount: formatPaise(existing.discount_paise),
          gst: formatPaise(existing.gst_paise),
          totalAmount: formatPaise(existing.total_amount_paise),
          status: existing.status,
          lines: existingLines,
        },
      };
    }

    const partialMode = getPartialDeliveryMode(db);
    const pauses = db
      .prepare(
        `SELECT pause_start, pause_end FROM subscription_pauses
         WHERE customer_id = ? AND pause_end >= ? AND pause_start <= ?`
      )
      .all(input.customerId, startDate, endDate) as Array<{ pause_start: string; pause_end: string }>;

    const nonBillableSet = new Set(
      (
        db
          .prepare(
            `SELECT non_billable_date FROM non_billable_days
             WHERE non_billable_date BETWEEN ? AND ?`
          )
          .all(startDate, endDate) as Array<{ non_billable_date: string }>
      ).map((r) => r.non_billable_date)
    );

    const isPausedOn = (d: string) => pauses.some((p) => d >= p.pause_start && d <= p.pause_end);

    const lineRows: Array<{
      deliveryDate: string;
      productId: string;
      qtyMilli: number;
      ratePaise: number;
      lineAmountPaise: number;
      sourceType: "DELIVERY" | "SUBSCRIPTION";
    }> = [];

    const billableDaySet = new Set<string>();

    for (const day of days) {
      if (isPausedOn(day) || nonBillableSet.has(day)) {
        continue;
      }

      const dayDeliveries = db
        .prepare(
          `SELECT ddi.product_id, ddi.planned_qty_milli, ddi.delivered_qty_milli
           FROM daily_deliveries dd
           JOIN daily_delivery_items ddi ON ddi.delivery_id = dd.id
           WHERE dd.customer_id = ? AND dd.delivery_date = ? AND dd.deleted_at IS NULL`
        )
        .all(input.customerId, day) as Array<{
        product_id: string;
        planned_qty_milli: number;
        delivered_qty_milli: number;
      }>;

      if (!dayDeliveries.length) {
        // Only actual billable delivery records count — never multiply by calendar days!
        continue;
      }

      for (const delItem of dayDeliveries) {
        let billQtyMilli = delItem.delivered_qty_milli;
        const isPartial =
          delItem.delivered_qty_milli > 0 && delItem.delivered_qty_milli < delItem.planned_qty_milli;

        if (isPartial) {
          if (partialMode === "SKIP_PARTIAL") {
            billQtyMilli = 0;
          } else if (partialMode === "FULL_IF_PARTIAL") {
            billQtyMilli = delItem.planned_qty_milli;
          }
        }

        if (billQtyMilli <= 0) continue;

        const ratePaise = getEffectiveProductRatePaise(db, delItem.product_id, day, input.customerId);
        const lineAmountPaise = multiplyQtyByRatePaise(billQtyMilli, ratePaise);

        billableDaySet.add(day);
        lineRows.push({
          deliveryDate: day,
          productId: delItem.product_id,
          qtyMilli: billQtyMilli,
          ratePaise,
          lineAmountPaise,
          sourceType: "DELIVERY",
        });
      }
    }

    const totalQtyMilli = lineRows.reduce((s, r) => s + r.qtyMilli, 0);
    const subtotalPaise = lineRows.reduce((s, r) => s + r.lineAmountPaise, 0);
    const discountPaise =
      input.discount !== undefined ? Math.min(subtotalPaise, Math.max(0, Math.round(Number(input.discount) * 100))) : 0;
    const gstPaise = 0;
    const totalAmountPaise = Math.max(0, subtotalPaise - discountPaise + gstPaise);

    const now = getIstNowIso();
    const invoiceId = newId("inv");
    const invoiceNumber = allocateDocNumber(db, "INVOICE", "INV", endDate, actor.id);

    db.prepare(
      `INSERT INTO monthly_invoices (
        id, invoice_number, customer_id, billing_month, billable_days, total_qty_milli,
        subtotal_paise, discount_paise, gst_paise, total_amount_paise, status, created_at, updated_at, created_by
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'DRAFT', ?, ?, ?)`
    ).run(
      invoiceId,
      invoiceNumber,
      input.customerId,
      input.billingMonth,
      billableDaySet.size,
      totalQtyMilli,
      subtotalPaise,
      discountPaise,
      gstPaise,
      totalAmountPaise,
      now,
      now,
      actor.id
    );

    const insertLine = db.prepare(
      `INSERT INTO monthly_invoice_lines (
        id, invoice_id, delivery_date, product_id, qty_milli, rate_paise, line_amount_paise, source_type, created_at, updated_at, created_by
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    );
    for (const line of lineRows) {
      insertLine.run(
        newId("invl"),
        invoiceId,
        line.deliveryDate,
        line.productId,
        line.qtyMilli,
        line.ratePaise,
        line.lineAmountPaise,
        line.sourceType,
        now,
        now,
        actor.id
      );
    }

    const invoice = {
      id: invoiceId,
      invoiceNumber,
      customerId: input.customerId,
      billingMonth: input.billingMonth,
      billableDays: billableDaySet.size,
      totalQty: formatQty(totalQtyMilli),
      subtotal: formatPaise(subtotalPaise),
      discount: formatPaise(discountPaise),
      gst: formatPaise(gstPaise),
      totalAmount: formatPaise(totalAmountPaise),
      status: "DRAFT",
      lines: lineRows.map((l) => ({
        deliveryDate: l.deliveryDate,
        productId: l.productId,
        qty: formatQty(l.qtyMilli),
        rate: formatPaise(l.ratePaise),
        lineAmount: formatPaise(l.lineAmountPaise),
      })),
    };

    appendAuditLog(db, {
      actor,
      tableName: "monthly_invoices",
      recordId: invoiceId,
      action: "INSERT",
      oldData: null,
      newData: invoice,
    });

    return { idempotentHit: false, invoice };
  });

  return tx();
}

export function finalizeMonthlyInvoice(
  db: Database.Database,
  actor: AuthActor,
  invoiceId: string
) {
  const tx = db.transaction(() => {
    const existing = db
      .prepare(`SELECT * FROM monthly_invoices WHERE id = ?`)
      .get(invoiceId) as { id: string; status: string } | undefined;
    if (!existing) throw new Error(`Invoice "${invoiceId}" not found`);
    if (existing.status === "FINALIZED") {
      throw new Error("Finalized monthly invoice is immutable and already finalized");
    }

    const now = getIstNowIso();
    db.prepare(
      `UPDATE monthly_invoices
       SET status = 'FINALIZED', finalized_at = ?, finalized_by = ?, updated_at = ?
       WHERE id = ?`
    ).run(now, actor.id, now, invoiceId);

    const updated = db.prepare(`SELECT * FROM monthly_invoices WHERE id = ?`).get(invoiceId);
    appendAuditLog(db, {
      actor,
      tableName: "monthly_invoices",
      recordId: invoiceId,
      action: "UPDATE",
      oldData: existing,
      newData: updated,
      reason: "Invoice finalized and locked",
    });

    return updated;
  });

  return tx();
}

export function cancelDelivery(
  db: Database.Database,
  actor: AuthActor,
  deliveryId: string,
  reason: string = "Delivery cancelled"
) {
  const tx = db.transaction(() => {
    const existing = db
      .prepare(`SELECT * FROM daily_deliveries WHERE id = ? AND deleted_at IS NULL`)
      .get(deliveryId) as { id: string; delivery_date: string } | undefined;
    if (!existing) throw new Error(`Delivery "${deliveryId}" not found`);

    reverseReferenceMovements(db, actor, {
      referenceType: "DELIVERY",
      referenceId: deliveryId,
      movementDate: existing.delivery_date,
      reason,
    });

    const now = getIstNowIso();
    db.prepare(`UPDATE daily_deliveries SET deleted_at = ?, updated_at = ? WHERE id = ?`).run(
      now,
      now,
      deliveryId
    );
    const updated = db.prepare(`SELECT * FROM daily_deliveries WHERE id = ?`).get(deliveryId);
    appendAuditLog(db, {
      actor,
      tableName: "daily_deliveries",
      recordId: deliveryId,
      action: "DELETE",
      oldData: existing,
      newData: updated,
      reason,
    });
    return { deleted: true, id: deliveryId };
  });

  return tx();
}

export function deleteDraftInvoice(db: Database.Database, actor: AuthActor, invoiceId: string) {
  const tx = db.transaction(() => {
    const existing = db
      .prepare(`SELECT * FROM monthly_invoices WHERE id = ? AND deleted_at IS NULL`)
      .get(invoiceId) as { id: string; status: string } | undefined;
    if (!existing) throw new Error(`Invoice "${invoiceId}" not found`);
    if (existing.status === "FINALIZED") {
      throw new Error("Finalized monthly invoice is immutable and cannot be deleted");
    }

    const now = getIstNowIso();
    db.prepare(`UPDATE monthly_invoices SET deleted_at = ?, updated_at = ? WHERE id = ?`).run(
      now,
      now,
      invoiceId
    );
    appendAuditLog(db, {
      actor,
      tableName: "monthly_invoices",
      recordId: invoiceId,
      action: "DELETE",
      oldData: existing,
      newData: null,
      reason: "Draft invoice deleted",
    });
    return { deleted: true, id: invoiceId };
  });

  return tx();
}

