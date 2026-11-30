import type Database from "better-sqlite3";
import type { AuthActor } from "@/lib/auth/session";
import { getFinancialYear, getIstNowIso, getIstToday, getMonthDateRange } from "@/lib/format/date";
import { formatPaise, formatQty } from "@/lib/format/decimal";
import {
  getDailyCashSummary,
  getProfitAndLoss,
  getTimelineReport,
  getTradeSummary,
} from "@/lib/services/cash-reports";
import { getDerivedStockAndAvgCost } from "@/lib/services/shared";

/**
 * Shared read queries used by both individual REST routes and the batched `/api/crm/sync` endpoint.
 * All multi-row child lookups use batch queries + Map grouping to prevent N+1 SQL bottlenecks.
 */

export function getHealthPayload(db: Database.Database) {
  const today = getIstToday();
  const counts = {
    routes: (db.prepare("SELECT COUNT(*) as c FROM delivery_routes WHERE is_active = 1").get() as { c: number }).c,
    products: (db.prepare("SELECT COUNT(*) as c FROM products WHERE is_active = 1").get() as { c: number }).c,
    stockCategories: (db.prepare("SELECT COUNT(*) as c FROM stock_categories WHERE is_active = 1").get() as { c: number }).c,
    customers: (db.prepare("SELECT COUNT(*) as c FROM customers WHERE is_active = 1").get() as { c: number }).c,
    suppliers: (db.prepare("SELECT COUNT(*) as c FROM suppliers WHERE is_active = 1").get() as { c: number }).c,
  };

  return {
    status: "ok",
    backend: "local-sqlite",
    timezone: "Asia/Kolkata",
    istToday: today,
    istNow: getIstNowIso(),
    financialYear: getFinancialYear(today),
    counts,
  };
}

export function listRoutes(db: Database.Database) {
  return db
    .prepare(
      `SELECT id, code, name, driver_name, sort_order, is_active
       FROM delivery_routes
       WHERE deleted_at IS NULL
       ORDER BY sort_order ASC, name ASC`
    )
    .all();
}

export function listProducts(db: Database.Database) {
  const rows = db
    .prepare(
      `SELECT id, code, name, unit, current_rate_paise, hsn_code, gst_rate_bps, is_active
       FROM products
       WHERE deleted_at IS NULL
       ORDER BY code ASC`
    )
    .all() as Array<{
    id: string;
    code: string;
    name: string;
    unit: string;
    current_rate_paise: number;
    hsn_code: string;
    gst_rate_bps: number;
    is_active: number;
  }>;

  return rows.map((r) => ({
    id: r.id,
    code: r.code,
    name: r.name,
    unit: r.unit,
    currentRate: formatPaise(r.current_rate_paise),
    hsnCode: r.hsn_code,
    gstRateBps: r.gst_rate_bps,
    isActive: Boolean(r.is_active),
  }));
}

