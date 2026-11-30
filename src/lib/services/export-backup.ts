import ExcelJS from "exceljs";
import type Database from "better-sqlite3";
import { getIstNowIso, isValidDateStr } from "@/lib/format/date";
import { getProfitAndLoss, getTimelineReport, getTradeSummary } from "@/lib/services/cash-reports";

export const EXPORT_SHEETS = [
  { id: "overview", label: "Overview & P&L" },
  { id: "daily_ledger", label: "Daily Ledger" },
  { id: "product_summary", label: "Product Summary" },
  { id: "purchases", label: "Purchases" },
  { id: "sales", label: "Sales" },
  { id: "deliveries", label: "Deliveries" },
  { id: "expenses", label: "Expenses" },
  { id: "damages_returns", label: "Damages & Returns" },
  { id: "stock_movements", label: "Stock Movements" },
  { id: "cash_closings", label: "Cash Closings" },
  { id: "monthly_invoices", label: "Monthly Invoices" },
  { id: "masters", label: "Masters Directory" },
] as const;

export type ExportSheetId = (typeof EXPORT_SHEETS)[number]["id"];

export interface BackupPreviewStats {
  fromDate: string;
  toDate: string;
  dayCount: number;
  counts: {
    purchases: number;
    sales: number;
    deliveries: number;
    expenses: number;
    damages: number;
    returns: number;
    movements: number;
    cashClosings: number;
    invoices: number;
    products: number;
    customers: number;
    suppliers: number;
  };
  totals: {
    purchaseAmount: string;
    salesAmount: string;
    expensesAmount: string;
    netProfit: string;
    closingInHandQty: string;
  };
}

function validateDateRange(fromDate: string, toDate: string): number {
  if (!isValidDateStr(fromDate) || !isValidDateStr(toDate)) {
    throw new Error("From date and To date must be valid YYYY-MM-DD dates");
  }
  if (toDate < fromDate) {
    throw new Error("To date cannot be earlier than From date");
  }
  const [fy, fm, fd] = fromDate.split("-").map(Number);
  const [ty, tm, td] = toDate.split("-").map(Number);
  const startMs = Date.UTC(fy, fm - 1, fd);
  const endMs = Date.UTC(ty, tm - 1, td);
  const dayCount = Math.round((endMs - startMs) / 86_400_000) + 1;
  if (dayCount > 366) {
    throw new Error("Backup date range cannot exceed 366 days");
  }
  return dayCount;
}

/**
 * Produces a clean, OS-safe `.xlsx` filename with period details.
 */
