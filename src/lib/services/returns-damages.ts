import type Database from "better-sqlite3";
import type { AuthActor } from "@/lib/auth/session";
import { getIstNowIso, isValidDateStr } from "@/lib/format/date";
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

export interface ReturnInput {
  returnDate: string;
  routeId?: string;
  customerId?: string;
  reason: string;
  items: Array<{
    productId: string;
    quantity: string | number;
  }>;
}

/**
 * Rule 7: Customer returns NEVER re-enter sellable stock automatically.
 * Recorded -> Inspected -> Approved -> stock re-entry.
 */
export function recordReturn(db: Database.Database, actor: AuthActor, input: ReturnInput) {
  if (!isValidDateStr(input.returnDate)) {
    throw new Error(`Invalid returnDate "${input.returnDate}"`);
  }
  if (!input.items.length) {
    throw new Error("Return must contain at least one item");
  }

  const tx = db.transaction(() => {
    if (input.routeId) {
      const route = db
        .prepare(`SELECT id FROM delivery_routes WHERE id = ? AND is_active = 1`)
        .get(input.routeId);
      if (!route) throw new Error(`Route "${input.routeId}" not found`);
    }
    if (input.customerId) {
      const cust = db
        .prepare(`SELECT id FROM customers WHERE id = ? AND is_active = 1`)
        .get(input.customerId);
      if (!cust) throw new Error(`Customer "${input.customerId}" not found`);
    }

    const now = getIstNowIso();
    const returnId = newId("ret");
    const docNumber = allocateDocNumber(db, "RETURN", "RET", input.returnDate, actor.id);

    let totalValuePaise = 0;
    const preparedItems: Array<{
      id: string;
      productId: string;
      qtyMilli: number;
      unitRatePaise: number;
      lineValuePaise: number;
    }> = [];

    for (const item of input.items) {
      const prod = db
        .prepare(`SELECT id FROM products WHERE id = ? AND is_active = 1`)
        .get(item.productId);
      if (!prod) throw new Error(`Product "${item.productId}" not found`);

      const qtyMilli = parseQtyMilli(item.quantity);
      if (qtyMilli <= 0) throw new Error("Return quantity must be greater than 0");

      const unitRatePaise = getEffectiveProductRatePaise(
        db,
        item.productId,
        input.returnDate,
        input.customerId
      );
      const lineValuePaise = multiplyQtyByRatePaise(qtyMilli, unitRatePaise);
      totalValuePaise += lineValuePaise;

      preparedItems.push({
        id: newId("reti"),
        productId: item.productId,
        qtyMilli,
        unitRatePaise,
        lineValuePaise,
      });
    }

    db.prepare(
      `INSERT INTO returns (
        id, doc_number, return_date, route_id, customer_id, reason, status, total_value_paise, created_at, updated_at, created_by
      ) VALUES (?, ?, ?, ?, ?, ?, 'RECORDED', ?, ?, ?, ?)`
    ).run(
      returnId,
      docNumber,
      input.returnDate,
      input.routeId ?? null,
      input.customerId ?? null,
      input.reason,
      totalValuePaise,
      now,
      now,
      actor.id
    );

    const insertItem = db.prepare(
      `INSERT INTO return_items (
        id, return_id, product_id, qty_milli, unit_rate_paise, line_value_paise, created_at, updated_at, created_by
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
    );
    for (const item of preparedItems) {
      insertItem.run(
        item.id,
        returnId,
        item.productId,
        item.qtyMilli,
        item.unitRatePaise,
        item.lineValuePaise,
        now,
        now,
        actor.id
      );
    }

    const result = {
      id: returnId,
      docNumber,
      returnDate: input.returnDate,
      status: "RECORDED",
      totalValue: formatPaise(totalValuePaise),
      items: preparedItems.map((i) => ({
        id: i.id,
        productId: i.productId,
        quantity: formatQty(i.qtyMilli),
        lineValue: formatPaise(i.lineValuePaise),
      })),
    };

    appendAuditLog(db, {
      actor,
      tableName: "returns",
      recordId: returnId,
      action: "INSERT",
      oldData: null,
      newData: result,
    });

    return result;
  });

  return tx();
}

export function inspectReturn(
  db: Database.Database,
  actor: AuthActor,
  returnId: string,
  input: { inspectionNotes: string; approvedForRestock: boolean }
) {
  const tx = db.transaction(() => {
    const existing = db
      .prepare(`SELECT * FROM returns WHERE id = ?`)
      .get(returnId) as { id: string; status: string } | undefined;
    if (!existing) throw new Error(`Return "${returnId}" not found`);
    if (existing.status !== "RECORDED") {
      throw new Error(`Return "${returnId}" must be RECORDED before inspection (current: ${existing.status})`);
    }

    const now = getIstNowIso();
    db.prepare(
      `UPDATE returns
       SET status = 'INSPECTED', inspection_notes = ?, approved_for_restock = ?, inspected_at = ?, inspected_by = ?, updated_at = ?
       WHERE id = ?`
    ).run(
      input.inspectionNotes,
      input.approvedForRestock ? 1 : 0,
      now,
      actor.id,
      now,
      returnId
    );

    const updated = db.prepare(`SELECT * FROM returns WHERE id = ?`).get(returnId);
    appendAuditLog(db, {
      actor,
      tableName: "returns",
      recordId: returnId,
      action: "UPDATE",
      oldData: existing,
      newData: updated,
      reason: input.inspectionNotes,
    });

    return updated;
  });

  return tx();
}

export function approveReturn(db: Database.Database, actor: AuthActor, returnId: string) {
  const tx = db.transaction(() => {
    const existing = db
      .prepare(`SELECT * FROM returns WHERE id = ?`)
      .get(returnId) as
      | { id: string; status: string; return_date: string; approved_for_restock: number }
      | undefined;
    if (!existing) throw new Error(`Return "${returnId}" not found`);
    if (existing.status !== "INSPECTED") {
      throw new Error(`Return "${returnId}" must be INSPECTED before approval (current: ${existing.status})`);
    }

    const items = db
      .prepare(`SELECT * FROM return_items WHERE return_id = ?`)
      .all(returnId) as Array<{ id: string; product_id: string; qty_milli: number }>;

    const now = getIstNowIso();
    const nextStatus = existing.approved_for_restock ? "APPROVED" : "REJECTED";

    db.prepare(
      `UPDATE returns SET status = ?, approved_at = ?, approved_by = ?, updated_at = ? WHERE id = ?`
    ).run(nextStatus, now, actor.id, now, returnId);

    if (existing.approved_for_restock) {
      const insertMovement = db.prepare(
        `INSERT INTO inventory_movements (
          id, product_id, category_code, movement_type, qty_delta_milli, unit_cost_paise, value_delta_paise,
          reference_type, reference_id, movement_date, is_reversal, created_at, updated_at, created_by
        ) VALUES (?, ?, 'IN', 'RETURN_RESTOCK_IN', ?, ?, ?, 'RETURN', ?, ?, 0, ?, ?, ?)`
      );

      for (const item of items) {
        const stockInfo = getDerivedStockAndAvgCost(db, item.product_id)[0];
        const unitCostPaise = stockInfo?.weightedAvgCostPaise ?? 0;
        const valDeltaPaise = multiplyQtyByRatePaise(item.qty_milli, unitCostPaise);
        insertMovement.run(
          newId("mov"),
          item.product_id,
          item.qty_milli,
          unitCostPaise,
          valDeltaPaise,
          returnId,
          existing.return_date,
          now,
          now,
          actor.id
        );
      }
    }

    const updated = db.prepare(`SELECT * FROM returns WHERE id = ?`).get(returnId);
    appendAuditLog(db, {
      actor,
      tableName: "returns",
      recordId: returnId,
      action: "UPDATE",
      oldData: existing,
      newData: updated,
      reason: existing.approved_for_restock ? "Return approved and restocked" : "Return rejected from restock",
    });

    return updated;
  });

  return tx();
}

export interface DamageInput {
  damageDate: string;
  routeId?: string;
  productId: string;
  batchRef?: string;
  quantity: string | number;
  reason: string;
}

/**
 * Rule 8: Damages — approval creates the stock-out movement; block duplicate entries.
 */
export function recordDamage(db: Database.Database, actor: AuthActor, input: DamageInput) {
  if (!isValidDateStr(input.damageDate)) {
    throw new Error(`Invalid damageDate "${input.damageDate}"`);
  }
  const batchRef = (input.batchRef ?? "DEFAULT").trim() || "DEFAULT";

  const tx = db.transaction(() => {
    const prod = db
      .prepare(`SELECT id FROM products WHERE id = ? AND is_active = 1`)
      .get(input.productId);
    if (!prod) throw new Error(`Product "${input.productId}" not found`);

    if (input.routeId) {
      const route = db
        .prepare(`SELECT id FROM delivery_routes WHERE id = ? AND is_active = 1`)
        .get(input.routeId);
      if (!route) throw new Error(`Route "${input.routeId}" not found`);
    }

    // Explicit duplicate prevention check (in addition to UNIQUE constraint)
    const dup = db
      .prepare(
        `SELECT id, doc_number FROM damages
         WHERE damage_date = ? AND COALESCE(route_id, '') = COALESCE(?, '') AND product_id = ? AND batch_ref = ? AND deleted_at IS NULL`
      )
      .get(input.damageDate, input.routeId ?? null, input.productId, batchRef) as
      | { id: string; doc_number: string }
      | undefined;

    if (dup) {
      throw new Error(
        `Duplicate damage entry blocked for date=${input.damageDate}, product=${input.productId}, batch=${batchRef} (existing: ${dup.doc_number})`
      );
    }

    const qtyMilli = parseQtyMilli(input.quantity);
    if (qtyMilli <= 0) throw new Error("Damage quantity must be greater than 0");

    const now = getIstNowIso();
    const damageId = newId("dmg");
    const docNumber = allocateDocNumber(db, "DAMAGE", "DMG", input.damageDate, actor.id);

    db.prepare(
      `INSERT INTO damages (
        id, doc_number, damage_date, route_id, product_id, batch_ref, qty_milli, loss_amount_paise, reason, status, created_at, updated_at, created_by
      ) VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?, 'PENDING', ?, ?, ?)`
    ).run(
      damageId,
      docNumber,
      input.damageDate,
      input.routeId ?? null,
      input.productId,
      batchRef,
      qtyMilli,
      input.reason,
      now,
      now,
      actor.id
    );

    const created = {
      id: damageId,
      docNumber,
      damageDate: input.damageDate,
      routeId: input.routeId ?? null,
      productId: input.productId,
      batchRef,
      quantity: formatQty(qtyMilli),
      status: "PENDING",
      reason: input.reason,
    };

    appendAuditLog(db, {
      actor,
      tableName: "damages",
      recordId: damageId,
      action: "INSERT",
      oldData: null,
      newData: created,
    });

    return created;
  });

  return tx();
}

export function approveDamage(
  db: Database.Database,
  actor: AuthActor,
  damageId: string,
  options?: { allowNegativeStock?: boolean; negativeOverrideReason?: string }
) {
  const tx = db.transaction(() => {
    const existing = db
      .prepare(`SELECT * FROM damages WHERE id = ?`)
      .get(damageId) as
      | {
          id: string;
          status: string;
          damage_date: string;
          product_id: string;
          qty_milli: number;
          reason: string;
        }
      | undefined;

    if (!existing) throw new Error(`Damage "${damageId}" not found`);
    if (existing.status !== "PENDING") {
      throw new Error(`Damage "${damageId}" is already ${existing.status}`);
    }

    const stockInfo = getDerivedStockAndAvgCost(db, existing.product_id)[0];
    const onHandMilli = stockInfo?.onHandMilli ?? 0;

    if (onHandMilli - existing.qty_milli < 0) {
      if (!options?.allowNegativeStock) {
        throw new Error(
          `Negative stock blocked for damage approval: available ${formatQty(onHandMilli)}, damage ${formatQty(existing.qty_milli)}`
        );
      }
      if (!actor.permissions.includes("inventory.override_negative")) {
        throw new Error(`Role ${actor.roleCode} lacks inventory.override_negative permission`);
      }
      if (!options.negativeOverrideReason?.trim()) {
        throw new Error("negativeOverrideReason is required");
      }
    }

    const unitCostPaise = stockInfo?.weightedAvgCostPaise ?? 0;
    const lossAmountPaise = multiplyQtyByRatePaise(existing.qty_milli, unitCostPaise);
    const now = getIstNowIso();

    db.prepare(
      `UPDATE damages
       SET status = 'APPROVED', loss_amount_paise = ?, approved_at = ?, approved_by = ?, updated_at = ?
       WHERE id = ?`
    ).run(lossAmountPaise, now, actor.id, now, damageId);

    db.prepare(
      `INSERT INTO inventory_movements (
        id, product_id, category_code, movement_type, qty_delta_milli, unit_cost_paise, value_delta_paise,
        reference_type, reference_id, movement_date, is_reversal, negative_override_reason, created_at, updated_at, created_by
      ) VALUES (?, ?, 'LESS', 'DAMAGE_OUT', ?, ?, ?, 'DAMAGE', ?, ?, 0, ?, ?, ?, ?)`
    ).run(
      newId("mov"),
      existing.product_id,
      -existing.qty_milli,
      unitCostPaise,
      -lossAmountPaise,
      damageId,
      existing.damage_date,
      options?.allowNegativeStock ? options.negativeOverrideReason ?? null : null,
      now,
      now,
      actor.id
    );

    const updated = db.prepare(`SELECT * FROM damages WHERE id = ?`).get(damageId);
    appendAuditLog(db, {
      actor,
      tableName: "damages",
      recordId: damageId,
      action: "UPDATE",
      oldData: existing,
      newData: updated,
      reason: "Damage approved and stock-out posted",
    });

    return updated;
  });

  return tx();
}

export function updateDamage(
  db: Database.Database,
  actor: AuthActor,
  damageId: string,
  input: { quantity?: string | number; reason?: string; batchRef?: string }
) {
  const tx = db.transaction(() => {
    const existing = db
      .prepare(`SELECT * FROM damages WHERE id = ? AND deleted_at IS NULL`)
      .get(damageId) as { id: string; status: string; qty_milli: number; reason: string; batch_ref: string } | undefined;
    if (!existing) throw new Error(`Damage "${damageId}" not found`);
    if (existing.status !== "PENDING") {
      throw new Error(`Cannot edit ${existing.status} damage; cancel/reverse it instead`);
    }

    const qtyMilli =
      input.quantity !== undefined ? parseQtyMilli(input.quantity) : existing.qty_milli;
    if (qtyMilli <= 0) throw new Error("Damage quantity must be greater than 0");

    const now = getIstNowIso();
    db.prepare(
      `UPDATE damages SET qty_milli = ?, reason = COALESCE(?, reason), batch_ref = COALESCE(?, batch_ref), updated_at = ? WHERE id = ?`
    ).run(qtyMilli, input.reason?.trim() ?? null, input.batchRef?.trim() ?? null, now, damageId);

    const updated = db.prepare(`SELECT * FROM damages WHERE id = ?`).get(damageId);
    appendAuditLog(db, {
      actor,
      tableName: "damages",
      recordId: damageId,
      action: "UPDATE",
      oldData: existing,
      newData: updated,
    });
    return updated;
  });

  return tx();
}

export function cancelDamage(
  db: Database.Database,
  actor: AuthActor,
  damageId: string,
  reason: string = "Damage entry cancelled"
) {
  const tx = db.transaction(() => {
    const existing = db
      .prepare(`SELECT * FROM damages WHERE id = ? AND deleted_at IS NULL`)
      .get(damageId) as { id: string; status: string; damage_date: string } | undefined;
    if (!existing) throw new Error(`Damage "${damageId}" not found`);

    if (existing.status === "APPROVED") {
      reverseReferenceMovements(db, actor, {
        referenceType: "DAMAGE",
        referenceId: damageId,
        movementDate: existing.damage_date,
        reason,
      });
    }

    const now = getIstNowIso();
    db.prepare(`UPDATE damages SET deleted_at = ?, status = 'REJECTED', updated_at = ? WHERE id = ?`).run(
      now,
      now,
      damageId
    );
    appendAuditLog(db, {
      actor,
      tableName: "damages",
      recordId: damageId,
      action: "DELETE",
      oldData: existing,
      newData: null,
      reason,
    });
    return { deleted: true, id: damageId };
  });

  return tx();
}

export function cancelReturn(
  db: Database.Database,
  actor: AuthActor,
  returnId: string,
  reason: string = "Return entry cancelled"
) {
  const tx = db.transaction(() => {
    const existing = db
      .prepare(`SELECT * FROM returns WHERE id = ? AND deleted_at IS NULL`)
      .get(returnId) as { id: string; status: string; return_date: string; approved_for_restock: number } | undefined;
    if (!existing) throw new Error(`Return "${returnId}" not found`);

    if (existing.status === "APPROVED" && existing.approved_for_restock) {
      reverseReferenceMovements(db, actor, {
        referenceType: "RETURN",
        referenceId: returnId,
        movementDate: existing.return_date,
        reason,
      });
    }

    const now = getIstNowIso();
    db.prepare(`UPDATE returns SET deleted_at = ?, status = 'REJECTED', updated_at = ? WHERE id = ?`).run(
      now,
      now,
      returnId
    );
    appendAuditLog(db, {
      actor,
      tableName: "returns",
      recordId: returnId,
      action: "DELETE",
      oldData: existing,
      newData: null,
      reason,
    });
    return { deleted: true, id: returnId };
  });

  return tx();
}