export function listStockCategories(
  db: Database.Database,
  params?: { from?: string | null; to?: string | null; productId?: string | null }
) {
  const from = params?.from || null;
  const to = params?.to || null;
  const productId = params?.productId || null;

  const conditions: string[] = [];
  const args: string[] = [];
  if (from && to) {
    conditions.push("im.movement_date BETWEEN ? AND ?");
    args.push(from, to);
  }
  if (productId) {
    conditions.push("im.product_id = ?");
    args.push(productId);
  }

  const whereJoin = conditions.length ? `AND ${conditions.join(" AND ")}` : "";

  const rows = db
    .prepare(
      `SELECT
        sc.code,
        sc.name,
        sc.description,
        sc.direction,
        sc.affects_sellable_stock,
        sc.counts_as_sale,
        sc.is_definition_pending,
        sc.is_active,
        COALESCE(SUM(CASE WHEN im.qty_delta_milli > 0 THEN im.qty_delta_milli ELSE 0 END), 0) as in_qty_milli,
        COALESCE(SUM(CASE WHEN im.qty_delta_milli < 0 THEN -im.qty_delta_milli ELSE 0 END), 0) as out_qty_milli,
        COALESCE(SUM(im.qty_delta_milli), 0) as net_qty_milli,
        COUNT(im.id) as movement_count
      FROM stock_categories sc
      LEFT JOIN inventory_movements im
        ON im.category_code = sc.code ${whereJoin}
      GROUP BY sc.code, sc.name, sc.description, sc.direction,
               sc.affects_sellable_stock, sc.counts_as_sale,
               sc.is_definition_pending, sc.is_active
      ORDER BY sc.code ASC`
    )
    .all(...args) as Array<{
    code: string;
    name: string;
    description: string;
    direction: string;
    affects_sellable_stock: number;
    counts_as_sale: number;
    is_definition_pending: number;
    is_active: number;
    in_qty_milli: number;
    out_qty_milli: number;
    net_qty_milli: number;
    movement_count: number;
  }>;

  const inHandConditions: string[] = [];
  const inHandArgs: string[] = [];
  if (to) {
    inHandConditions.push("movement_date <= ?");
    inHandArgs.push(to);
  }
  if (productId) {
    inHandConditions.push("product_id = ?");
    inHandArgs.push(productId);
  }
  const inHandWhere = inHandConditions.length ? `WHERE ${inHandConditions.join(" AND ")}` : "";
  const totalInHandRow = db
    .prepare(`SELECT COALESCE(SUM(qty_delta_milli), 0) as qty FROM inventory_movements ${inHandWhere}`)
    .get(...inHandArgs) as { qty: number };

  const totalInHandQty = formatQty(totalInHandRow.qty);

  return {
    categories: rows.map((r) => ({
      code: r.code,
      name: r.name,
      description: r.description,
      direction: r.direction,
      affects_sellable_stock: r.affects_sellable_stock,
      counts_as_sale: r.counts_as_sale,
      is_definition_pending: r.is_definition_pending,
      is_active: r.is_active,
      inQty: formatQty(r.in_qty_milli),
      outQty: formatQty(r.out_qty_milli),
      netQty: formatQty(r.net_qty_milli),
      movementCount: r.movement_count,
      currentInHandQty: r.code === "HAND" ? totalInHandQty : formatQty(r.net_qty_milli),
    })),
    totalInHandQty,
  };
}

