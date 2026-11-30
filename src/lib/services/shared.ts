import crypto from "node:crypto";
import type Database from "better-sqlite3";
import type { AuthActor } from "@/lib/auth/session";
import { bumpDataVersion } from "@/lib/db/sqlite";
import { getFinancialYear, getIstNowIso, isValidDateStr } from "@/lib/format/date";
import { divideValuePaiseByQtyMilli } from "@/lib/format/decimal";

export function newId(prefix: string): string {
  return `${prefix}-${crypto.randomUUID()}`;
}

export function appendAuditLog(
  db: Database.Database,
  params: {
    actor: Pick<AuthActor, "id" | "roleCode"> | null;
    tableName: string;
    recordId: string | null;
    action: "INSERT" | "UPDATE" | "DELETE" | "RPC";
    oldData: unknown;
    newData: unknown;
    reason?: string;
  }
): void {
  const now = getIstNowIso();
  db.prepare(
    `INSERT INTO audit_logs (
      id, table_name, record_id, action, actor_id, actor_role, old_data, new_data, reason, occurred_at, created_at, updated_at, created_by
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    newId("aud"),
    params.tableName,
    params.recordId,
    params.action,
    params.actor?.id ?? null,
    params.actor?.roleCode ?? null,
    params.oldData === null || params.oldData === undefined ? null : JSON.stringify(params.oldData),
    params.newData === null || params.newData === undefined ? null : JSON.stringify(params.newData),
    params.reason ?? null,
    now,
    now,
    now,
    params.actor?.id ?? null
  );
  bumpDataVersion();
}

export function allocateDocNumber(
  db: Database.Database,
  docType: string,
  prefix: string,
  docDate: string,
  actorId: string
): string {
  if (!isValidDateStr(docDate)) {
    throw new Error(`Invalid document date "${docDate}"`);
  }
  const fy = getFinancialYear(docDate);
  const now = getIstNowIso();
  const normType = docType.trim().toUpperCase();
  const normPrefix = prefix.trim().toUpperCase();

  db.prepare(
    `INSERT OR IGNORE INTO document_sequences (
      id, doc_type, financial_year, prefix, last_number, padding, created_at, updated_at, created_by
    ) VALUES (?, ?, ?, ?, 0, 5, ?, ?, ?)`
  ).run(newId("seq"), normType, fy, normPrefix, now, now, actorId);

  const row = db
    .prepare(
      `SELECT id, prefix, last_number, padding
       FROM document_sequences
       WHERE doc_type = ? AND financial_year = ?`
    )
    .get(normType, fy) as
    | { id: string; prefix: string; last_number: number; padding: number }
    | undefined;

  if (!row) {
    throw new Error(`Failed to allocate sequence for ${normType} ${fy}`);
  }

  const nextNum = row.last_number + 1;
  db.prepare(`UPDATE document_sequences SET last_number = ?, updated_at = ? WHERE id = ?`).run(
    nextNum,
    now,
    row.id
  );

  return `${row.prefix}/${fy}/${String(nextNum).padStart(row.padding, "0")}`;
}

export interface DerivedProductStock {
  productId: string;
  productCode: string;
  productName: string;
  openingMilli: number;
  onHandMilli: number;
  totalInMilli: number;
  totalOutMilli: number;
  inventoryValuePaise: number;
  weightedAvgCostPaise: number;
}

export function getDerivedStockAndAvgCost(
  db: Database.Database,
  productId?: string,
  period?: { fromDate: string; toDate: string }
): DerivedProductStock[] {
  const whereClause = productId
    ? "WHERE p.is_active = 1 AND p.deleted_at IS NULL AND p.id = ?"
    : "WHERE p.is_active = 1 AND p.deleted_at IS NULL";

  if (period) {
    const sql = `
      SELECT
        p.id as product_id,
        p.code as product_code,
        p.name as product_name,
        COALESCE(SUM(CASE WHEN im.movement_date < ? THEN im.qty_delta_milli ELSE 0 END), 0) as opening_milli,
        COALESCE(SUM(CASE WHEN im.movement_date <= ? THEN im.qty_delta_milli ELSE 0 END), 0) as on_hand_milli,
        COALESCE(SUM(CASE WHEN im.movement_date BETWEEN ? AND ? AND im.qty_delta_milli > 0 THEN im.qty_delta_milli ELSE 0 END), 0) as total_in_milli,
        COALESCE(SUM(CASE WHEN im.movement_date BETWEEN ? AND ? AND im.qty_delta_milli < 0 THEN -im.qty_delta_milli ELSE 0 END), 0) as total_out_milli,
        COALESCE(SUM(CASE WHEN im.movement_date <= ? THEN im.value_delta_paise ELSE 0 END), 0) as inventory_value_paise
      FROM products p
      LEFT JOIN inventory_movements im ON im.product_id = p.id
      ${whereClause}
      GROUP BY p.id, p.code, p.name
      ORDER BY p.code ASC
    `;
    const args = [
      period.fromDate,
      period.toDate,
      period.fromDate,
      period.toDate,
      period.fromDate,
      period.toDate,
      period.toDate,
      ...(productId ? [productId] : []),
    ];
    const rows = db.prepare(sql).all(...args) as Array<{
      product_id: string;
      product_code: string;
      product_name: string;
      opening_milli: number;
      on_hand_milli: number;
      total_in_milli: number;
      total_out_milli: number;
      inventory_value_paise: number;
    }>;

    return rows.map((r) => ({
      productId: r.product_id,
      productCode: r.product_code,
      productName: r.product_name,
      openingMilli: r.opening_milli,
      onHandMilli: r.on_hand_milli,
      totalInMilli: r.total_in_milli,
      totalOutMilli: r.total_out_milli,
      inventoryValuePaise: r.inventory_value_paise,
      weightedAvgCostPaise:
        r.on_hand_milli > 0 && r.inventory_value_paise > 0
          ? divideValuePaiseByQtyMilli(r.inventory_value_paise, r.on_hand_milli)
          : 0,
    }));
  }

  const sql = `
    SELECT
      p.id as product_id,
      p.code as product_code,
      p.name as product_name,
      0 as opening_milli,
      COALESCE(SUM(im.qty_delta_milli), 0) as on_hand_milli,
      COALESCE(SUM(CASE WHEN im.qty_delta_milli > 0 THEN im.qty_delta_milli ELSE 0 END), 0) as total_in_milli,
      COALESCE(SUM(CASE WHEN im.qty_delta_milli < 0 THEN -im.qty_delta_milli ELSE 0 END), 0) as total_out_milli,
      COALESCE(SUM(im.value_delta_paise), 0) as inventory_value_paise
    FROM products p
    LEFT JOIN inventory_movements im ON im.product_id = p.id
    ${whereClause}
    GROUP BY p.id, p.code, p.name
    ORDER BY p.code ASC
  `;

  const rows = (productId ? db.prepare(sql).all(productId) : db.prepare(sql).all()) as Array<{
    product_id: string;
    product_code: string;
    product_name: string;
    opening_milli: number;
    on_hand_milli: number;
    total_in_milli: number;
    total_out_milli: number;
    inventory_value_paise: number;
  }>;

  return rows.map((r) => ({
    productId: r.product_id,
    productCode: r.product_code,
    productName: r.product_name,
    openingMilli: r.opening_milli,
    onHandMilli: r.on_hand_milli,
    totalInMilli: r.total_in_milli,
    totalOutMilli: r.total_out_milli,
    inventoryValuePaise: r.inventory_value_paise,
    weightedAvgCostPaise:
      r.on_hand_milli > 0 && r.inventory_value_paise > 0
        ? divideValuePaiseByQtyMilli(r.inventory_value_paise, r.on_hand_milli)
        : 0,
  }));
}

export function getEffectiveProductRatePaise(
  db: Database.Database,
  productId: string,
  dateStr: string,
  customerId?: string
): number {
  if (customerId) {
    const customRate = db
      .prepare(
        `SELECT rate_paise
         FROM customer_product_rates
         WHERE customer_id = ? AND product_id = ? AND effective_from <= ?
         ORDER BY effective_from DESC, created_at DESC
         LIMIT 1`
      )
      .get(customerId, productId, dateStr) as { rate_paise: number } | undefined;
    if (customRate) return customRate.rate_paise;
  }

  const histRate = db
    .prepare(
      `SELECT rate_paise
       FROM product_rate_history
       WHERE product_id = ? AND effective_from <= ?
       ORDER BY effective_from DESC, created_at DESC
       LIMIT 1`
    )
    .get(productId, dateStr) as { rate_paise: number } | undefined;

  if (histRate) return histRate.rate_paise;

  const prod = db
    .prepare(`SELECT current_rate_paise FROM products WHERE id = ?`)
    .get(productId) as { current_rate_paise: number } | undefined;

  if (!prod) {
    throw new Error(`Product "${productId}" not found`);
  }
  return prod.current_rate_paise;
}

/**
 * Append-only reversal of all unreversed inventory_movements for a given reference.
 */
export function reverseReferenceMovements(
  db: Database.Database,
  actor: AuthActor,
  params: {
    referenceType: string;
    referenceId: string;
    movementDate: string;
    reason: string;
    allowNegativeStock?: boolean;
  }
): void {
  const origMovements = db
    .prepare(
      `SELECT im.*
       FROM inventory_movements im
       WHERE im.reference_type = ? AND im.reference_id = ? AND im.is_reversal = 0
         AND NOT EXISTS (
           SELECT 1 FROM inventory_movements rev WHERE rev.reversed_movement_id = im.id
         )`
    )
    .all(params.referenceType, params.referenceId) as Array<{
    id: string;
    product_id: string;
    category_code: string;
    qty_delta_milli: number;
    unit_cost_paise: number;
    value_delta_paise: number;
  }>;

  const now = getIstNowIso();
  const insertRev = db.prepare(
    `INSERT INTO inventory_movements (
      id, product_id, category_code, movement_type, qty_delta_milli, unit_cost_paise, value_delta_paise,
      reference_type, reference_id, movement_date, is_reversal, reversed_movement_id,
      negative_override_reason, created_at, updated_at, created_by
    ) VALUES (?, ?, ?, 'REVERSAL', ?, ?, ?, ?, ?, ?, 1, ?, ?, ?, ?, ?)`
  );

  for (const mov of origMovements) {
    const revDelta = -mov.qty_delta_milli;
    if (revDelta < 0) {
      const stk = getDerivedStockAndAvgCost(db, mov.product_id)[0];
      const avail = stk?.onHandMilli ?? 0;
      if (avail + revDelta < 0) {
        if (!params.allowNegativeStock || !actor.permissions.includes("inventory.override_negative")) {
          throw new Error(
            `Cannot reverse ${params.referenceType}: stock already consumed (available ${avail / 1000}, required ${-revDelta / 1000})`
          );
        }
      }
    }

    insertRev.run(
      newId("mov"),
      mov.product_id,
      mov.category_code,
      revDelta,
      mov.unit_cost_paise,
      -mov.value_delta_paise,
      params.referenceType,
      params.referenceId,
      params.movementDate,
      mov.id,
      params.allowNegativeStock ? params.reason : null,
      now,
      now,
      actor.id
    );
  }
}