export function buildExportFileName(
  fromDate: string,
  toDate: string,
  customBaseName?: string
): string {
  const cleaned = (customBaseName ?? "")
    .trim()
    .replace(/\.xlsx$/i, "")
    .replace(/[\\/:*?"<>|]/g, "")
    .replace(/\s+/g, "_");

  if (cleaned) {
    return `${cleaned}.xlsx`;
  }
  const dayCount = validateDateRange(fromDate, toDate);
  if (fromDate === toDate) {
    return `MilkFlow_Backup_${fromDate}.xlsx`;
  }
  return `MilkFlow_Backup_${dayCount}Days_${fromDate}_to_${toDate}.xlsx`;
}

function toRupees(paise: number | null | undefined): number {
  return Number(((paise ?? 0) / 100).toFixed(2));
}

function toQty(milli: number | null | undefined): number {
  return Number(((milli ?? 0) / 1000).toFixed(3));
}

function safeText(val: string | null | undefined): string {
  if (val == null) return "";
  const str = String(val);
  if (!str) return "";
  // Prevent formula interpretation if opened in Excel/Sheets
  if (/^[=+\-@\t\r]/.test(str)) {
    return `'${str}`;
  }
  return str;
}

export function getBackupPreviewStats(
  db: Database.Database,
  fromDate: string,
  toDate: string
): BackupPreviewStats {
  const dayCount = validateDateRange(fromDate, toDate);
  const fromMonth = fromDate.slice(0, 7);
  const toMonth = toDate.slice(0, 7);

  const count = (sql: string, ...args: string[]) =>
    (db.prepare(sql).get(...args) as { c: number }).c;

  const pnl = getProfitAndLoss(db, fromDate, toDate);
  const trade = getTradeSummary(db, fromDate, toDate);

  const expRow = db
    .prepare(
      `SELECT COALESCE(SUM(amount_paise), 0) as total
       FROM expenses WHERE deleted_at IS NULL AND expense_date BETWEEN ? AND ?`
    )
    .get(fromDate, toDate) as { total: number };

  return {
    fromDate,
    toDate,
    dayCount,
    counts: {
      purchases: count(
        `SELECT COUNT(*) as c FROM purchases WHERE purchase_date BETWEEN ? AND ?`,
        fromDate,
        toDate
      ),
      sales: count(
        `SELECT COUNT(*) as c FROM sales WHERE sale_date BETWEEN ? AND ?`,
        fromDate,
        toDate
      ),
      deliveries: count(
        `SELECT COUNT(*) as c FROM daily_deliveries WHERE deleted_at IS NULL AND delivery_date BETWEEN ? AND ?`,
        fromDate,
        toDate
      ),
      expenses: count(
        `SELECT COUNT(*) as c FROM expenses WHERE deleted_at IS NULL AND expense_date BETWEEN ? AND ?`,
        fromDate,
        toDate
      ),
      damages: count(
        `SELECT COUNT(*) as c FROM damages WHERE deleted_at IS NULL AND damage_date BETWEEN ? AND ?`,
        fromDate,
        toDate
      ),
      returns: count(
        `SELECT COUNT(*) as c FROM returns WHERE deleted_at IS NULL AND return_date BETWEEN ? AND ?`,
        fromDate,
        toDate
      ),
      movements: count(
        `SELECT COUNT(*) as c FROM inventory_movements WHERE movement_date BETWEEN ? AND ?`,
        fromDate,
        toDate
      ),
      cashClosings: count(
        `SELECT COUNT(*) as c FROM cash_closings WHERE closing_date BETWEEN ? AND ?`,
        fromDate,
        toDate
      ),
      invoices: count(
        `SELECT COUNT(*) as c FROM monthly_invoices WHERE deleted_at IS NULL AND billing_month BETWEEN ? AND ?`,
        fromMonth,
        toMonth
      ),
      products: count(`SELECT COUNT(*) as c FROM products WHERE deleted_at IS NULL`),
      customers: count(`SELECT COUNT(*) as c FROM customers WHERE deleted_at IS NULL`),
      suppliers: count(`SELECT COUNT(*) as c FROM suppliers WHERE deleted_at IS NULL`),
    },
    totals: {
      purchaseAmount: trade.totals.purchaseAmount,
      salesAmount: trade.totals.salesAmount,
      expensesAmount: (expRow.total / 100).toFixed(2),
      netProfit: pnl.finalized.netProfit,
      closingInHandQty: trade.totals.inHandQty,
    },
  };
}

interface ColumnDef {
  header: string;
  key: string;
  width?: number;
  numFmt?: string;
}

function addFormattedSheet(
  workbook: ExcelJS.Workbook,
  name: string,
  columns: ColumnDef[],
  rows: Array<Record<string, string | number>>
): ExcelJS.Worksheet {
  const sheet = workbook.addWorksheet(name.slice(0, 31), {
    views: [{ state: "frozen", ySplit: 1 }],
  });

  sheet.columns = columns.map((col) => ({
    header: col.header,
    key: col.key,
    width: col.width ?? Math.max(col.header.length + 4, 14),
  }));

  const headerRow = sheet.getRow(1);
  headerRow.height = 24;
  headerRow.eachCell((cell) => {
    cell.font = { bold: true, color: { argb: "FFFFFFFF" }, size: 10 };
    cell.fill = {
      type: "pattern",
      pattern: "solid",
      fgColor: { argb: "FF047857" }, // Emerald-700
    };
    cell.alignment = { vertical: "middle", horizontal: "left" };
    cell.border = {
      bottom: { style: "thin", color: { argb: "FF065F46" } },
    };
  });

  for (const rowData of rows) {
    sheet.addRow(rowData);
  }

  // Apply number formats & sensible column widths
  columns.forEach((col, idx) => {
    const column = sheet.getColumn(idx + 1);
    if (col.numFmt) {
      column.numFmt = col.numFmt;
    }
    let maxLen = col.header.length + 3;
    rows.forEach((r) => {
      const v = r[col.key];
      const len = v != null ? String(v).length : 0;
      if (len + 2 > maxLen) maxLen = len + 2;
    });
    column.width = Math.min(Math.max(col.width ?? maxLen, 11), 44);
  });

  // Subtle zebra rows for readability
  sheet.eachRow((row, rowNumber) => {
    if (rowNumber === 1) return;
    row.height = 19;
    row.eachCell((cell) => {
      cell.font = { size: 10, color: { argb: "FF0F172A" } };
      cell.alignment = { vertical: "middle" };
      if (rowNumber % 2 === 0) {
        cell.fill = {
          type: "pattern",
          pattern: "solid",
          fgColor: { argb: "FFF8FAFC" },
        };
      }
    });
  });

  if (rows.length > 0) {
    sheet.autoFilter = {
      from: { row: 1, column: 1 },
      to: { row: rows.length + 1, column: columns.length },
    };
  }

  return sheet;
}

const CURRENCY_FMT = "₹#,##0.00";
const QTY_FMT = "#,##0.###";

export async function buildBackupExcelBuffer(
  db: Database.Database,
  options: {
    fromDate: string;
    toDate: string;
    actorName?: string;
    sheets?: ExportSheetId[];
  }
): Promise<Buffer> {
  const { fromDate, toDate, actorName } = options;
  const dayCount = validateDateRange(fromDate, toDate);
  const included = new Set<ExportSheetId>(
    options.sheets && options.sheets.length > 0
      ? options.sheets
      : EXPORT_SHEETS.map((s) => s.id)
  );

  const workbook = new ExcelJS.Workbook();
  workbook.creator = "MILKFLOW CRM";
  workbook.created = new Date();

  const timeline = getTimelineReport(db, fromDate, toDate);
  const trade = getTradeSummary(db, fromDate, toDate);
  const pnl = getProfitAndLoss(db, fromDate, toDate);
  const generatedAt = getIstNowIso();

  // 1. Overview & P&L
  if (included.has("overview")) {
    const overviewRows: Array<Record<string, string | number>> = [
      { section: "Backup Details", metric: "From Date", value: fromDate },
      { section: "Backup Details", metric: "To Date", value: toDate },
      { section: "Backup Details", metric: "Total Days", value: dayCount },
      { section: "Backup Details", metric: "Generated At (IST)", value: generatedAt },
      { section: "Backup Details", metric: "Exported By", value: safeText(actorName ?? "System") },
      { section: "Stock Summary", metric: "Opening In-Hand Qty", value: Number(timeline.openingInHandQty) },
      { section: "Stock Summary", metric: "Closing In-Hand Qty", value: Number(timeline.closingInHandQty) },
      { section: "Trading Totals", metric: "Total Purchase Qty", value: Number(trade.totals.purchaseQty) },
      { section: "Trading Totals", metric: "Total Purchase Amount (₹)", value: Number(trade.totals.purchaseAmount) },
      { section: "Trading Totals", metric: "Total Sales Qty", value: Number(trade.totals.salesQty) },
      { section: "Trading Totals", metric: "Total Sales Amount (₹)", value: Number(trade.totals.salesAmount) },
      { section: "Trading Totals", metric: "Cash Sales (₹)", value: Number(trade.totals.cashAmount) },
      { section: "Trading Totals", metric: "GPay Sales (₹)", value: Number(trade.totals.gpayAmount) },
      { section: "Trading Totals", metric: "Credit / Not Received (₹)", value: Number(trade.totals.notReceivedAmount) },
      { section: "Trading Totals", metric: "Delivered Qty", value: Number(timeline.totals.deliveredQty) },
      { section: "Trading Totals", metric: "Not Delivered Qty", value: Number(timeline.totals.notDeliveredQty) },
      { section: "P&L (Finalized)", metric: "Gross Sales (₹)", value: Number(pnl.finalized.grossSales) },
      { section: "P&L (Finalized)", metric: "Approved Returns (₹)", value: Number(pnl.finalized.returns) },
      { section: "P&L (Finalized)", metric: "Cost of Goods Sold / COGS (₹)", value: Number(pnl.finalized.cogs) },
      { section: "P&L (Finalized)", metric: "Damage Loss (₹)", value: Number(pnl.finalized.damageLoss) },
      { section: "P&L (Finalized)", metric: "Operating Expenses (₹)", value: Number(pnl.finalized.operatingExpenses) },
      { section: "P&L (Finalized)", metric: "Finalized Net Profit (₹)", value: Number(pnl.finalized.netProfit) },
      { section: "P&L (Projected)", metric: "Pending Sales (₹)", value: Number(pnl.estimated.pendingSales) },
      { section: "P&L (Projected)", metric: "Combined Projected Net Profit (₹)", value: Number(pnl.combinedProjectedNetProfit) },
    ];
    addFormattedSheet(
      workbook,
      "Overview & P&L",
      [
        { header: "Section", key: "section", width: 20 },
        { header: "Metric", key: "metric", width: 34 },
        { header: "Value", key: "value", width: 24 },
      ],
      overviewRows
    );
  }

  // 2. Daily Ledger
  if (included.has("daily_ledger")) {
    addFormattedSheet(
      workbook,
      "Daily Ledger",
      [
        { header: "Date", key: "date", width: 13 },
        { header: "Opening Stock", key: "openingStock", numFmt: QTY_FMT },
        { header: "Purchase Qty", key: "purchaseQty", numFmt: QTY_FMT },
        { header: "Purchase (₹)", key: "purchaseAmount", numFmt: CURRENCY_FMT },
        { header: "Sales Qty", key: "salesQty", numFmt: QTY_FMT },
        { header: "Sales (₹)", key: "salesAmount", numFmt: CURRENCY_FMT },
        { header: "Cash Sales (₹)", key: "cashAmount", numFmt: CURRENCY_FMT },
        { header: "GPay Sales (₹)", key: "gpayAmount", numFmt: CURRENCY_FMT },
        { header: "Credit Sales (₹)", key: "creditAmount", numFmt: CURRENCY_FMT },
        { header: "Delivered Qty", key: "deliveredQty", numFmt: QTY_FMT },
        { header: "Not Delivered Qty", key: "notDeliveredQty", numFmt: QTY_FMT },
        { header: "Delivery Billable (₹)", key: "deliveryAmount", numFmt: CURRENCY_FMT },
        { header: "Damage Qty", key: "damageQty", numFmt: QTY_FMT },
        { header: "Damage Loss (₹)", key: "damageLoss", numFmt: CURRENCY_FMT },
        { header: "Return Qty", key: "returnQty", numFmt: QTY_FMT },
        { header: "Restock Qty", key: "restockQty", numFmt: QTY_FMT },
        { header: "Manual Adj Qty", key: "manualAdjQty", numFmt: QTY_FMT },
        { header: "Closing Stock", key: "closingStock", numFmt: QTY_FMT },
        { header: "Cash Expense (₹)", key: "cashExpense", numFmt: CURRENCY_FMT },
        { header: "Other Expense (₹)", key: "otherExpense", numFmt: CURRENCY_FMT },
        { header: "Cash Status", key: "cashStatus", width: 12 },
        { header: "Actual Cash (₹)", key: "actualCash", numFmt: CURRENCY_FMT },
        { header: "Variance", key: "variance", width: 12 },
      ],
      timeline.days.map((d) => ({
        date: d.date,
        openingStock: Number(d.openingInHandQty),
        purchaseQty: Number(d.purchaseQty),
        purchaseAmount: Number(d.purchaseAmount),
        salesQty: Number(d.salesQty),
        salesAmount: Number(d.salesAmount),
        cashAmount: Number(d.cashAmount),
        gpayAmount: Number(d.gpayAmount),
        creditAmount: Number(d.notReceivedAmount),
        deliveredQty: Number(d.deliveredQty),
        notDeliveredQty: Number(d.notDeliveredQty),
        deliveryAmount: Number(d.deliveryAmount),
        damageQty: Number(d.damageQty),
        damageLoss: Number(d.damageLoss),
        returnQty: Number(d.returnQty),
        restockQty: Number(d.returnRestockQty),
        manualAdjQty: Number(d.manualAdjustmentQty),
        closingStock: Number(d.closingInHandQty),
        cashExpense: Number(d.cashExpense),
        otherExpense: Number(d.otherExpense),
        cashStatus: d.cashClosingStatus,
        actualCash: d.actualCashInHand != null ? Number(d.actualCashInHand) : "",
        variance: d.cashVarianceStatus ?? "",
      }))
    );
  }

  // 3. Product Summary
  if (included.has("product_summary")) {
    addFormattedSheet(
      workbook,
      "Product Summary",
      [
        { header: "Product Code", key: "code", width: 14 },
        { header: "Product Name", key: "name", width: 24 },
        { header: "Purchase Qty", key: "purchaseQty", numFmt: QTY_FMT },
        { header: "Purchase (₹)", key: "purchaseAmount", numFmt: CURRENCY_FMT },
        { header: "Sales Qty", key: "salesQty", numFmt: QTY_FMT },
        { header: "Sales (₹)", key: "salesAmount", numFmt: CURRENCY_FMT },
        { header: "Cash (₹)", key: "cashAmount", numFmt: CURRENCY_FMT },
        { header: "GPay (₹)", key: "gpayAmount", numFmt: CURRENCY_FMT },
        { header: "Credit (₹)", key: "creditAmount", numFmt: CURRENCY_FMT },
        { header: "Delivery Qty", key: "deliveryQty", numFmt: QTY_FMT },
        { header: "Damage Qty", key: "damageQty", numFmt: QTY_FMT },
        { header: "Damage Loss (₹)", key: "damageLoss", numFmt: CURRENCY_FMT },
        { header: "Restock Qty", key: "restockQty", numFmt: QTY_FMT },
        { header: "In-Hand Stock", key: "inHandQty", numFmt: QTY_FMT },
      ],
      trade.byProduct.map((p) => ({
        code: safeText(p.productCode),
        name: safeText(p.productName),
        purchaseQty: Number(p.purchaseQty),
        purchaseAmount: Number(p.purchaseAmount),
        salesQty: Number(p.salesQty),
        salesAmount: Number(p.salesAmount),
        cashAmount: Number(p.cashAmount),
        gpayAmount: Number(p.gpayAmount),
        creditAmount: Number(p.notReceivedAmount),
        deliveryQty: Number(p.deliveryQty),
        damageQty: Number(p.damageQty),
        damageLoss: Number(p.damageLoss),
        restockQty: Number(p.returnRestockQty),
        inHandQty: Number(p.inHandQty),
      }))
    );
  }

  // 4. Purchases
  if (included.has("purchases")) {
    const purRows = db
      .prepare(
        `SELECT pu.purchase_date, pu.doc_number, s.code as supplier_code, s.name as supplier_name,
                pu.category_code, pu.status, pu.total_amount_paise, pu.notes,
                p.code as product_code, p.name as product_name,
                pi.qty_milli, pi.unit_cost_paise, pi.line_total_paise
         FROM purchases pu
         JOIN purchase_items pi ON pi.purchase_id = pu.id
         JOIN suppliers s ON s.id = pu.supplier_id
         JOIN products p ON p.id = pi.product_id
         WHERE pu.purchase_date BETWEEN ? AND ?
         ORDER BY pu.purchase_date ASC, pu.doc_number ASC`
      )
      .all(fromDate, toDate) as Array<{
      purchase_date: string;
      doc_number: string;
      supplier_code: string;
      supplier_name: string;
      category_code: string;
      status: string;
      total_amount_paise: number;
      notes: string;
      product_code: string;
      product_name: string;
      qty_milli: number;
      unit_cost_paise: number;
      line_total_paise: number;
    }>;

    addFormattedSheet(
      workbook,
      "Purchases",
      [
        { header: "Date", key: "date", width: 13 },
        { header: "Doc Number", key: "docNumber", width: 18 },
        { header: "Supplier Code", key: "supplierCode", width: 14 },
        { header: "Supplier Name", key: "supplierName", width: 22 },
        { header: "Category", key: "category", width: 12 },
        { header: "Status", key: "status", width: 12 },
        { header: "Product Code", key: "productCode", width: 14 },
        { header: "Product Name", key: "productName", width: 22 },
        { header: "Qty", key: "qty", numFmt: QTY_FMT },
        { header: "Unit Cost (₹)", key: "unitCost", numFmt: CURRENCY_FMT },
        { header: "Line Total (₹)", key: "lineTotal", numFmt: CURRENCY_FMT },
        { header: "Doc Total (₹)", key: "docTotal", numFmt: CURRENCY_FMT },
        { header: "Notes", key: "notes", width: 28 },
      ],
      purRows.map((r) => ({
        date: r.purchase_date,
        docNumber: safeText(r.doc_number),
        supplierCode: safeText(r.supplier_code),
        supplierName: safeText(r.supplier_name),
        category: safeText(r.category_code),
        status: r.status,
        productCode: safeText(r.product_code),
        productName: safeText(r.product_name),
        qty: toQty(r.qty_milli),
        unitCost: toRupees(r.unit_cost_paise),
        lineTotal: toRupees(r.line_total_paise),
        docTotal: toRupees(r.total_amount_paise),
        notes: safeText(r.notes),
      }))
    );
  }

  // 5. Sales
  if (included.has("sales")) {
    const saleRows = db
      .prepare(
        `SELECT s.sale_date, s.doc_number, c.code as customer_code, c.name as customer_name,
                dr.name as route_name, s.payment_mode, s.status, s.total_amount_paise, s.notes,
                p.code as product_code, p.name as product_name,
                si.qty_milli, si.unit_price_paise, si.line_total_paise, si.line_cogs_paise
         FROM sales s
         JOIN sale_items si ON si.sale_id = s.id
         LEFT JOIN customers c ON c.id = s.customer_id
         LEFT JOIN delivery_routes dr ON dr.id = s.route_id
         JOIN products p ON p.id = si.product_id
         WHERE s.sale_date BETWEEN ? AND ?
         ORDER BY s.sale_date ASC, s.doc_number ASC`
      )
      .all(fromDate, toDate) as Array<{
      sale_date: string;
      doc_number: string;
      customer_code: string | null;
      customer_name: string | null;
      route_name: string | null;
      payment_mode: string;
      status: string;
      total_amount_paise: number;
      notes: string;
      product_code: string;
      product_name: string;
      qty_milli: number;
      unit_price_paise: number;
      line_total_paise: number;
      line_cogs_paise: number;
    }>;

    addFormattedSheet(
      workbook,
      "Sales",
      [
        { header: "Date", key: "date", width: 13 },
        { header: "Doc Number", key: "docNumber", width: 18 },
        { header: "Customer Code", key: "customerCode", width: 14 },
        { header: "Customer Name", key: "customerName", width: 22 },
        { header: "Route", key: "route", width: 16 },
        { header: "Payment Mode", key: "paymentMode", width: 14 },
        { header: "Status", key: "status", width: 12 },
        { header: "Product Code", key: "productCode", width: 14 },
        { header: "Product Name", key: "productName", width: 22 },
        { header: "Qty", key: "qty", numFmt: QTY_FMT },
        { header: "Unit Price (₹)", key: "unitPrice", numFmt: CURRENCY_FMT },
        { header: "Line Total (₹)", key: "lineTotal", numFmt: CURRENCY_FMT },
        { header: "Line COGS (₹)", key: "lineCogs", numFmt: CURRENCY_FMT },
        { header: "Doc Total (₹)", key: "docTotal", numFmt: CURRENCY_FMT },
        { header: "Notes", key: "notes", width: 28 },
      ],
      saleRows.map((r) => ({
        date: r.sale_date,
        docNumber: safeText(r.doc_number),
        customerCode: safeText(r.customer_code ?? "WALK-IN"),
        customerName: safeText(r.customer_name ?? "Counter / Walk-in"),
        route: safeText(r.route_name ?? ""),
        paymentMode: r.payment_mode,
        status: r.status,
        productCode: safeText(r.product_code),
        productName: safeText(r.product_name),
        qty: toQty(r.qty_milli),
        unitPrice: toRupees(r.unit_price_paise),
        lineTotal: toRupees(r.line_total_paise),
        lineCogs: toRupees(r.line_cogs_paise),
        docTotal: toRupees(r.total_amount_paise),
        notes: safeText(r.notes),
      }))
    );
  }

  // 6. Deliveries
  if (included.has("deliveries")) {
    const delRows = db
      .prepare(
        `SELECT dd.delivery_date, dd.doc_number, dr.name as route_name,
                c.code as customer_code, c.name as customer_name, dd.status,
                p.code as product_code, p.name as product_name,
                ddi.planned_qty_milli, ddi.delivered_qty_milli, ddi.not_delivered_qty_milli,
                ddi.unit_rate_paise, ddi.billable_amount_paise, ddi.not_delivered_reason
         FROM daily_deliveries dd
         JOIN daily_delivery_items ddi ON ddi.delivery_id = dd.id
         JOIN delivery_routes dr ON dr.id = dd.route_id
         JOIN customers c ON c.id = dd.customer_id
         JOIN products p ON p.id = ddi.product_id
         WHERE dd.deleted_at IS NULL AND dd.delivery_date BETWEEN ? AND ?
         ORDER BY dd.delivery_date ASC, dr.name ASC, c.name ASC`
      )
      .all(fromDate, toDate) as Array<{
      delivery_date: string;
      doc_number: string;
      route_name: string;
      customer_code: string;
      customer_name: string;
      status: string;
      product_code: string;
      product_name: string;
      planned_qty_milli: number;
      delivered_qty_milli: number;
      not_delivered_qty_milli: number;
      unit_rate_paise: number;
      billable_amount_paise: number;
      not_delivered_reason: string;
    }>;

    addFormattedSheet(
      workbook,
      "Deliveries",
      [
        { header: "Date", key: "date", width: 13 },
        { header: "Doc Number", key: "docNumber", width: 18 },
        { header: "Route", key: "route", width: 18 },
        { header: "Customer Code", key: "customerCode", width: 14 },
        { header: "Customer Name", key: "customerName", width: 22 },
        { header: "Status", key: "status", width: 13 },
        { header: "Product Code", key: "productCode", width: 14 },
        { header: "Product Name", key: "productName", width: 20 },
        { header: "Planned Qty", key: "plannedQty", numFmt: QTY_FMT },
        { header: "Delivered Qty", key: "deliveredQty", numFmt: QTY_FMT },
        { header: "Not Delivered Qty", key: "notDeliveredQty", numFmt: QTY_FMT },
        { header: "Rate (₹)", key: "rate", numFmt: CURRENCY_FMT },
        { header: "Billable (₹)", key: "billable", numFmt: CURRENCY_FMT },
        { header: "Not Delivered Reason", key: "reason", width: 26 },
      ],
      delRows.map((r) => ({
        date: r.delivery_date,
        docNumber: safeText(r.doc_number),
        route: safeText(r.route_name),
        customerCode: safeText(r.customer_code),
        customerName: safeText(r.customer_name),
        status: r.status,
        productCode: safeText(r.product_code),
        productName: safeText(r.product_name),
        plannedQty: toQty(r.planned_qty_milli),
        deliveredQty: toQty(r.delivered_qty_milli),
        notDeliveredQty: toQty(r.not_delivered_qty_milli),
        rate: toRupees(r.unit_rate_paise),
        billable: toRupees(r.billable_amount_paise),
        reason: safeText(r.not_delivered_reason),
      }))
    );
  }

  // 7. Expenses
  if (included.has("expenses")) {
    const expRows = db
      .prepare(
        `SELECT expense_date, doc_number, category, payment_mode, amount_paise, description
         FROM expenses
         WHERE deleted_at IS NULL AND expense_date BETWEEN ? AND ?
         ORDER BY expense_date ASC, doc_number ASC`
      )
      .all(fromDate, toDate) as Array<{
      expense_date: string;
      doc_number: string;
      category: string;
      payment_mode: string;
      amount_paise: number;
      description: string;
    }>;

    addFormattedSheet(
      workbook,
      "Expenses",
      [
        { header: "Date", key: "date", width: 13 },
        { header: "Doc Number", key: "docNumber", width: 18 },
        { header: "Category", key: "category", width: 16 },
        { header: "Payment Mode", key: "paymentMode", width: 14 },
        { header: "Amount (₹)", key: "amount", numFmt: CURRENCY_FMT },
        { header: "Description", key: "description", width: 34 },
      ],
      expRows.map((r) => ({
        date: r.expense_date,
        docNumber: safeText(r.doc_number),
        category: safeText(r.category),
        paymentMode: r.payment_mode,
        amount: toRupees(r.amount_paise),
        description: safeText(r.description),
      }))
    );
  }

  // 8. Damages & Returns
  if (included.has("damages_returns")) {
    const dmgRows = db
      .prepare(
        `SELECT d.damage_date as event_date, d.doc_number, dr.name as route_name,
                p.code as product_code, p.name as product_name,
                d.qty_milli, d.loss_amount_paise as value_paise, d.status, d.reason, d.batch_ref
         FROM damages d
         LEFT JOIN delivery_routes dr ON dr.id = d.route_id
         JOIN products p ON p.id = d.product_id
         WHERE d.deleted_at IS NULL AND d.damage_date BETWEEN ? AND ?
         ORDER BY d.damage_date ASC`
      )
      .all(fromDate, toDate) as Array<{
      event_date: string;
      doc_number: string;
      route_name: string | null;
      product_code: string;
      product_name: string;
      qty_milli: number;
      value_paise: number;
      status: string;
      reason: string;
      batch_ref: string;
    }>;

    const retRows = db
      .prepare(
        `SELECT r.return_date as event_date, r.doc_number, dr.name as route_name,
                c.name as customer_name, p.code as product_code, p.name as product_name,
                ri.qty_milli, ri.line_value_paise as value_paise, r.status,
                r.approved_for_restock, r.reason
         FROM returns r
         JOIN return_items ri ON ri.return_id = r.id
         LEFT JOIN delivery_routes dr ON dr.id = r.route_id
         LEFT JOIN customers c ON c.id = r.customer_id
         JOIN products p ON p.id = ri.product_id
         WHERE r.deleted_at IS NULL AND r.return_date BETWEEN ? AND ?
         ORDER BY r.return_date ASC`
      )
      .all(fromDate, toDate) as Array<{
      event_date: string;
      doc_number: string;
      route_name: string | null;
      customer_name: string | null;
      product_code: string;
      product_name: string;
      qty_milli: number;
      value_paise: number;
      status: string;
      approved_for_restock: number;
      reason: string;
    }>;

    const combined: Array<Record<string, string | number>> = [
      ...dmgRows.map((d) => ({
        type: "DAMAGE",
        date: d.event_date,
        docNumber: safeText(d.doc_number),
        route: safeText(d.route_name ?? "Plant / Warehouse"),
        customer: "",
        productCode: safeText(d.product_code),
        productName: safeText(d.product_name),
        qty: toQty(d.qty_milli),
        value: toRupees(d.value_paise),
        status: d.status,
        restocked: "No",
        reason: safeText(d.reason),
      })),
      ...retRows.map((r) => ({
        type: "RETURN",
        date: r.event_date,
        docNumber: safeText(r.doc_number),
        route: safeText(r.route_name ?? ""),
        customer: safeText(r.customer_name ?? ""),
        productCode: safeText(r.product_code),
        productName: safeText(r.product_name),
        qty: toQty(r.qty_milli),
        value: toRupees(r.value_paise),
        status: r.status,
        restocked: r.approved_for_restock ? "Yes" : "No",
        reason: safeText(r.reason),
      })),
    ].sort((a, b) => String(a.date).localeCompare(String(b.date)));

    addFormattedSheet(
      workbook,
      "Damages & Returns",
      [
        { header: "Type", key: "type", width: 11 },
        { header: "Date", key: "date", width: 13 },
        { header: "Doc Number", key: "docNumber", width: 18 },
        { header: "Route", key: "route", width: 18 },
        { header: "Customer", key: "customer", width: 20 },
        { header: "Product Code", key: "productCode", width: 14 },
        { header: "Product Name", key: "productName", width: 20 },
        { header: "Qty", key: "qty", numFmt: QTY_FMT },
        { header: "Loss / Value (₹)", key: "value", numFmt: CURRENCY_FMT },
        { header: "Status", key: "status", width: 13 },
        { header: "Restocked", key: "restocked", width: 11 },
        { header: "Reason", key: "reason", width: 28 },
      ],
      combined
    );
  }

  // 9. Stock Movements
  if (included.has("stock_movements")) {
    const movRows = db
      .prepare(
        `SELECT im.movement_date, p.code as product_code, p.name as product_name,
                im.category_code, im.movement_type, im.qty_delta_milli,
                im.unit_cost_paise, im.value_delta_paise,
                im.reference_type, im.negative_override_reason, im.created_at
         FROM inventory_movements im
         JOIN products p ON p.id = im.product_id
         WHERE im.movement_date BETWEEN ? AND ?
         ORDER BY im.movement_date ASC, im.created_at ASC`
      )
      .all(fromDate, toDate) as Array<{
      movement_date: string;
      product_code: string;
      product_name: string;
      category_code: string;
      movement_type: string;
      qty_delta_milli: number;
      unit_cost_paise: number;
      value_delta_paise: number;
      reference_type: string;
      negative_override_reason: string | null;
      created_at: string;
    }>;

    addFormattedSheet(
      workbook,
      "Stock Movements",
      [
        { header: "Date", key: "date", width: 13 },
        { header: "Product Code", key: "productCode", width: 14 },
        { header: "Product Name", key: "productName", width: 22 },
        { header: "Category", key: "category", width: 12 },
        { header: "Movement Type", key: "movementType", width: 20 },
        { header: "Qty Delta", key: "qtyDelta", numFmt: QTY_FMT },
        { header: "Unit Cost (₹)", key: "unitCost", numFmt: CURRENCY_FMT },
        { header: "Value Delta (₹)", key: "valueDelta", numFmt: CURRENCY_FMT },
        { header: "Reference", key: "reference", width: 18 },
        { header: "Notes / Reason", key: "reason", width: 28 },
      ],
      movRows.map((m) => ({
        date: m.movement_date,
        productCode: safeText(m.product_code),
        productName: safeText(m.product_name),
        category: safeText(m.category_code),
        movementType: m.movement_type,
        qtyDelta: toQty(m.qty_delta_milli),
        unitCost: toRupees(m.unit_cost_paise),
        valueDelta: toRupees(m.value_delta_paise),
        reference: m.reference_type,
        reason: safeText(m.negative_override_reason ?? ""),
      }))
    );
  }

  // 10. Cash Closings
  if (included.has("cash_closings")) {
    const cashRows = db
      .prepare(
        `SELECT closing_date, opening_coins_paise, cash_receipts_paise, cash_expenses_paise,
                expected_closing_paise, actual_cash_in_hand_paise, difference_paise, variance_status,
                gpay_total_paise, not_received_paise, adjustment_total_paise, status, notes
         FROM cash_closings
         WHERE closing_date BETWEEN ? AND ?
         ORDER BY closing_date ASC`
      )
      .all(fromDate, toDate) as Array<{
      closing_date: string;
      opening_coins_paise: number;
      cash_receipts_paise: number;
      cash_expenses_paise: number;
      expected_closing_paise: number;
      actual_cash_in_hand_paise: number;
      difference_paise: number;
      variance_status: string;
      gpay_total_paise: number;
      not_received_paise: number;
      adjustment_total_paise: number;
      status: string;
      notes: string;
    }>;

    addFormattedSheet(
      workbook,
      "Cash Closings",
      [
        { header: "Date", key: "date", width: 13 },
        { header: "Opening Coins (₹)", key: "openingCoins", numFmt: CURRENCY_FMT },
        { header: "Cash Receipts (₹)", key: "cashReceipts", numFmt: CURRENCY_FMT },
        { header: "Cash Expenses (₹)", key: "cashExpenses", numFmt: CURRENCY_FMT },
        { header: "Expected Closing (₹)", key: "expectedClosing", numFmt: CURRENCY_FMT },
        { header: "Actual Cash (₹)", key: "actualCash", numFmt: CURRENCY_FMT },
        { header: "Difference (₹)", key: "difference", numFmt: CURRENCY_FMT },
        { header: "Variance", key: "variance", width: 12 },
        { header: "GPay Total (₹)", key: "gpayTotal", numFmt: CURRENCY_FMT },
        { header: "Credit Pending (₹)", key: "creditTotal", numFmt: CURRENCY_FMT },
        { header: "Adjustments (₹)", key: "adjustments", numFmt: CURRENCY_FMT },
        { header: "Status", key: "status", width: 11 },
        { header: "Notes", key: "notes", width: 28 },
      ],
      cashRows.map((c) => ({
        date: c.closing_date,
        openingCoins: toRupees(c.opening_coins_paise),
        cashReceipts: toRupees(c.cash_receipts_paise),
        cashExpenses: toRupees(c.cash_expenses_paise),
        expectedClosing: toRupees(c.expected_closing_paise),
        actualCash: toRupees(c.actual_cash_in_hand_paise),
        difference: toRupees(c.difference_paise),
        variance: c.variance_status,
        gpayTotal: toRupees(c.gpay_total_paise),
        creditTotal: toRupees(c.not_received_paise),
        adjustments: toRupees(c.adjustment_total_paise),
        status: c.status,
        notes: safeText(c.notes),
      }))
    );
  }

  // 11. Monthly Invoices
  if (included.has("monthly_invoices")) {
    const fromMonth = fromDate.slice(0, 7);
    const toMonth = toDate.slice(0, 7);
    const invRows = db
      .prepare(
        `SELECT mi.invoice_number, mi.billing_month, c.code as customer_code, c.name as customer_name,
                mi.billable_days, mi.total_qty_milli, mi.subtotal_paise, mi.discount_paise,
                mi.gst_paise, mi.total_amount_paise, mi.status, mi.finalized_at
         FROM monthly_invoices mi
         JOIN customers c ON c.id = mi.customer_id
         WHERE mi.deleted_at IS NULL AND mi.billing_month BETWEEN ? AND ?
         ORDER BY mi.billing_month ASC, mi.invoice_number ASC`
      )
      .all(fromMonth, toMonth) as Array<{
      invoice_number: string;
      billing_month: string;
      customer_code: string;
      customer_name: string;
      billable_days: number;
      total_qty_milli: number;
      subtotal_paise: number;
      discount_paise: number;
      gst_paise: number;
      total_amount_paise: number;
      status: string;
      finalized_at: string | null;
    }>;

    addFormattedSheet(
      workbook,
      "Monthly Invoices",
      [
        { header: "Invoice Number", key: "invoiceNumber", width: 20 },
        { header: "Billing Month", key: "billingMonth", width: 14 },
        { header: "Customer Code", key: "customerCode", width: 15 },
        { header: "Customer Name", key: "customerName", width: 24 },
        { header: "Billable Days", key: "billableDays", width: 13 },
        { header: "Total Qty", key: "totalQty", numFmt: QTY_FMT },
        { header: "Subtotal (₹)", key: "subtotal", numFmt: CURRENCY_FMT },
        { header: "Discount (₹)", key: "discount", numFmt: CURRENCY_FMT },
        { header: "GST (₹)", key: "gst", numFmt: CURRENCY_FMT },
        { header: "Total Amount (₹)", key: "totalAmount", numFmt: CURRENCY_FMT },
        { header: "Status", key: "status", width: 12 },
        { header: "Finalized At", key: "finalizedAt", width: 24 },
      ],
      invRows.map((inv) => ({
        invoiceNumber: safeText(inv.invoice_number),
        billingMonth: inv.billing_month,
        customerCode: safeText(inv.customer_code),
        customerName: safeText(inv.customer_name),
        billableDays: inv.billable_days,
        totalQty: toQty(inv.total_qty_milli),
        subtotal: toRupees(inv.subtotal_paise),
        discount: toRupees(inv.discount_paise),
        gst: toRupees(inv.gst_paise),
        totalAmount: toRupees(inv.total_amount_paise),
        status: inv.status,
        finalizedAt: inv.finalized_at ?? "",
      }))
    );
  }

  // 12. Masters Directory
  if (included.has("masters")) {
    const prods = db
      .prepare(
        `SELECT code, name, unit, current_rate_paise, is_active FROM products WHERE deleted_at IS NULL ORDER BY code ASC`
      )
      .all() as Array<{
      code: string;
      name: string;
      unit: string;
      current_rate_paise: number;
      is_active: number;
    }>;
    const custs = db
      .prepare(
        `SELECT c.code, c.name, c.phone, c.customer_type, dr.name as route_name, c.opening_balance_paise, c.is_active
         FROM customers c LEFT JOIN delivery_routes dr ON dr.id = c.route_id
         WHERE c.deleted_at IS NULL ORDER BY c.code ASC`
      )
      .all() as Array<{
      code: string;
      name: string;
      phone: string;
      customer_type: string;
      route_name: string | null;
      opening_balance_paise: number;
      is_active: number;
    }>;
    const sups = db
      .prepare(
        `SELECT code, name, phone, opening_balance_paise, is_active FROM suppliers WHERE deleted_at IS NULL ORDER BY code ASC`
      )
      .all() as Array<{
      code: string;
      name: string;
      phone: string;
      opening_balance_paise: number;
      is_active: number;
    }>;
    const routes = db
      .prepare(
        `SELECT code, name, driver_name, is_active FROM delivery_routes WHERE deleted_at IS NULL ORDER BY sort_order ASC, code ASC`
      )
      .all() as Array<{
      code: string;
      name: string;
      driver_name: string;
      is_active: number;
    }>;

    const masterRows: Array<Record<string, string | number>> = [
      ...prods.map((p) => ({
        masterType: "PRODUCT",
        code: safeText(p.code),
        name: safeText(p.name),
        subType: safeText(p.unit),
        routeOrPhone: "",
        rateOrBalance: toRupees(p.current_rate_paise),
        status: p.is_active ? "Active" : "Inactive",
      })),
      ...custs.map((c) => ({
        masterType: "CUSTOMER",
        code: safeText(c.code),
        name: safeText(c.name),
        subType: c.customer_type,
        routeOrPhone: safeText([c.route_name, c.phone].filter(Boolean).join(" • ")),
        rateOrBalance: toRupees(c.opening_balance_paise),
        status: c.is_active ? "Active" : "Inactive",
      })),
      ...sups.map((s) => ({
        masterType: "SUPPLIER",
        code: safeText(s.code),
        name: safeText(s.name),
        subType: "SUPPLIER",
        routeOrPhone: safeText(s.phone),
        rateOrBalance: toRupees(s.opening_balance_paise),
        status: s.is_active ? "Active" : "Inactive",
      })),
      ...routes.map((r) => ({
        masterType: "ROUTE",
        code: safeText(r.code),
        name: safeText(r.name),
        subType: "ROUTE",
        routeOrPhone: safeText(r.driver_name),
        rateOrBalance: 0,
        status: r.is_active ? "Active" : "Inactive",
      })),
    ];

    addFormattedSheet(
      workbook,
      "Masters Directory",
      [
        { header: "Master Type", key: "masterType", width: 15 },
        { header: "Code", key: "code", width: 14 },
        { header: "Name", key: "name", width: 24 },
        { header: "Type / Unit", key: "subType", width: 20 },
        { header: "Route / Phone / Driver", key: "routeOrPhone", width: 26 },
        { header: "Rate / Opening Bal (₹)", key: "rateOrBalance", numFmt: CURRENCY_FMT },
        { header: "Status", key: "status", width: 11 },
      ],
      masterRows
    );
  }

  const rawBuffer = await workbook.xlsx.writeBuffer();
  return Buffer.from(rawBuffer as ArrayBuffer);
}