export function listCustomers(db: Database.Database, from: string, to: string) {
  const customers = db
    .prepare(
      `SELECT c.id, c.code, c.name, c.phone, c.customer_type, c.route_id, dr.name as route_name,
              c.address, c.opening_balance_paise, c.is_active
       FROM customers c
       LEFT JOIN delivery_routes dr ON dr.id = c.route_id
       WHERE c.deleted_at IS NULL
       ORDER BY c.code ASC`
    )
    .all() as Array<{
    id: string;
    code: string;
    name: string;
    phone: string;
    customer_type: string;
    route_id: string | null;
    route_name: string | null;
    address: string;
    opening_balance_paise: number;
    is_active: number;
  }>;

  if (!customers.length) return [];

  // Batch-load subscriptions, pauses, sales aggregates, and delivery aggregates cleanly
  const allSubs = db
    .prepare(
      `SELECT cs.id, cs.customer_id, cs.product_id, p.code as product_code, p.name as product_name,
              cs.daily_qty_milli, cs.effective_from, cs.effective_to
       FROM customer_subscriptions cs
       JOIN products p ON p.id = cs.product_id
       WHERE cs.is_active = 1
       ORDER BY cs.effective_from DESC`
    )
    .all() as Array<{
    id: string;
    customer_id: string;
    product_id: string;
    product_code: string;
    product_name: string;
    daily_qty_milli: number;
    effective_from: string;
    effective_to: string | null;
  }>;

  const subsByCustomer = new Map<string, Array<{
    id: string;
    productId: string;
    productCode: string;
    productName: string;
    dailyQty: string;
    effectiveFrom: string;
    effectiveTo: string | null;
  }>>();
  for (const s of allSubs) {
    const arr = subsByCustomer.get(s.customer_id) ?? [];
    arr.push({
      id: s.id,
      productId: s.product_id,
      productCode: s.product_code,
      productName: s.product_name,
      dailyQty: formatQty(s.daily_qty_milli),
      effectiveFrom: s.effective_from,
      effectiveTo: s.effective_to,
    });
    subsByCustomer.set(s.customer_id, arr);
  }

  const allPauses = db
    .prepare(
      `SELECT id, customer_id, pause_start, pause_end, reason
       FROM subscription_pauses
       ORDER BY pause_start DESC`
    )
    .all() as Array<{
    id: string;
    customer_id: string;
    pause_start: string;
    pause_end: string;
    reason: string;
  }>;

  const pausesByCustomer = new Map<string, Array<{ id: string; pause_start: string; pause_end: string; reason: string }>>();
  for (const p of allPauses) {
    const arr = pausesByCustomer.get(p.customer_id) ?? [];
    if (arr.length < 10) {
      arr.push({ id: p.id, pause_start: p.pause_start, pause_end: p.pause_end, reason: p.reason });
      pausesByCustomer.set(p.customer_id, arr);
    }
  }

  const salesRows = db
    .prepare(
      `SELECT customer_id,
              COALESCE(SUM(total_amount_paise), 0) as total_amt,
              COALESCE(SUM(CASE WHEN payment_mode = 'CASH' THEN total_amount_paise ELSE 0 END), 0) as cash_amt,
              COALESCE(SUM(CASE WHEN payment_mode = 'GPAY' THEN total_amount_paise ELSE 0 END), 0) as gpay_amt,
              COALESCE(SUM(CASE WHEN payment_mode = 'CREDIT' THEN total_amount_paise ELSE 0 END), 0) as credit_amt
       FROM sales
       WHERE customer_id IS NOT NULL AND status = 'CONFIRMED' AND sale_date BETWEEN ? AND ?
       GROUP BY customer_id`
    )
    .all(from, to) as Array<{
    customer_id: string;
    total_amt: number;
    cash_amt: number;
    gpay_amt: number;
    credit_amt: number;
  }>;
  const salesMap = new Map(salesRows.map((r) => [r.customer_id, r]));

  const delRows = db
    .prepare(
      `SELECT dd.customer_id,
              COALESCE(SUM(ddi.delivered_qty_milli), 0) as qty,
              COALESCE(SUM(ddi.billable_amount_paise), 0) as amt
       FROM daily_deliveries dd
       JOIN daily_delivery_items ddi ON ddi.delivery_id = dd.id
       WHERE dd.deleted_at IS NULL AND dd.delivery_date BETWEEN ? AND ?
       GROUP BY dd.customer_id`
    )
    .all(from, to) as Array<{ customer_id: string; qty: number; amt: number }>;
  const delMap = new Map(delRows.map((r) => [r.customer_id, r]));

  return customers.map((c) => {
    const salesAgg = salesMap.get(c.id);
    const delAgg = delMap.get(c.id);
    return {
      ...c,
      openingBalance: formatPaise(c.opening_balance_paise),
      subscriptions: subsByCustomer.get(c.id) ?? [],
      pauses: pausesByCustomer.get(c.id) ?? [],
      periodSummary: {
        fromDate: from,
        toDate: to,
        salesAmount: formatPaise(salesAgg?.total_amt ?? 0),
        cashAmount: formatPaise(salesAgg?.cash_amt ?? 0),
        gpayAmount: formatPaise(salesAgg?.gpay_amt ?? 0),
        creditAmount: formatPaise(salesAgg?.credit_amt ?? 0),
        deliveredQty: formatQty(delAgg?.qty ?? 0),
        deliveryAmount: formatPaise(delAgg?.amt ?? 0),
      },
    };
  });
}

export function listSuppliers(db: Database.Database) {
  return db
    .prepare(
      `SELECT id, code, name, phone, address, is_active
       FROM suppliers
       WHERE deleted_at IS NULL
       ORDER BY code ASC`
    )
    .all();
}

