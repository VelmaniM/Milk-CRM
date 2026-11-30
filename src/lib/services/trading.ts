import type Database from "better-sqlite3";
import type { AuthActor } from "@/lib/auth/session";
import { getIstNowIso, isValidDateStr } from "@/lib/format/date";
import {
  formatPaise,
  formatQty,
  multiplyQtyByRatePaise,
  parsePaise,
  parseQtyMilli,
} from "@/lib/format/decimal";
import {
  allocateDocNumber,
  appendAuditLog,
  getDerivedStockAndAvgCost,
  newId,
  reverseReferenceMovements,
} from "@/lib/services/shared";

export interface PurchaseInput {
  supplierId: string;
  purchaseDate: string;
  categoryCode?: string;
  notes?: string;
  items: Array<{
    productId: string;
    quantity: string | number;
    unitCost: string | number;
  }>;
}

export function recordPurchase(
  db: Database.Database,
  actor: AuthActor,
  input: PurchaseInput
) {
  if (!isValidDateStr(input.purchaseDate)) {
    throw new Error(`Invalid purchaseDate "${input.purchaseDate}"`);
  }
  if (!input.items.length) {
    throw new Error("Purchase must contain at least one item");
  }

  const categoryCode = (input.categoryCode ?? "IN").trim().toUpperCase();

  const tx = db.transaction(() => {
    const supplier = db
      .prepare(`SELECT id FROM suppliers WHERE id = ? AND is_active = 1 AND deleted_at IS NULL`)
      .get(input.supplierId);
    if (!supplier) {
      throw new Error(`Supplier "${input.supplierId}" not found`);
    }

    const cat = db
      .prepare(`SELECT code FROM stock_categories WHERE code = ? AND is_active = 1`)
      .get(categoryCode);
    if (!cat) {
      throw new Error(`Stock category "${categoryCode}" not found`);
    }

    const now = getIstNowIso();
    const purchaseId = newId("pur");
    const docNumber = allocateDocNumber(db, "PURCHASE", "PUR", input.purchaseDate, actor.id);

    let totalAmountPaise = 0;
    const preparedItems: Array<{
      id: string;
      productId: string;
      qtyMilli: number;
      unitCostPaise: number;
      lineTotalPaise: number;
    }> = [];

    for (const item of input.items) {
      const product = db
        .prepare(`SELECT id FROM products WHERE id = ? AND is_active = 1 AND deleted_at IS NULL`)
        .get(item.productId);
      if (!product) {
        throw new Error(`Product "${item.productId}" not found`);
      }

      const qtyMilli = parseQtyMilli(item.quantity);
      if (qtyMilli <= 0) {
        throw new Error("Purchase item quantity must be greater than 0");
      }
      const unitCostPaise = parsePaise(item.unitCost);
      if (unitCostPaise < 0) {
        throw new Error("Purchase unitCost cannot be negative");
      }

      const lineTotalPaise = multiplyQtyByRatePaise(qtyMilli, unitCostPaise);
      totalAmountPaise += lineTotalPaise;
      preparedItems.push({
        id: newId("puri"),
        productId: item.productId,
        qtyMilli,
        unitCostPaise,
        lineTotalPaise,
      });
    }

    db.prepare(
      `INSERT INTO purchases (
        id, doc_number, supplier_id, purchase_date, category_code, total_amount_paise, status, notes, created_at, updated_at, created_by
      ) VALUES (?, ?, ?, ?, ?, ?, 'CONFIRMED', ?, ?, ?, ?)`
    ).run(
      purchaseId,
      docNumber,
      input.supplierId,
      input.purchaseDate,
      categoryCode,
      totalAmountPaise,
      input.notes ?? "",
      now,
      now,
      actor.id
    );

    const insertItem = db.prepare(
      `INSERT INTO purchase_items (
        id, purchase_id, product_id, qty_milli, unit_cost_paise, line_total_paise, created_at, updated_at, created_by
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
    );
    const insertMovement = db.prepare(
      `INSERT INTO inventory_movements (
        id, product_id, category_code, movement_type, qty_delta_milli, unit_cost_paise, value_delta_paise,
        reference_type, reference_id, movement_date, is_reversal, created_at, updated_at, created_by
      ) VALUES (?, ?, ?, 'PURCHASE_IN', ?, ?, ?, 'PURCHASE', ?, ?, 0, ?, ?, ?)`
    );

    for (const item of preparedItems) {
      insertItem.run(
        item.id,
        purchaseId,
        item.productId,
        item.qtyMilli,
        item.unitCostPaise,
        item.lineTotalPaise,
        now,
        now,
        actor.id
      );
      insertMovement.run(
        newId("mov"),
        item.productId,
        categoryCode,
        item.qtyMilli,
        item.unitCostPaise,
        item.lineTotalPaise,
        purchaseId,
        input.purchaseDate,
        now,
        now,
        actor.id
      );
    }

    const result = {
      id: purchaseId,
      docNumber,
      supplierId: input.supplierId,
      purchaseDate: input.purchaseDate,
      categoryCode,
      totalAmount: formatPaise(totalAmountPaise),
      items: preparedItems.map((i) => ({
        id: i.id,
        productId: i.productId,
        quantity: formatQty(i.qtyMilli),
        unitCost: formatPaise(i.unitCostPaise),
        lineTotal: formatPaise(i.lineTotalPaise),
      })),
    };

    appendAuditLog(db, {
      actor,
      tableName: "purchases",
      recordId: purchaseId,
      action: "INSERT",
      oldData: null,
      newData: result,
    });

    return result;
  });

  return tx();
}


export interface SaleInput {
  saleDate: string;
  customerId?: string;
  routeId?: string;
  paymentMode: "CASH" | "GPAY" | "CREDIT";
  categoryCode?: string;
  allowNegativeStock?: boolean;
  negativeOverrideReason?: string;
  notes?: string;
  items: Array<{
    productId: string;
    quantity: string | number;
    unitPrice?: string | number;
  }>;
}

export function recordSale(
  db: Database.Database,
  actor: AuthActor,
  input: SaleInput
) {
  if (!isValidDateStr(input.saleDate)) {
    throw new Error(`Invalid saleDate "${input.saleDate}"`);
  }
  if (!input.items.length) {
    throw new Error("Sale must contain at least one item");
  }
  if (input.allowNegativeStock) {
    if (!actor.permissions.includes("inventory.override_negative")) {
      throw new Error(`Role ${actor.roleCode} is not authorized to override negative stock`);
    }
    if (!input.negativeOverrideReason?.trim()) {
      throw new Error("negativeOverrideReason is required when overriding negative stock");
    }
  }

  const categoryCode = (input.categoryCode ?? "HAND").trim().toUpperCase();

  const tx = db.transaction(() => {
    if (input.customerId) {
      const cust = db
        .prepare(`SELECT id FROM customers WHERE id = ? AND is_active = 1 AND deleted_at IS NULL`)
        .get(input.customerId);
      if (!cust) throw new Error(`Customer "${input.customerId}" not found`);
    }
    if (input.routeId) {
      const route = db
        .prepare(`SELECT id FROM delivery_routes WHERE id = ? AND is_active = 1 AND deleted_at IS NULL`)
        .get(input.routeId);
      if (!route) throw new Error(`Route "${input.routeId}" not found`);
    }
    const cat = db
      .prepare(`SELECT code FROM stock_categories WHERE code = ? AND is_active = 1`)
      .get(categoryCode);
    if (!cat) {
      throw new Error(`Stock category "${categoryCode}" not found`);
    }

    const now = getIstNowIso();
    const saleId = newId("sal");
    const docNumber = allocateDocNumber(db, "SALE", "SAL", input.saleDate, actor.id);

    let totalAmountPaise = 0;
    let totalCogsPaise = 0;
    const preparedItems: Array<{
      id: string;
      productId: string;
      qtyMilli: number;
      unitPricePaise: number;
      lineTotalPaise: number;
      unitCogsPaise: number;
      lineCogsPaise: number;
    }> = [];

    for (const item of input.items) {
      const prod = db
        .prepare(
          `SELECT id, name, current_rate_paise FROM products WHERE id = ? AND is_active = 1 AND deleted_at IS NULL`
        )
        .get(item.productId) as { id: string; name: string; current_rate_paise: number } | undefined;
      if (!prod) throw new Error(`Product "${item.productId}" not found`);

      const qtyMilli = parseQtyMilli(item.quantity);
      if (qtyMilli <= 0) throw new Error("Sale item quantity must be greater than 0");

      const stockInfo = getDerivedStockAndAvgCost(db, item.productId)[0];
      const onHandMilli = stockInfo?.onHandMilli ?? 0;
      if (onHandMilli - qtyMilli < 0 && !input.allowNegativeStock) {
        throw new Error(
          `Negative stock blocked for ${prod.name}: available ${formatQty(onHandMilli)}, requested ${formatQty(qtyMilli)}`
        );
      }

      const unitPricePaise =
        item.unitPrice !== undefined ? parsePaise(item.unitPrice) : prod.current_rate_paise;
      const lineTotalPaise = multiplyQtyByRatePaise(qtyMilli, unitPricePaise);
      const unitCogsPaise = stockInfo?.weightedAvgCostPaise ?? 0;
      const lineCogsPaise = multiplyQtyByRatePaise(qtyMilli, unitCogsPaise);

      totalAmountPaise += lineTotalPaise;
      totalCogsPaise += lineCogsPaise;

      preparedItems.push({
        id: newId("sali"),
        productId: item.productId,
        qtyMilli,
        unitPricePaise,
        lineTotalPaise,
        unitCogsPaise,
        lineCogsPaise,
      });
    }

    db.prepare(
      `INSERT INTO sales (
        id, doc_number, sale_date, customer_id, route_id, payment_mode, total_amount_paise, total_cogs_paise, status, notes, created_at, updated_at, created_by
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'CONFIRMED', ?, ?, ?, ?)`
    ).run(
      saleId,
      docNumber,
      input.saleDate,
      input.customerId ?? null,
      input.routeId ?? null,
      input.paymentMode,
      totalAmountPaise,
      totalCogsPaise,
      input.notes ?? "",
      now,
      now,
      actor.id
    );

    const insertItem = db.prepare(
      `INSERT INTO sale_items (
        id, sale_id, product_id, qty_milli, unit_price_paise, line_total_paise, unit_cogs_paise, line_cogs_paise, created_at, updated_at, created_by
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    );
    const insertMovement = db.prepare(
      `INSERT INTO inventory_movements (
        id, product_id, category_code, movement_type, qty_delta_milli, unit_cost_paise, value_delta_paise,
        reference_type, reference_id, movement_date, is_reversal, negative_override_reason, created_at, updated_at, created_by
      ) VALUES (?, ?, ?, 'SALE_OUT', ?, ?, ?, 'SALE', ?, ?, 0, ?, ?, ?, ?)`
    );

    for (const item of preparedItems) {
      insertItem.run(
        item.id,
        saleId,
        item.productId,
        item.qtyMilli,
        item.unitPricePaise,
        item.lineTotalPaise,
        item.unitCogsPaise,
        item.lineCogsPaise,
        now,
        now,
        actor.id
      );
      insertMovement.run(
        newId("mov"),
        item.productId,
        categoryCode,
        -item.qtyMilli,
        item.unitCogsPaise,
        -item.lineCogsPaise,
        saleId,
        input.saleDate,
        input.allowNegativeStock ? input.negativeOverrideReason ?? null : null,
        now,
        now,
        actor.id
      );
    }

    const result = {
      id: saleId,
      docNumber,
      saleDate: input.saleDate,
      paymentMode: input.paymentMode,
      totalAmount: formatPaise(totalAmountPaise),
      totalCogs: formatPaise(totalCogsPaise),
      items: preparedItems.map((i) => ({
        id: i.id,
        productId: i.productId,
        quantity: formatQty(i.qtyMilli),
        unitPrice: formatPaise(i.unitPricePaise),
        lineTotal: formatPaise(i.lineTotalPaise),
        lineCogs: formatPaise(i.lineCogsPaise),
      })),
    };

    appendAuditLog(db, {
      actor,
      tableName: "sales",
      recordId: saleId,
      action: "INSERT",
      oldData: null,
      newData: result,
      reason: input.allowNegativeStock ? input.negativeOverrideReason : undefined,
    });

    return result;
  });

  return tx();
}


export interface MovementInput {
  productId: string;
  categoryCode: string;
  movementType: "MANUAL_ADJUSTMENT" | "REVERSAL";
  quantityDelta: string | number;
  unitCost?: string | number;
  movementDate: string;
  reversedMovementId?: string;
  allowNegativeStock?: boolean;
  reason: string;
}

export function postInventoryMovement(
  db: Database.Database,
  actor: AuthActor,
  input: MovementInput
) {
  if (!isValidDateStr(input.movementDate)) {
    throw new Error(`Invalid movementDate "${input.movementDate}"`);
  }
  if (!input.reason.trim()) {
    throw new Error("Movement reason is required for audit trail");
  }

  const categoryCode = input.categoryCode.trim().toUpperCase();

  const tx = db.transaction(() => {
    const prod = db
      .prepare(`SELECT id, name FROM products WHERE id = ? AND is_active = 1 AND deleted_at IS NULL`)
      .get(input.productId) as { id: string; name: string } | undefined;
    if (!prod) throw new Error(`Product "${input.productId}" not found`);

    const cat = db
      .prepare(`SELECT code FROM stock_categories WHERE code = ? AND is_active = 1`)
      .get(categoryCode);
    if (!cat) throw new Error(`Stock category "${categoryCode}" not found`);

    const qtyDeltaMilli = parseQtyMilli(input.quantityDelta);
    if (qtyDeltaMilli === 0) throw new Error("quantityDelta cannot be zero");

    const stockInfo = getDerivedStockAndAvgCost(db, input.productId)[0];
    const onHandMilli = stockInfo?.onHandMilli ?? 0;

    if (onHandMilli + qtyDeltaMilli < 0) {
      if (!input.allowNegativeStock) {
        throw new Error(
          `Negative stock blocked for ${prod.name}: available ${formatQty(onHandMilli)}, delta ${formatQty(qtyDeltaMilli)}`
        );
      }
      if (!actor.permissions.includes("inventory.override_negative")) {
        throw new Error(`Role ${actor.roleCode} lacks inventory.override_negative permission`);
      }
    }

    if (input.movementType === "REVERSAL" && input.reversedMovementId) {
      const orig = db
        .prepare(`SELECT id FROM inventory_movements WHERE id = ?`)
        .get(input.reversedMovementId);
      if (!orig) {
        throw new Error(`Original movement "${input.reversedMovementId}" not found`);
      }
      const alreadyReversed = db
        .prepare(`SELECT id FROM inventory_movements WHERE reversed_movement_id = ?`)
        .get(input.reversedMovementId);
      if (alreadyReversed) {
        throw new Error(`Movement "${input.reversedMovementId}" was already reversed`);
      }
    }

    const unitCostPaise =
      input.unitCost !== undefined
        ? parsePaise(input.unitCost)
        : stockInfo?.weightedAvgCostPaise ?? 0;
    const valueDeltaPaise = multiplyQtyByRatePaise(qtyDeltaMilli, unitCostPaise);
    const now = getIstNowIso();
    const movId = newId("mov");

    db.prepare(
      `INSERT INTO inventory_movements (
        id, product_id, category_code, movement_type, qty_delta_milli, unit_cost_paise, value_delta_paise,
        reference_type, reference_id, movement_date, is_reversal, reversed_movement_id,
        negative_override_reason, created_at, updated_at, created_by
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      movId,
      input.productId,
      categoryCode,
      input.movementType,
      qtyDeltaMilli,
      unitCostPaise,
      valueDeltaPaise,
      input.movementType,
      input.reversedMovementId ?? movId,
      input.movementDate,
      input.movementType === "REVERSAL" ? 1 : 0,
      input.reversedMovementId ?? null,
      input.allowNegativeStock ? input.reason : null,
      now,
      now,
      actor.id
    );

    const created = {
      id: movId,
      productId: input.productId,
      categoryCode,
      movementType: input.movementType,
      quantityDelta: formatQty(qtyDeltaMilli),
      unitCost: formatPaise(unitCostPaise),
      valueDelta: formatPaise(valueDeltaPaise),
      movementDate: input.movementDate,
    };

    appendAuditLog(db, {
      actor,
      tableName: "inventory_movements",
      recordId: movId,
      action: "INSERT",
      oldData: null,
      newData: created,
      reason: input.reason,
    });

    return created;
  });

  return tx();
}


export function reversePurchase(
  db: Database.Database,
  actor: AuthActor,
  purchaseId: string,
  reason: string = "Purchase reversed/voided"
) {
  const tx = db.transaction(() => {
    const existing = db
      .prepare(`SELECT * FROM purchases WHERE id = ?`)
      .get(purchaseId) as { id: string; doc_number: string; purchase_date: string; status: string } | undefined;
    if (!existing) throw new Error(`Purchase "${purchaseId}" not found`);
    if (existing.status === "REVERSED") throw new Error("Purchase is already reversed");

    reverseReferenceMovements(db, actor, {
      referenceType: "PURCHASE",
      referenceId: purchaseId,
      movementDate: existing.purchase_date,
      reason,
    });

    const now = getIstNowIso();
    db.prepare(`UPDATE purchases SET status = 'REVERSED', updated_at = ? WHERE id = ?`).run(
      now,
      purchaseId
    );
    const updated = db.prepare(`SELECT * FROM purchases WHERE id = ?`).get(purchaseId);
    appendAuditLog(db, {
      actor,
      tableName: "purchases",
      recordId: purchaseId,
      action: "UPDATE",
      oldData: existing,
      newData: updated,
      reason,
    });
    return updated;
  });

  return tx();
}


export function updatePurchase(
  db: Database.Database,
  actor: AuthActor,
  purchaseId: string,
  input: PurchaseInput
) {
  const tx = db.transaction(() => {
    const reversed = reversePurchase(
      db,
      actor,
      purchaseId,
      "Replaced by edited purchase"
    ) as { id: string; doc_number: string; supplier_id: string; purchase_date: string };

    const activeItems = input.items.filter((it) => {
      const q = parseQtyMilli(it.quantity);
      return q > 0;
    });

    if (activeItems.length === 0) {
      return {
        id: reversed.id,
        docNumber: reversed.doc_number,
        supplierId: input.supplierId,
        purchaseDate: input.purchaseDate,
        categoryCode: (input.categoryCode ?? "IN").trim().toUpperCase(),
        totalAmount: "0.00",
        totalCost: "0.00",
        items: [],
      };
    }

    return recordPurchase(db, actor, {
      ...input,
      items: activeItems,
    });
  });
  return tx();
}


export function reverseSale(
  db: Database.Database,
  actor: AuthActor,
  saleId: string,
  reason: string = "Sale reversed/voided"
) {
  const tx = db.transaction(() => {
    const existing = db
      .prepare(`SELECT * FROM sales WHERE id = ?`)
      .get(saleId) as { id: string; doc_number: string; sale_date: string; status: string } | undefined;
    if (!existing) throw new Error(`Sale "${saleId}" not found`);
    if (existing.status === "REVERSED") throw new Error("Sale is already reversed");

    reverseReferenceMovements(db, actor, {
      referenceType: "SALE",
      referenceId: saleId,
      movementDate: existing.sale_date,
      reason,
    });

    const now = getIstNowIso();
    db.prepare(`UPDATE sales SET status = 'REVERSED', updated_at = ? WHERE id = ?`).run(now, saleId);
    const updated = db.prepare(`SELECT * FROM sales WHERE id = ?`).get(saleId);
    appendAuditLog(db, {
      actor,
      tableName: "sales",
      recordId: saleId,
      action: "UPDATE",
      oldData: existing,
      newData: updated,
      reason,
    });
    return updated;
  });

  return tx();
}


export function updateSale(
  db: Database.Database,
  actor: AuthActor,
  saleId: string,
  input: SaleInput
) {
  const tx = db.transaction(() => {
    const reversed = reverseSale(
      db,
      actor,
      saleId,
      "Replaced by edited sale"
    ) as { id: string; doc_number: string; customer_id?: string; sale_date: string };

    const activeItems = input.items.filter((it) => {
      const q = parseQtyMilli(it.quantity);
      return q > 0;
    });

    if (activeItems.length === 0) {
      return {
        id: reversed.id,
        docNumber: reversed.doc_number,
        customerId: input.customerId,
        saleDate: input.saleDate,
        paymentMode: input.paymentMode,
        totalAmount: "0.00",
        items: [],
      };
    }

    return recordSale(db, actor, {
      ...input,
      items: activeItems,
    });
  });
  return tx();
}

export function postInventoryMovementsBatch(
  db: Database.Database,
  actor: AuthActor,
  items: MovementInput[]
) {
  if (!items.length) {
    throw new Error("At least one stock movement is required");
  }
  const tx = db.transaction(() => {
    return items.map((item) => postInventoryMovement(db, actor, item));
  });
  return tx();
}