export function listStock(
  db: Database.Database,
  period?: { fromDate: string; toDate: string }
) {
  return getDerivedStockAndAvgCost(db, undefined, period).map((s) => ({
    productId: s.productId,
    productCode: s.productCode,
    productName: s.productName,
    opening: formatQty(s.openingMilli),
    onHand: formatQty(s.onHandMilli),
    totalIn: formatQty(s.totalInMilli),
    totalOut: formatQty(s.totalOutMilli),
    weightedAvgCost: formatPaise(s.weightedAvgCostPaise),
    inventoryValue: formatPaise(s.inventoryValuePaise),
  }));
}

export function listMovements(db: Database.Database, from?: string | null, to?: string | null) {
  const hasRange = Boolean(from && to);
  const rows = (hasRange
    ? db
        .prepare(
          `SELECT im.id, im.product_id, p.code as product_code, p.name as product_name,
                  im.category_code, im.movement_type, im.qty_delta_milli, im.unit_cost_paise,
                  im.value_delta_paise, im.reference_type, im.reference_id, im.movement_date,
                  im.is_reversal, im.reversed_movement_id, im.negative_override_reason, im.created_at
           FROM inventory_movements im
           JOIN products p ON p.id = im.product_id
           WHERE im.movement_date BETWEEN ? AND ?
           ORDER BY im.created_at DESC`
        )
        .all(from, to)
    : db
        .prepare(
          `SELECT im.id, im.product_id, p.code as product_code, p.name as product_name,
                  im.category_code, im.movement_type, im.qty_delta_milli, im.unit_cost_paise,
                  im.value_delta_paise, im.reference_type, im.reference_id, im.movement_date,
                  im.is_reversal, im.reversed_movement_id, im.negative_override_reason, im.created_at
           FROM inventory_movements im
           JOIN products p ON p.id = im.product_id
           ORDER BY im.created_at DESC
           LIMIT 200`
        )
        .all()) as Array<
    Record<string, unknown> & {
      qty_delta_milli: number;
      unit_cost_paise: number;
      value_delta_paise: number;
    }
  >;

  return rows.map((r) => ({
    ...r,
    qty_delta: formatQty(r.qty_delta_milli),
    unit_cost: formatPaise(r.unit_cost_paise),
    value_delta: formatPaise(r.value_delta_paise),
  }));
}

export function listPurchases(db: Database.Database, from?: string | null, to?: string | null) {
  const hasRange = Boolean(from && to);
  const rows = (hasRange
    ? db
        .prepare(
          `SELECT p.id, p.doc_number, p.purchase_date, p.supplier_id, s.name as supplier_name,
                  p.category_code, p.total_amount_paise, p.status, p.notes, p.created_at
           FROM purchases p
           JOIN suppliers s ON s.id = p.supplier_id
           WHERE p.status = 'CONFIRMED' AND p.purchase_date BETWEEN ? AND ?
           ORDER BY p.purchase_date DESC, p.created_at DESC`
        )
        .all(from, to)
    : db
        .prepare(
          `SELECT p.id, p.doc_number, p.purchase_date, p.supplier_id, s.name as supplier_name,
                  p.category_code, p.total_amount_paise, p.status, p.notes, p.created_at
           FROM purchases p
           JOIN suppliers s ON s.id = p.supplier_id
           WHERE p.status = 'CONFIRMED'
           ORDER BY p.purchase_date DESC, p.created_at DESC
           LIMIT 100`
        )
        .all()) as Array<Record<string, unknown> & { id: string; total_amount_paise: number }>;

  if (!rows.length) return [];

  const placeholders = rows.map(() => "?").join(",");
  const itemRows = db
    .prepare(
      `SELECT pi.id, pi.purchase_id, pi.product_id, pr.code as product_code, pr.name as product_name,
              pi.qty_milli, pi.unit_cost_paise, pi.line_total_paise
       FROM purchase_items pi
       JOIN products pr ON pr.id = pi.product_id
       WHERE pi.purchase_id IN (${placeholders})`
    )
    .all(...rows.map((r) => r.id)) as Array<{
    id: string;
    purchase_id: string;
    product_id: string;
    product_code: string;
    product_name: string;
    qty_milli: number;
    unit_cost_paise: number;
    line_total_paise: number;
  }>;

  const itemsMap = new Map<string, Array<{
    id: string;
    productId: string;
    productCode: string;
    productName: string;
    quantity: string;
    unitCost: string;
    lineTotal: string;
  }>>();
  for (const it of itemRows) {
    const arr = itemsMap.get(it.purchase_id) ?? [];
    arr.push({
      id: it.id,
      productId: it.product_id,
      productCode: it.product_code,
      productName: it.product_name,
      quantity: formatQty(it.qty_milli),
      unitCost: formatPaise(it.unit_cost_paise),
      lineTotal: formatPaise(it.line_total_paise),
    });
    itemsMap.set(it.purchase_id, arr);
  }

  return rows.map((r) => ({
    ...r,
    total_amount: formatPaise(r.total_amount_paise),
    items: itemsMap.get(r.id) ?? [],
  }));
}

export function listSales(db: Database.Database, from?: string | null, to?: string | null) {
  const hasRange = Boolean(from && to);
  const rows = (hasRange
    ? db
        .prepare(
          `SELECT s.id, s.doc_number, s.sale_date, s.customer_id, c.name as customer_name,
                  s.route_id, s.payment_mode, s.total_amount_paise, s.total_cogs_paise, s.status, s.created_at
           FROM sales s
           LEFT JOIN customers c ON c.id = s.customer_id
           WHERE s.status = 'CONFIRMED' AND s.sale_date BETWEEN ? AND ?
           ORDER BY s.sale_date DESC, s.created_at DESC`
        )
        .all(from, to)
    : db
        .prepare(
          `SELECT s.id, s.doc_number, s.sale_date, s.customer_id, c.name as customer_name,
                  s.route_id, s.payment_mode, s.total_amount_paise, s.total_cogs_paise, s.status, s.created_at
           FROM sales s
           LEFT JOIN customers c ON c.id = s.customer_id
           WHERE s.status = 'CONFIRMED'
           ORDER BY s.sale_date DESC, s.created_at DESC
           LIMIT 100`
        )
        .all()) as Array<
    Record<string, unknown> & { id: string; total_amount_paise: number; total_cogs_paise: number }
  >;

  if (!rows.length) return [];

  const placeholders = rows.map(() => "?").join(",");
  const itemRows = db
    .prepare(
      `SELECT si.id, si.sale_id, si.product_id, pr.code as product_code, pr.name as product_name,
              si.qty_milli, si.unit_price_paise, si.line_total_paise
       FROM sale_items si
       JOIN products pr ON pr.id = si.product_id
       WHERE si.sale_id IN (${placeholders})`
    )
    .all(...rows.map((r) => r.id)) as Array<{
    id: string;
    sale_id: string;
    product_id: string;
    product_code: string;
    product_name: string;
    qty_milli: number;
    unit_price_paise: number;
    line_total_paise: number;
  }>;

  const itemsMap = new Map<string, Array<{
    id: string;
    productId: string;
    productCode: string;
    productName: string;
    quantity: string;
    unitPrice: string;
    lineTotal: string;
  }>>();
  for (const it of itemRows) {
    const arr = itemsMap.get(it.sale_id) ?? [];
    arr.push({
      id: it.id,
      productId: it.product_id,
      productCode: it.product_code,
      productName: it.product_name,
      quantity: formatQty(it.qty_milli),
      unitPrice: formatPaise(it.unit_price_paise),
      lineTotal: formatPaise(it.line_total_paise),
    });
    itemsMap.set(it.sale_id, arr);
  }

  return rows.map((r) => ({
    ...r,
    total_amount: formatPaise(r.total_amount_paise),
    total_cogs: formatPaise(r.total_cogs_paise),
    items: itemsMap.get(r.id) ?? [],
  }));
}

export function listDeliveries(db: Database.Database, from?: string | null, to?: string | null) {
  const hasRange = Boolean(from && to);
  return hasRange
    ? db
        .prepare(
          `SELECT dd.id, dd.doc_number, dd.delivery_date, dd.route_id, dr.name as route_name,
                  dd.customer_id, c.name as customer_name, dd.status, dd.reconciled_at, dd.reconciliation_note
           FROM daily_deliveries dd
           JOIN delivery_routes dr ON dr.id = dd.route_id
           JOIN customers c ON c.id = dd.customer_id
           WHERE dd.deleted_at IS NULL AND dd.delivery_date BETWEEN ? AND ?
           ORDER BY dd.delivery_date DESC, dd.created_at DESC`
        )
        .all(from, to)
    : db
        .prepare(
          `SELECT dd.id, dd.doc_number, dd.delivery_date, dd.route_id, dr.name as route_name,
                  dd.customer_id, c.name as customer_name, dd.status, dd.reconciled_at, dd.reconciliation_note
           FROM daily_deliveries dd
           JOIN delivery_routes dr ON dr.id = dd.route_id
           JOIN customers c ON c.id = dd.customer_id
           WHERE dd.deleted_at IS NULL
           ORDER BY dd.delivery_date DESC, dd.created_at DESC
           LIMIT 100`
        )
        .all();
}

export function listInvoices(db: Database.Database) {
  const rows = db
    .prepare(
      `SELECT mi.*, c.name as customer_name
       FROM monthly_invoices mi
       JOIN customers c ON c.id = mi.customer_id
       WHERE mi.deleted_at IS NULL
       ORDER BY mi.billing_month DESC, mi.created_at DESC
       LIMIT 100`
    )
    .all() as Array<
    Record<string, unknown> & {
      total_qty_milli: number;
      subtotal_paise: number;
      discount_paise: number;
      gst_paise: number;
      total_amount_paise: number;
    }
  >;

  return rows.map((r) => ({
    ...r,
    total_qty: formatQty(r.total_qty_milli),
    subtotal: formatPaise(r.subtotal_paise),
    discount: formatPaise(r.discount_paise),
    gst: formatPaise(r.gst_paise),
    total_amount: formatPaise(r.total_amount_paise),
  }));
}

export function listReturns(db: Database.Database, from?: string | null, to?: string | null) {
  const hasRange = Boolean(from && to);
  const rows = (hasRange
    ? db
        .prepare(
          `SELECT r.*, dr.name as route_name, c.name as customer_name
           FROM returns r
           LEFT JOIN delivery_routes dr ON dr.id = r.route_id
           LEFT JOIN customers c ON c.id = r.customer_id
           WHERE r.deleted_at IS NULL AND r.return_date BETWEEN ? AND ?
           ORDER BY r.return_date DESC, r.created_at DESC`
        )
        .all(from, to)
    : db
        .prepare(
          `SELECT r.*, dr.name as route_name, c.name as customer_name
           FROM returns r
           LEFT JOIN delivery_routes dr ON dr.id = r.route_id
           LEFT JOIN customers c ON c.id = r.customer_id
           WHERE r.deleted_at IS NULL
           ORDER BY r.return_date DESC, r.created_at DESC
           LIMIT 100`
        )
        .all()) as Array<Record<string, unknown> & { total_value_paise: number }>;

  return rows.map((r) => ({ ...r, total_value: formatPaise(r.total_value_paise) }));
}

export function listDamages(db: Database.Database, from?: string | null, to?: string | null) {
  const hasRange = Boolean(from && to);
  const rows = (hasRange
    ? db
        .prepare(
          `SELECT d.*, p.code as product_code, p.name as product_name, dr.name as route_name
           FROM damages d
           JOIN products p ON p.id = d.product_id
           LEFT JOIN delivery_routes dr ON dr.id = d.route_id
           WHERE d.deleted_at IS NULL AND d.damage_date BETWEEN ? AND ?
           ORDER BY d.damage_date DESC, d.created_at DESC`
        )
        .all(from, to)
    : db
        .prepare(
          `SELECT d.*, p.code as product_code, p.name as product_name, dr.name as route_name
           FROM damages d
           JOIN products p ON p.id = d.product_id
           LEFT JOIN delivery_routes dr ON dr.id = d.route_id
           WHERE d.deleted_at IS NULL
           ORDER BY d.damage_date DESC, d.created_at DESC
           LIMIT 100`
        )
        .all()) as Array<Record<string, unknown> & { qty_milli: number; loss_amount_paise: number }>;

  return rows.map((r) => ({
    ...r,
    quantity: formatQty(r.qty_milli),
    loss_amount: formatPaise(r.loss_amount_paise),
  }));
}

export function listExpenses(db: Database.Database, from?: string | null, to?: string | null) {
  const hasRange = Boolean(from && to);
  const rows = (hasRange
    ? db
        .prepare(
          `SELECT * FROM expenses WHERE deleted_at IS NULL AND expense_date BETWEEN ? AND ? ORDER BY expense_date DESC, created_at DESC`
        )
        .all(from, to)
    : db
        .prepare(`SELECT * FROM expenses WHERE deleted_at IS NULL ORDER BY expense_date DESC, created_at DESC LIMIT 100`)
        .all()) as Array<Record<string, unknown> & { amount_paise: number }>;

  return rows.map((r) => ({ ...r, amount: formatPaise(r.amount_paise) }));
}

export function listAuditLogs(db: Database.Database, limit = 100) {
  const safeLimit = Number.isFinite(limit) ? Math.min(500, Math.max(1, limit)) : 100;
  return db
    .prepare(
      `SELECT id, table_name, record_id, action, actor_id, actor_role, old_data, new_data, reason, occurred_at
       FROM audit_logs
       ORDER BY occurred_at DESC
       LIMIT ?`
    )
    .all(safeLimit);
}

/**
 * Loads the complete dashboard/console workspace payload in a single SQLite read snapshot,
 * replacing 19 separate client HTTP requests with 1 fast call.
 */
export function getCrmSyncSnapshot(
  db: Database.Database,
  actor: AuthActor,
  params: {
    from?: string | null;
    to?: string | null;
    date?: string | null;
    productId?: string | null;
  }
) {
  const today = getIstToday();
  const defaultRange = getMonthDateRange(today.slice(0, 7));
  const from = params.from || `${today.slice(0, 7)}-01`;
  const to = params.to || today;
  const cashDate = params.date || to;
  const productId = params.productId || undefined;

  const canAudit = actor.permissions.includes("audit.read");
  const canReports = actor.permissions.includes("reports.read");

  return {
    health: getHealthPayload(db),
    user: actor,
    routes: listRoutes(db),
    products: listProducts(db),
    categories: listStockCategories(db, { from, to, productId }).categories,
    customers: listCustomers(db, from, to),
    suppliers: listSuppliers(db),
    stock: listStock(db, { fromDate: from, toDate: to }),
    movements: listMovements(db, from, to),
    purchases: listPurchases(db, from, to),
    sales: listSales(db, from, to),
    tradeSummary: getTradeSummary(db, from, to, productId),
    timeline: getTimelineReport(
      db,
      params.from || defaultRange.startDate,
      params.to || defaultRange.endDate,
      productId
    ),
    deliveries: listDeliveries(db, from, to),
    invoices: listInvoices(db),
    returns: listReturns(db, from, to),
    damages: listDamages(db, from, to),
    expenses: listExpenses(db, from, to),
    cash: getDailyCashSummary(db, cashDate),
    pnl: canReports ? getProfitAndLoss(db, from, to) : null,
    auditLogs: canAudit ? listAuditLogs(db, 25) : [],
  };
}
