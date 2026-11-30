import type Database from "better-sqlite3";
import type { AuthActor } from "@/lib/auth/session";
import { getIstNowIso, isValidDateStr } from "@/lib/format/date";
import { formatPaise, formatQty, parsePaise } from "@/lib/format/decimal";
import { allocateDocNumber, appendAuditLog, newId } from "@/lib/services/shared";

export interface ExpenseInput {
  expenseDate: string;
  category: string;
  paymentMode: "CASH" | "GPAY" | "BANK";
  amount: string | number;
  description: string;
}

export function recordExpense(db: Database.Database, actor: AuthActor, input: ExpenseInput) {
  if (!isValidDateStr(input.expenseDate)) {
    throw new Error(`Invalid expenseDate "${input.expenseDate}"`);
  }

  const tx = db.transaction(() => {
    const amountPaise = parsePaise(input.amount);
    if (amountPaise <= 0) throw new Error("Expense amount must be greater than 0");

    const now = getIstNowIso();
    const expenseId = newId("exp");
    const docNumber = allocateDocNumber(db, "EXPENSE", "EXP", input.expenseDate, actor.id);

    db.prepare(
      `INSERT INTO expenses (
        id, doc_number, expense_date, category, payment_mode, amount_paise, description, created_at, updated_at, created_by
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      expenseId,
      docNumber,
      input.expenseDate,
      input.category.trim().toUpperCase(),
      input.paymentMode,
      amountPaise,
      input.description,
      now,
      now,
      actor.id
    );

    const created = {
      id: expenseId,
      docNumber,
      expenseDate: input.expenseDate,
      category: input.category.trim().toUpperCase(),
      paymentMode: input.paymentMode,
      amount: formatPaise(amountPaise),
      description: input.description,
    };

    appendAuditLog(db, {
      actor,
      tableName: "expenses",
      recordId: expenseId,
      action: "INSERT",
      oldData: null,
      newData: created,
    });

    return created;
  });

  return tx();
}

function varianceStatusFromDiff(diffPaise: number): "BALANCED" | "SHORTAGE" | "EXCESS" {
  if (diffPaise === 0) return "BALANCED";
  return diffPaise < 0 ? "SHORTAGE" : "EXCESS";
}

/**
 * Rule 5:
 * - OPENING COINS = previous day's closing balance, auto carried forward.
 * - Expected Closing = Opening + Cash Receipts - Cash Expenses.
 * - Difference = Actual - Expected (SHORTAGE / EXCESS / BALANCED).
 * - GPay/digital tracked separately and NEVER added to cash in hand.
 */
export function getDailyCashSummary(db: Database.Database, dateStr: string) {
  if (!isValidDateStr(dateStr)) {
    throw new Error(`Invalid date "${dateStr}"`);
  }

  const prevClosing = db
    .prepare(
      `SELECT closing_date, actual_cash_in_hand_paise
       FROM cash_closings
       WHERE closing_date < ?
       ORDER BY closing_date DESC
       LIMIT 1`
    )
    .get(dateStr) as { closing_date: string; actual_cash_in_hand_paise: number } | undefined;

  const openingCoinsPaise = prevClosing?.actual_cash_in_hand_paise ?? 0;

  const cashSalesRow = db
    .prepare(
      `SELECT COALESCE(SUM(total_amount_paise), 0) as total
       FROM sales
       WHERE sale_date = ? AND payment_mode = 'CASH' AND status = 'CONFIRMED'`
    )
    .get(dateStr) as { total: number };

  const gpaySalesRow = db
    .prepare(
      `SELECT COALESCE(SUM(total_amount_paise), 0) as total
       FROM sales
       WHERE sale_date = ? AND payment_mode = 'GPAY' AND status = 'CONFIRMED'`
    )
    .get(dateStr) as { total: number };

  const creditSalesRow = db
    .prepare(
      `SELECT COALESCE(SUM(total_amount_paise), 0) as total
       FROM sales
       WHERE sale_date = ? AND payment_mode = 'CREDIT' AND status = 'CONFIRMED'`
    )
    .get(dateStr) as { total: number };

  const cashExpensesRow = db
    .prepare(
      `SELECT COALESCE(SUM(amount_paise), 0) as total
       FROM expenses
       WHERE expense_date = ? AND payment_mode = 'CASH' AND deleted_at IS NULL`
    )
    .get(dateStr) as { total: number };

  const expectedClosingPaise =
    openingCoinsPaise + cashSalesRow.total - cashExpensesRow.total;

  const existingClosing = db
    .prepare(`SELECT * FROM cash_closings WHERE closing_date = ?`)
    .get(dateStr) as
    | {
        id: string;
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
      }
    | undefined;

  return {
    date: dateStr,
    isLocked: Boolean(existingClosing),
    carriedForwardFromDate: prevClosing?.closing_date ?? null,
    openingCoins: formatPaise(existingClosing?.opening_coins_paise ?? openingCoinsPaise),
    cashReceipts: formatPaise(existingClosing?.cash_receipts_paise ?? cashSalesRow.total),
    cashExpenses: formatPaise(existingClosing?.cash_expenses_paise ?? cashExpensesRow.total),
    expectedClosing: formatPaise(existingClosing?.expected_closing_paise ?? expectedClosingPaise),
    actualCashInHand: existingClosing ? formatPaise(existingClosing.actual_cash_in_hand_paise) : null,
    difference: existingClosing ? formatPaise(existingClosing.difference_paise) : null,
    varianceStatus: existingClosing?.variance_status ?? null,
    gpayTotal: formatPaise(existingClosing?.gpay_total_paise ?? gpaySalesRow.total),
    notReceived: formatPaise(existingClosing?.not_received_paise ?? creditSalesRow.total),
    adjustmentTotal: existingClosing ? formatPaise(existingClosing.adjustment_total_paise) : "0.00",
    status: existingClosing?.status ?? "OPEN",
  };
}

export function closeDailyCash(
  db: Database.Database,
  actor: AuthActor,
  input: { closingDate: string; actualCashInHand: string | number; notes?: string }
) {
  if (!isValidDateStr(input.closingDate)) {
    throw new Error(`Invalid closingDate "${input.closingDate}"`);
  }

  const tx = db.transaction(() => {
    const alreadyLocked = db
      .prepare(`SELECT id FROM cash_closings WHERE closing_date = ?`)
      .get(input.closingDate);
    if (alreadyLocked) {
      throw new Error(
        `Cash closing for ${input.closingDate} is already locked; use cash_adjustments to correct it`
      );
    }

    const summary = getDailyCashSummary(db, input.closingDate);
    const openingCoinsPaise = parsePaise(summary.openingCoins);
    const cashReceiptsPaise = parsePaise(summary.cashReceipts);
    const cashExpensesPaise = parsePaise(summary.cashExpenses);
    const expectedClosingPaise = parsePaise(summary.expectedClosing);
    const actualPaise = parsePaise(input.actualCashInHand);
    const diffPaise = actualPaise - expectedClosingPaise;
    const varianceStatus = varianceStatusFromDiff(diffPaise);
    const gpayTotalPaise = parsePaise(summary.gpayTotal);
    const notReceivedPaise = parsePaise(summary.notReceived);

    const now = getIstNowIso();
    const closingId = newId("ccl");

    db.prepare(
      `INSERT INTO cash_closings (
        id, closing_date, opening_coins_paise, cash_receipts_paise, cash_expenses_paise,
        expected_closing_paise, actual_cash_in_hand_paise, difference_paise, variance_status,
        gpay_total_paise, not_received_paise, adjustment_total_paise, status, notes, closed_at, closed_by, created_at, updated_at, created_by
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 'LOCKED', ?, ?, ?, ?, ?, ?)`
    ).run(
      closingId,
      input.closingDate,
      openingCoinsPaise,
      cashReceiptsPaise,
      cashExpensesPaise,
      expectedClosingPaise,
      actualPaise,
      diffPaise,
      varianceStatus,
      gpayTotalPaise,
      notReceivedPaise,
      input.notes ?? "",
      now,
      actor.id,
      now,
      now,
      actor.id
    );

    const created = getDailyCashSummary(db, input.closingDate);
    appendAuditLog(db, {
      actor,
      tableName: "cash_closings",
      recordId: closingId,
      action: "INSERT",
      oldData: null,
      newData: created,
    });

    return created;
  });

  return tx();
}

export function adjustCashClosing(
  db: Database.Database,
  actor: AuthActor,
  input: { closingDate: string; adjustmentDelta: string | number; reason: string }
) {
  if (!isValidDateStr(input.closingDate)) {
    throw new Error(`Invalid closingDate "${input.closingDate}"`);
  }
  if (!input.reason.trim()) {
    throw new Error("Adjustment reason is required");
  }

  const tx = db.transaction(() => {
    const target = db
      .prepare(`SELECT * FROM cash_closings WHERE closing_date = ?`)
      .get(input.closingDate) as
      | {
          id: string;
          closing_date: string;
          opening_coins_paise: number;
          cash_receipts_paise: number;
          cash_expenses_paise: number;
          expected_closing_paise: number;
          actual_cash_in_hand_paise: number;
          difference_paise: number;
          variance_status: string;
          adjustment_total_paise: number;
        }
      | undefined;

    if (!target) {
      throw new Error(`No locked cash closing found for ${input.closingDate}`);
    }

    const deltaPaise = parsePaise(input.adjustmentDelta);
    if (deltaPaise === 0) throw new Error("adjustmentDelta cannot be zero");

    const now = getIstNowIso();
    const adjId = newId("cadj");
    const docNumber = allocateDocNumber(db, "CASH_ADJUSTMENT", "ADJ", input.closingDate, actor.id);

    db.prepare(
      `INSERT INTO cash_adjustments (
        id, doc_number, closing_id, closing_date, adjustment_delta_paise, reason, created_at, updated_at, created_by
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(adjId, docNumber, target.id, input.closingDate, deltaPaise, input.reason, now, now, actor.id);

    const newActualPaise = target.actual_cash_in_hand_paise + deltaPaise;
    const newAdjTotalPaise = target.adjustment_total_paise + deltaPaise;
    const newDiffPaise = newActualPaise - target.expected_closing_paise;
    const newVariance = varianceStatusFromDiff(newDiffPaise);

    db.prepare(
      `UPDATE cash_closings
       SET actual_cash_in_hand_paise = ?, adjustment_total_paise = ?, difference_paise = ?, variance_status = ?, updated_at = ?
       WHERE id = ?`
    ).run(newActualPaise, newAdjTotalPaise, newDiffPaise, newVariance, now, target.id);

    appendAuditLog(db, {
      actor,
      tableName: "cash_adjustments",
      recordId: adjId,
      action: "INSERT",
      oldData: target,
      newData: {
        docNumber,
        closingDate: input.closingDate,
        adjustmentDelta: formatPaise(deltaPaise),
        newActualCashInHand: formatPaise(newActualPaise),
        newDifference: formatPaise(newDiffPaise),
        newVarianceStatus: newVariance,
      },
      reason: input.reason,
    });

    // Recompute all subsequent locked cash closings in ONE transaction
    const laterRows = db
      .prepare(
        `SELECT * FROM cash_closings WHERE closing_date > ? ORDER BY closing_date ASC`
      )
      .all(input.closingDate) as Array<{
      id: string;
      closing_date: string;
      opening_coins_paise: number;
      cash_receipts_paise: number;
      cash_expenses_paise: number;
      expected_closing_paise: number;
      actual_cash_in_hand_paise: number;
      difference_paise: number;
      variance_status: string;
    }>;

    let carryPaise = newActualPaise;
    const recomputedDates: string[] = [];

    for (const later of laterRows) {
      const nextExpected = carryPaise + later.cash_receipts_paise - later.cash_expenses_paise;
      const nextDiff = later.actual_cash_in_hand_paise - nextExpected;
      const nextVar = varianceStatusFromDiff(nextDiff);

      db.prepare(
        `UPDATE cash_closings
         SET opening_coins_paise = ?, expected_closing_paise = ?, difference_paise = ?, variance_status = ?, updated_at = ?
         WHERE id = ?`
      ).run(carryPaise, nextExpected, nextDiff, nextVar, now, later.id);

      appendAuditLog(db, {
        actor,
        tableName: "cash_closings",
        recordId: later.id,
        action: "UPDATE",
        oldData: later,
        newData: {
          closingDate: later.closing_date,
          openingCoins: formatPaise(carryPaise),
          expectedClosing: formatPaise(nextExpected),
          difference: formatPaise(nextDiff),
          varianceStatus: nextVar,
        },
        reason: `Auto-recomputed from cash adjustment ${docNumber} on ${input.closingDate}`,
      });

      carryPaise = later.actual_cash_in_hand_paise;
      recomputedDates.push(later.closing_date);
    }

    return {
      adjustmentDocNumber: docNumber,
      adjustedDate: input.closingDate,
      recomputedLaterDates: recomputedDates,
      closing: getDailyCashSummary(db, input.closingDate),
    };
  });

  return tx();
}

/**
 * Rule 10:
 * P&L uses weighted-average costing:
 *   Net Sales - Returns - COGS - Damage Loss - Operating Expenses
 * Never sales minus purchases. Show Estimated vs Finalized separately.
 */
export function getProfitAndLoss(db: Database.Database, fromDate: string, toDate: string) {
  if (!isValidDateStr(fromDate) || !isValidDateStr(toDate)) {
    throw new Error("fromDate and toDate must be YYYY-MM-DD");
  }
  if (toDate < fromDate) {
    throw new Error("toDate cannot be earlier than fromDate");
  }

  // Confirmed direct sales (Finalized)
  const confirmedSales = db
    .prepare(
      `SELECT COALESCE(SUM(total_amount_paise), 0) as rev, COALESCE(SUM(total_cogs_paise), 0) as cogs
       FROM sales
       WHERE sale_date BETWEEN ? AND ? AND status = 'CONFIRMED'`
    )
    .get(fromDate, toDate) as { rev: number; cogs: number };

  // Finalized monthly invoices (delivery lines falling in date window)
  const finalizedInvoices = db
    .prepare(
      `SELECT COALESCE(SUM(mil.line_amount_paise), 0) as rev
       FROM monthly_invoice_lines mil
       JOIN monthly_invoices mi ON mi.id = mil.invoice_id
       WHERE mi.status = 'FINALIZED' AND mi.deleted_at IS NULL AND mil.delivery_date BETWEEN ? AND ?`
    )
    .get(fromDate, toDate) as { rev: number };

  // Draft monthly invoices (Estimated)
  const draftInvoices = db
    .prepare(
      `SELECT COALESCE(SUM(mil.line_amount_paise), 0) as rev
       FROM monthly_invoice_lines mil
       JOIN monthly_invoices mi ON mi.id = mil.invoice_id
       WHERE mi.status = 'DRAFT' AND mi.deleted_at IS NULL AND mil.delivery_date BETWEEN ? AND ?`
    )
    .get(fromDate, toDate) as { rev: number };

  // Uninvoiced deliveries (Estimated) + Delivery COGS
  const uninvoicedDeliveries = db
    .prepare(
      `SELECT COALESCE(SUM(ddi.billable_amount_paise), 0) as rev
       FROM daily_delivery_items ddi
       JOIN daily_deliveries dd ON dd.id = ddi.delivery_id
       WHERE dd.delivery_date BETWEEN ? AND ? AND dd.deleted_at IS NULL
         AND NOT EXISTS (
           SELECT 1 FROM monthly_invoice_lines mil
           WHERE mil.delivery_date = dd.delivery_date
             AND mil.product_id = ddi.product_id
             AND EXISTS (
               SELECT 1 FROM monthly_invoices mi
               WHERE mi.id = mil.invoice_id AND mi.customer_id = dd.customer_id AND mi.deleted_at IS NULL
             )
         )`
    )
    .get(fromDate, toDate) as { rev: number };

  const deliveryCogsFinalized = db
    .prepare(
      `SELECT COALESCE(SUM(ddi.cogs_paise), 0) as cogs
       FROM daily_delivery_items ddi
       JOIN daily_deliveries dd ON dd.id = ddi.delivery_id
       WHERE dd.delivery_date BETWEEN ? AND ? AND dd.deleted_at IS NULL
         AND EXISTS (
           SELECT 1 FROM monthly_invoice_lines mil
           JOIN monthly_invoices mi ON mi.id = mil.invoice_id
           WHERE mi.customer_id = dd.customer_id
             AND mi.status = 'FINALIZED' AND mi.deleted_at IS NULL
             AND mil.delivery_date = dd.delivery_date
             AND mil.product_id = ddi.product_id
         )`
    )
    .get(fromDate, toDate) as { cogs: number };

  const deliveryCogsEstimated = db
    .prepare(
      `SELECT COALESCE(SUM(ddi.cogs_paise), 0) as cogs
       FROM daily_delivery_items ddi
       JOIN daily_deliveries dd ON dd.id = ddi.delivery_id
       WHERE dd.delivery_date BETWEEN ? AND ? AND dd.deleted_at IS NULL
         AND NOT EXISTS (
           SELECT 1 FROM monthly_invoice_lines mil
           JOIN monthly_invoices mi ON mi.id = mil.invoice_id
           WHERE mi.customer_id = dd.customer_id
             AND mi.status = 'FINALIZED' AND mi.deleted_at IS NULL
             AND mil.delivery_date = dd.delivery_date
             AND mil.product_id = ddi.product_id
         )`
    )
    .get(fromDate, toDate) as { cogs: number };

  const approvedReturns = db
    .prepare(
      `SELECT COALESCE(SUM(total_value_paise), 0) as val
       FROM returns
       WHERE return_date BETWEEN ? AND ? AND status = 'APPROVED' AND deleted_at IS NULL`
    )
    .get(fromDate, toDate) as { val: number };

  const pendingReturns = db
    .prepare(
      `SELECT COALESCE(SUM(total_value_paise), 0) as val
       FROM returns
       WHERE return_date BETWEEN ? AND ? AND status IN ('RECORDED', 'INSPECTED') AND deleted_at IS NULL`
    )
    .get(fromDate, toDate) as { val: number };

  const approvedDamages = db
    .prepare(
      `SELECT COALESCE(SUM(loss_amount_paise), 0) as val
       FROM damages
       WHERE damage_date BETWEEN ? AND ? AND status = 'APPROVED' AND deleted_at IS NULL`
    )
    .get(fromDate, toDate) as { val: number };

  const expenses = db
    .prepare(
      `SELECT COALESCE(SUM(amount_paise), 0) as val
       FROM expenses
       WHERE expense_date BETWEEN ? AND ? AND deleted_at IS NULL`
    )
    .get(fromDate, toDate) as { val: number };

  const finSalesPaise = confirmedSales.rev + finalizedInvoices.rev;
  const finReturnsPaise = approvedReturns.val;
  const finCogsPaise = confirmedSales.cogs + deliveryCogsFinalized.cogs;
  const finDamagePaise = approvedDamages.val;
  const finExpensePaise = expenses.val;
  const finNetProfitPaise =
    finSalesPaise - finReturnsPaise - finCogsPaise - finDamagePaise - finExpensePaise;

  const estSalesPaise = draftInvoices.rev + uninvoicedDeliveries.rev;
  const estReturnsPaise = pendingReturns.val;
  const estCogsPaise = deliveryCogsEstimated.cogs;
  const estNetProfitPaise = estSalesPaise - estReturnsPaise - estCogsPaise;

  return {
    period: { fromDate, toDate },
    costingMethod: "WEIGHTED_AVERAGE",
    finalized: {
      grossSales: formatPaise(finSalesPaise),
      returns: formatPaise(finReturnsPaise),
      cogs: formatPaise(finCogsPaise),
      damageLoss: formatPaise(finDamagePaise),
      operatingExpenses: formatPaise(finExpensePaise),
      netProfit: formatPaise(finNetProfitPaise),
    },
    estimated: {
      pendingSales: formatPaise(estSalesPaise),
      pendingReturns: formatPaise(estReturnsPaise),
      estimatedCogs: formatPaise(estCogsPaise),
      estimatedContribution: formatPaise(estNetProfitPaise),
    },
    combinedProjectedNetProfit: formatPaise(finNetProfitPaise + estNetProfitPaise),
  };
}

export function getTradeSummary(
  db: Database.Database,
  fromDate: string,
  toDate: string,
  productId?: string
) {
  if (!isValidDateStr(fromDate) || !isValidDateStr(toDate)) {
    throw new Error("fromDate and toDate must be YYYY-MM-DD");
  }
  if (toDate < fromDate) {
    throw new Error("toDate cannot be earlier than fromDate");
  }

  const products = (productId
    ? db
        .prepare(
          `SELECT id, code, name FROM products
           WHERE is_active = 1 AND deleted_at IS NULL AND id = ?
           ORDER BY code ASC`
        )
        .all(productId)
    : db
        .prepare(
          `SELECT id, code, name FROM products
           WHERE is_active = 1 AND deleted_at IS NULL
           ORDER BY code ASC`
        )
        .all()) as Array<{ id: string; code: string; name: string }>;

  const prodFilter = (col: string) => (productId ? `AND ${col} = ?` : "");
  const rangeArgs = productId ? [fromDate, toDate, productId] : [fromDate, toDate];
  const upToArgs = productId ? [toDate, productId] : [toDate];

  // Aggregate each table with a single indexed GROUP BY pass (instead of correlated subqueries)
  const purMap = new Map(
    (
      db
        .prepare(
          `SELECT pi.product_id,
                  COALESCE(SUM(pi.qty_milli), 0) as qty,
                  COALESCE(SUM(pi.line_total_paise), 0) as amt
           FROM purchase_items pi
           JOIN purchases pu ON pu.id = pi.purchase_id
           WHERE pu.status = 'CONFIRMED' AND pu.purchase_date BETWEEN ? AND ? ${prodFilter("pi.product_id")}
           GROUP BY pi.product_id`
        )
        .all(...rangeArgs) as Array<{ product_id: string; qty: number; amt: number }>
    ).map((r) => [r.product_id, r])
  );

  const dmgMap = new Map(
    (
      db
        .prepare(
          `SELECT d.product_id,
                  COALESCE(SUM(CASE WHEN d.status IN ('PENDING', 'APPROVED') THEN d.qty_milli ELSE 0 END), 0) as qty,
                  COALESCE(SUM(CASE WHEN d.status = 'APPROVED' THEN d.loss_amount_paise ELSE 0 END), 0) as loss
           FROM damages d
           WHERE d.deleted_at IS NULL AND d.damage_date BETWEEN ? AND ? ${prodFilter("d.product_id")}
           GROUP BY d.product_id`
        )
        .all(...rangeArgs) as Array<{ product_id: string; qty: number; loss: number }>
    ).map((r) => [r.product_id, r])
  );

  const saleMap = new Map(
    (
      db
        .prepare(
          `SELECT si.product_id,
                  COALESCE(SUM(si.qty_milli), 0) as qty,
                  COALESCE(SUM(si.line_total_paise), 0) as amt,
                  COALESCE(SUM(CASE WHEN s.payment_mode = 'CASH' THEN si.qty_milli ELSE 0 END), 0) as cash_qty,
                  COALESCE(SUM(CASE WHEN s.payment_mode = 'CASH' THEN si.line_total_paise ELSE 0 END), 0) as cash_amt,
                  COALESCE(SUM(CASE WHEN s.payment_mode = 'GPAY' THEN si.qty_milli ELSE 0 END), 0) as gpay_qty,
                  COALESCE(SUM(CASE WHEN s.payment_mode = 'GPAY' THEN si.line_total_paise ELSE 0 END), 0) as gpay_amt,
                  COALESCE(SUM(CASE WHEN s.payment_mode = 'CREDIT' THEN si.qty_milli ELSE 0 END), 0) as credit_qty,
                  COALESCE(SUM(CASE WHEN s.payment_mode = 'CREDIT' THEN si.line_total_paise ELSE 0 END), 0) as credit_amt
           FROM sale_items si
           JOIN sales s ON s.id = si.sale_id
           WHERE s.status = 'CONFIRMED' AND s.sale_date BETWEEN ? AND ? ${prodFilter("si.product_id")}
           GROUP BY si.product_id`
        )
        .all(...rangeArgs) as Array<{
        product_id: string;
        qty: number;
        amt: number;
        cash_qty: number;
        cash_amt: number;
        gpay_qty: number;
        gpay_amt: number;
        credit_qty: number;
        credit_amt: number;
      }>
    ).map((r) => [r.product_id, r])
  );

  const handMap = new Map(
    (
      db
        .prepare(
          `SELECT im.product_id, COALESCE(SUM(im.qty_delta_milli), 0) as qty
           FROM inventory_movements im
           WHERE im.movement_date <= ? ${prodFilter("im.product_id")}
           GROUP BY im.product_id`
        )
        .all(...upToArgs) as Array<{ product_id: string; qty: number }>
    ).map((r) => [r.product_id, r.qty])
  );

  const delMap = new Map(
    (
      db
        .prepare(
          `SELECT ddi.product_id, COALESCE(SUM(ddi.delivered_qty_milli), 0) as qty
           FROM daily_delivery_items ddi
           JOIN daily_deliveries dd ON dd.id = ddi.delivery_id
           WHERE dd.deleted_at IS NULL AND dd.delivery_date BETWEEN ? AND ? ${prodFilter("ddi.product_id")}
           GROUP BY ddi.product_id`
        )
        .all(...rangeArgs) as Array<{ product_id: string; qty: number }>
    ).map((r) => [r.product_id, r.qty])
  );

  const retMap = new Map(
    (
      db
        .prepare(
          `SELECT ri.product_id, COALESCE(SUM(ri.qty_milli), 0) as qty
           FROM return_items ri
           JOIN returns r ON r.id = ri.return_id
           WHERE r.status = 'APPROVED' AND r.approved_for_restock = 1 AND r.deleted_at IS NULL
             AND r.return_date BETWEEN ? AND ? ${prodFilter("ri.product_id")}
           GROUP BY ri.product_id`
        )
        .all(...rangeArgs) as Array<{ product_id: string; qty: number }>
    ).map((r) => [r.product_id, r.qty])
  );

  const rows = products.map((p) => {
    const pur = purMap.get(p.id);
    const dmg = dmgMap.get(p.id);
    const sal = saleMap.get(p.id);
    return {
      product_id: p.id,
      product_code: p.code,
      product_name: p.name,
      purchase_qty_milli: pur?.qty ?? 0,
      purchase_amount_paise: pur?.amt ?? 0,
      damage_qty_milli: dmg?.qty ?? 0,
      damage_loss_paise: dmg?.loss ?? 0,
      sales_qty_milli: sal?.qty ?? 0,
      sales_amount_paise: sal?.amt ?? 0,
      cash_qty_milli: sal?.cash_qty ?? 0,
      cash_amount_paise: sal?.cash_amt ?? 0,
      gpay_qty_milli: sal?.gpay_qty ?? 0,
      gpay_amount_paise: sal?.gpay_amt ?? 0,
      not_received_qty_milli: sal?.credit_qty ?? 0,
      not_received_amount_paise: sal?.credit_amt ?? 0,
      in_hand_qty_milli: handMap.get(p.id) ?? 0,
      delivery_qty_milli: delMap.get(p.id) ?? 0,
      return_restock_qty_milli: retMap.get(p.id) ?? 0,
    };
  });

  const totals = rows.reduce(
    (acc, r) => ({
      purchaseQtyMilli: acc.purchaseQtyMilli + r.purchase_qty_milli,
      purchaseAmountPaise: acc.purchaseAmountPaise + r.purchase_amount_paise,
      damageQtyMilli: acc.damageQtyMilli + r.damage_qty_milli,
      damageLossPaise: acc.damageLossPaise + r.damage_loss_paise,
      salesQtyMilli: acc.salesQtyMilli + r.sales_qty_milli,
      salesAmountPaise: acc.salesAmountPaise + r.sales_amount_paise,
      cashQtyMilli: acc.cashQtyMilli + r.cash_qty_milli,
      cashAmountPaise: acc.cashAmountPaise + r.cash_amount_paise,
      gpayQtyMilli: acc.gpayQtyMilli + r.gpay_qty_milli,
      gpayAmountPaise: acc.gpayAmountPaise + r.gpay_amount_paise,
      notReceivedQtyMilli: acc.notReceivedQtyMilli + r.not_received_qty_milli,
      notReceivedAmountPaise: acc.notReceivedAmountPaise + r.not_received_amount_paise,
      inHandQtyMilli: acc.inHandQtyMilli + r.in_hand_qty_milli,
      deliveryQtyMilli: acc.deliveryQtyMilli + r.delivery_qty_milli,
      returnRestockQtyMilli: acc.returnRestockQtyMilli + r.return_restock_qty_milli,
    }),
    {
      purchaseQtyMilli: 0,
      purchaseAmountPaise: 0,
      damageQtyMilli: 0,
      damageLossPaise: 0,
      salesQtyMilli: 0,
      salesAmountPaise: 0,
      cashQtyMilli: 0,
      cashAmountPaise: 0,
      gpayQtyMilli: 0,
      gpayAmountPaise: 0,
      notReceivedQtyMilli: 0,
      notReceivedAmountPaise: 0,
      inHandQtyMilli: 0,
      deliveryQtyMilli: 0,
      returnRestockQtyMilli: 0,
    }
  );

  return {
    period: { fromDate, toDate },
    productId: productId ?? null,
    totals: {
      purchaseQty: formatQty(totals.purchaseQtyMilli),
      purchaseAmount: formatPaise(totals.purchaseAmountPaise),
      damageQty: formatQty(totals.damageQtyMilli),
      damageLoss: formatPaise(totals.damageLossPaise),
      salesQty: formatQty(totals.salesQtyMilli),
      salesAmount: formatPaise(totals.salesAmountPaise),
      cashQty: formatQty(totals.cashQtyMilli),
      cashAmount: formatPaise(totals.cashAmountPaise),
      gpayQty: formatQty(totals.gpayQtyMilli),
      gpayAmount: formatPaise(totals.gpayAmountPaise),
      notReceivedQty: formatQty(totals.notReceivedQtyMilli),
      notReceivedAmount: formatPaise(totals.notReceivedAmountPaise),
      inHandQty: formatQty(totals.inHandQtyMilli),
      deliveryQty: formatQty(totals.deliveryQtyMilli),
      returnRestockQty: formatQty(totals.returnRestockQtyMilli),
    },
    byProduct: rows.map((r) => ({
      productId: r.product_id,
      productCode: r.product_code,
      productName: r.product_name,
      purchaseQty: formatQty(r.purchase_qty_milli),
      purchaseAmount: formatPaise(r.purchase_amount_paise),
      damageQty: formatQty(r.damage_qty_milli),
      damageLoss: formatPaise(r.damage_loss_paise),
      salesQty: formatQty(r.sales_qty_milli),
      salesAmount: formatPaise(r.sales_amount_paise),
      cashQty: formatQty(r.cash_qty_milli),
      cashAmount: formatPaise(r.cash_amount_paise),
      gpayQty: formatQty(r.gpay_qty_milli),
      gpayAmount: formatPaise(r.gpay_amount_paise),
      notReceivedQty: formatQty(r.not_received_qty_milli),
      notReceivedAmount: formatPaise(r.not_received_amount_paise),
      inHandQty: formatQty(r.in_hand_qty_milli),
      deliveryQty: formatQty(r.delivery_qty_milli),
      returnRestockQty: formatQty(r.return_restock_qty_milli),
    })),
  };
}

function enumerateDateRange(fromDate: string, toDate: string): string[] {
  const [fy, fm, fd] = fromDate.split("-").map(Number);
  const [ty, tm, td] = toDate.split("-").map(Number);
  const startMs = Date.UTC(fy, fm - 1, fd);
  const endMs = Date.UTC(ty, tm - 1, td);
  const diffDays = Math.round((endMs - startMs) / 86_400_000) + 1;
  if (diffDays > 366) {
    throw new Error("Date range cannot exceed 366 days");
  }
  const result: string[] = [];
  for (let i = 0; i < diffDays; i++) {
    const dt = new Date(startMs + i * 86_400_000);
    result.push(dt.toISOString().slice(0, 10));
  }
  return result;
}

export function getTimelineReport(
  db: Database.Database,
  fromDate: string,
  toDate: string,
  productId?: string
) {
  if (!isValidDateStr(fromDate) || !isValidDateStr(toDate)) {
    throw new Error("fromDate and toDate must be YYYY-MM-DD");
  }
  if (toDate < fromDate) {
    throw new Error("toDate cannot be earlier than fromDate");
  }

  const dates = enumerateDateRange(fromDate, toDate);
  const prodCond = (col: string) => (productId ? `AND ${col} = ?` : "");
  const optProd = productId ? [productId] : [];

  const openingRow = db
    .prepare(
      `SELECT COALESCE(SUM(qty_delta_milli), 0) as qty
       FROM inventory_movements
       WHERE movement_date < ? ${prodCond("product_id")}`
    )
    .get(fromDate, ...optProd) as { qty: number };

  const purRows = db
    .prepare(
      `SELECT pu.purchase_date as d,
              COALESCE(SUM(pi.qty_milli), 0) as qty,
              COALESCE(SUM(pi.line_total_paise), 0) as amt
       FROM purchases pu
       JOIN purchase_items pi ON pi.purchase_id = pu.id
       WHERE pu.status = 'CONFIRMED'
         AND pu.purchase_date BETWEEN ? AND ? ${prodCond("pi.product_id")}
       GROUP BY pu.purchase_date`
    )
    .all(fromDate, toDate, ...optProd) as Array<{ d: string; qty: number; amt: number }>;

  const saleRows = db
    .prepare(
      `SELECT s.sale_date as d,
              COALESCE(SUM(si.qty_milli), 0) as qty,
              COALESCE(SUM(si.line_total_paise), 0) as amt,
              COALESCE(SUM(CASE WHEN s.payment_mode = 'CASH' THEN si.line_total_paise ELSE 0 END), 0) as cash_amt,
              COALESCE(SUM(CASE WHEN s.payment_mode = 'GPAY' THEN si.line_total_paise ELSE 0 END), 0) as gpay_amt,
              COALESCE(SUM(CASE WHEN s.payment_mode = 'CREDIT' THEN si.line_total_paise ELSE 0 END), 0) as credit_amt
       FROM sales s
       JOIN sale_items si ON si.sale_id = s.id
       WHERE s.status = 'CONFIRMED'
         AND s.sale_date BETWEEN ? AND ? ${prodCond("si.product_id")}
       GROUP BY s.sale_date`
    )
    .all(fromDate, toDate, ...optProd) as Array<{
    d: string;
    qty: number;
    amt: number;
    cash_amt: number;
    gpay_amt: number;
    credit_amt: number;
  }>;

  const delRows = db
    .prepare(
      `SELECT dd.delivery_date as d,
              COALESCE(SUM(ddi.planned_qty_milli), 0) as planned_qty,
              COALESCE(SUM(ddi.delivered_qty_milli), 0) as delivered_qty,
              COALESCE(SUM(ddi.not_delivered_qty_milli), 0) as not_delivered_qty,
              COALESCE(SUM(ddi.billable_amount_paise), 0) as amt
       FROM daily_deliveries dd
       JOIN daily_delivery_items ddi ON ddi.delivery_id = dd.id
       WHERE dd.deleted_at IS NULL AND dd.delivery_date BETWEEN ? AND ? ${prodCond("ddi.product_id")}
       GROUP BY dd.delivery_date`
    )
    .all(fromDate, toDate, ...optProd) as Array<{
    d: string;
    planned_qty: number;
    delivered_qty: number;
    not_delivered_qty: number;
    amt: number;
  }>;

  const dmgRows = db
    .prepare(
      `SELECT damage_date as d,
              COALESCE(SUM(qty_milli), 0) as qty,
              COALESCE(SUM(CASE WHEN status = 'APPROVED' THEN loss_amount_paise ELSE 0 END), 0) as loss
       FROM damages
       WHERE status IN ('PENDING', 'APPROVED') AND deleted_at IS NULL
         AND damage_date BETWEEN ? AND ? ${prodCond("product_id")}
       GROUP BY damage_date`
    )
    .all(fromDate, toDate, ...optProd) as Array<{ d: string; qty: number; loss: number }>;

  const retRows = db
    .prepare(
      `SELECT r.return_date as d,
              COALESCE(SUM(ri.qty_milli), 0) as qty,
              COALESCE(SUM(CASE WHEN r.status = 'APPROVED' AND r.approved_for_restock = 1 THEN ri.qty_milli ELSE 0 END), 0) as restock_qty
       FROM returns r
       JOIN return_items ri ON ri.return_id = r.id
       WHERE r.deleted_at IS NULL AND r.return_date BETWEEN ? AND ? ${prodCond("ri.product_id")}
       GROUP BY r.return_date`
    )
    .all(fromDate, toDate, ...optProd) as Array<{ d: string; qty: number; restock_qty: number }>;

  const movRows = db
    .prepare(
      `SELECT movement_date as d,
              COALESCE(SUM(qty_delta_milli), 0) as net_delta,
              COALESCE(SUM(CASE WHEN movement_type IN ('MANUAL_ADJUSTMENT', 'REVERSAL') THEN qty_delta_milli ELSE 0 END), 0) as manual_delta
       FROM inventory_movements
       WHERE movement_date BETWEEN ? AND ? ${prodCond("product_id")}
       GROUP BY movement_date`
    )
    .all(fromDate, toDate, ...optProd) as Array<{
    d: string;
    net_delta: number;
    manual_delta: number;
  }>;

  const expRows = db
    .prepare(
      `SELECT expense_date as d,
              COALESCE(SUM(CASE WHEN payment_mode = 'CASH' THEN amount_paise ELSE 0 END), 0) as cash_exp,
              COALESCE(SUM(CASE WHEN payment_mode <> 'CASH' THEN amount_paise ELSE 0 END), 0) as other_exp
       FROM expenses
       WHERE deleted_at IS NULL AND expense_date BETWEEN ? AND ?
       GROUP BY expense_date`
    )
    .all(fromDate, toDate) as Array<{ d: string; cash_exp: number; other_exp: number }>;

  const cashRows = db
    .prepare(
      `SELECT closing_date as d, actual_cash_in_hand_paise, difference_paise, variance_status
       FROM cash_closings
       WHERE closing_date BETWEEN ? AND ?`
    )
    .all(fromDate, toDate) as Array<{
    d: string;
    actual_cash_in_hand_paise: number;
    difference_paise: number;
    variance_status: string;
  }>;

  const purMap = new Map(purRows.map((r) => [r.d, r]));
  const saleMap = new Map(saleRows.map((r) => [r.d, r]));
  const delMap = new Map(delRows.map((r) => [r.d, r]));
  const dmgMap = new Map(dmgRows.map((r) => [r.d, r]));
  const retMap = new Map(retRows.map((r) => [r.d, r]));
  const movMap = new Map(movRows.map((r) => [r.d, r]));
  const expMap = new Map(expRows.map((r) => [r.d, r]));
  const cashMap = new Map(cashRows.map((r) => [r.d, r]));

  let runningInHandMilli = openingRow.qty;

  const totalsAcc = {
    purchaseQtyMilli: 0,
    purchaseAmountPaise: 0,
    salesQtyMilli: 0,
    salesAmountPaise: 0,
    cashAmountPaise: 0,
    gpayAmountPaise: 0,
    notReceivedAmountPaise: 0,
    deliveredQtyMilli: 0,
    notDeliveredQtyMilli: 0,
    deliveryAmountPaise: 0,
    damageQtyMilli: 0,
    damageLossPaise: 0,
    returnQtyMilli: 0,
    returnRestockQtyMilli: 0,
    manualDeltaMilli: 0,
    cashExpensePaise: 0,
    otherExpensePaise: 0,
  };

  const days = dates.map((d) => {
    const pur = purMap.get(d);
    const sal = saleMap.get(d);
    const del = delMap.get(d);
    const dmg = dmgMap.get(d);
    const ret = retMap.get(d);
    const mov = movMap.get(d);
    const exp = expMap.get(d);
    const cls = cashMap.get(d);

    const openMilli = runningInHandMilli;
    const netDeltaMilli = mov?.net_delta ?? 0;
    const closeMilli = openMilli + netDeltaMilli;
    runningInHandMilli = closeMilli;

    const purQty = pur?.qty ?? 0;
    const purAmt = pur?.amt ?? 0;
    const salQty = sal?.qty ?? 0;
    const salAmt = sal?.amt ?? 0;
    const cashAmt = sal?.cash_amt ?? 0;
    const gpayAmt = sal?.gpay_amt ?? 0;
    const creditAmt = sal?.credit_amt ?? 0;
    const delQty = del?.delivered_qty ?? 0;
    const notDelQty = del?.not_delivered_qty ?? 0;
    const delAmt = del?.amt ?? 0;
    const dmgQty = dmg?.qty ?? 0;
    const dmgLoss = dmg?.loss ?? 0;
    const retQty = ret?.qty ?? 0;
    const retRestock = ret?.restock_qty ?? 0;
    const manDelta = mov?.manual_delta ?? 0;
    const cExp = exp?.cash_exp ?? 0;
    const oExp = exp?.other_exp ?? 0;

    totalsAcc.purchaseQtyMilli += purQty;
    totalsAcc.purchaseAmountPaise += purAmt;
    totalsAcc.salesQtyMilli += salQty;
    totalsAcc.salesAmountPaise += salAmt;
    totalsAcc.cashAmountPaise += cashAmt;
    totalsAcc.gpayAmountPaise += gpayAmt;
    totalsAcc.notReceivedAmountPaise += creditAmt;
    totalsAcc.deliveredQtyMilli += delQty;
    totalsAcc.notDeliveredQtyMilli += notDelQty;
    totalsAcc.deliveryAmountPaise += delAmt;
    totalsAcc.damageQtyMilli += dmgQty;
    totalsAcc.damageLossPaise += dmgLoss;
    totalsAcc.returnQtyMilli += retQty;
    totalsAcc.returnRestockQtyMilli += retRestock;
    totalsAcc.manualDeltaMilli += manDelta;
    totalsAcc.cashExpensePaise += cExp;
    totalsAcc.otherExpensePaise += oExp;

    const hasActivity =
      purQty !== 0 ||
      salQty !== 0 ||
      delQty !== 0 ||
      notDelQty !== 0 ||
      dmgQty !== 0 ||
      retQty !== 0 ||
      manDelta !== 0 ||
      cExp !== 0 ||
      oExp !== 0 ||
      Boolean(cls);

    return {
      date: d,
      hasActivity,
      openingInHandQty: formatQty(openMilli),
      purchaseQty: formatQty(purQty),
      purchaseAmount: formatPaise(purAmt),
      salesQty: formatQty(salQty),
      salesAmount: formatPaise(salAmt),
      cashAmount: formatPaise(cashAmt),
      gpayAmount: formatPaise(gpayAmt),
      notReceivedAmount: formatPaise(creditAmt),
      deliveredQty: formatQty(delQty),
      notDeliveredQty: formatQty(notDelQty),
      deliveryAmount: formatPaise(delAmt),
      damageQty: formatQty(dmgQty),
      damageLoss: formatPaise(dmgLoss),
      returnQty: formatQty(retQty),
      returnRestockQty: formatQty(retRestock),
      manualAdjustmentQty: formatQty(manDelta),
      closingInHandQty: formatQty(closeMilli),
      cashExpense: formatPaise(cExp),
      otherExpense: formatPaise(oExp),
      cashClosingStatus: cls ? "LOCKED" : "OPEN",
      actualCashInHand: cls ? formatPaise(cls.actual_cash_in_hand_paise) : null,
      cashVarianceStatus: cls?.variance_status ?? null,
    };
  });

  return {
    period: { fromDate, toDate, productId: productId ?? null },
    openingInHandQty: formatQty(openingRow.qty),
    closingInHandQty: formatQty(runningInHandMilli),
    totals: {
      purchaseQty: formatQty(totalsAcc.purchaseQtyMilli),
      purchaseAmount: formatPaise(totalsAcc.purchaseAmountPaise),
      salesQty: formatQty(totalsAcc.salesQtyMilli),
      salesAmount: formatPaise(totalsAcc.salesAmountPaise),
      cashAmount: formatPaise(totalsAcc.cashAmountPaise),
      gpayAmount: formatPaise(totalsAcc.gpayAmountPaise),
      notReceivedAmount: formatPaise(totalsAcc.notReceivedAmountPaise),
      deliveredQty: formatQty(totalsAcc.deliveredQtyMilli),
      notDeliveredQty: formatQty(totalsAcc.notDeliveredQtyMilli),
      deliveryAmount: formatPaise(totalsAcc.deliveryAmountPaise),
      damageQty: formatQty(totalsAcc.damageQtyMilli),
      damageLoss: formatPaise(totalsAcc.damageLossPaise),
      returnQty: formatQty(totalsAcc.returnQtyMilli),
      returnRestockQty: formatQty(totalsAcc.returnRestockQtyMilli),
      manualAdjustmentQty: formatQty(totalsAcc.manualDeltaMilli),
      cashExpense: formatPaise(totalsAcc.cashExpensePaise),
      otherExpense: formatPaise(totalsAcc.otherExpensePaise),
    },
    days,
  };
}

export function updateExpense(
  db: Database.Database,
  actor: AuthActor,
  expenseId: string,
  input: { category?: string; paymentMode?: "CASH" | "GPAY" | "BANK"; amount?: string | number; description?: string }
) {
  const tx = db.transaction(() => {
    const existing = db
      .prepare(`SELECT * FROM expenses WHERE id = ? AND deleted_at IS NULL`)
      .get(expenseId) as
      | { id: string; doc_number: string; expense_date: string; amount_paise: number }
      | undefined;
    if (!existing) throw new Error(`Expense "${expenseId}" not found`);

    const locked = db
      .prepare(`SELECT id FROM cash_closings WHERE closing_date = ?`)
      .get(existing.expense_date);
    if (locked) {
      throw new Error(`Cash closing for ${existing.expense_date} is locked; use cash_adjustments`);
    }

    const amountPaise =
      input.amount !== undefined ? parsePaise(input.amount) : existing.amount_paise;
    if (amountPaise <= 0) {
      deleteExpense(db, actor, expenseId);
      return { id: expenseId, docNumber: existing.doc_number, amount: "0.00" };
    }

    const now = getIstNowIso();
    db.prepare(
      `UPDATE expenses
       SET category = COALESCE(?, category),
           payment_mode = COALESCE(?, payment_mode),
           amount_paise = ?,
           description = COALESCE(?, description),
           updated_at = ?
       WHERE id = ?`
    ).run(
      input.category ? input.category.trim().toUpperCase() : null,
      input.paymentMode ?? null,
      amountPaise,
      input.description?.trim() ?? null,
      now,
      expenseId
    );

    const updated = db.prepare(`SELECT * FROM expenses WHERE id = ?`).get(expenseId);
    appendAuditLog(db, {
      actor,
      tableName: "expenses",
      recordId: expenseId,
      action: "UPDATE",
      oldData: existing,
      newData: updated,
    });
    return updated;
  });

  return tx();
}

export function deleteExpense(db: Database.Database, actor: AuthActor, expenseId: string) {
  const tx = db.transaction(() => {
    const existing = db
      .prepare(`SELECT * FROM expenses WHERE id = ? AND deleted_at IS NULL`)
      .get(expenseId) as { id: string; expense_date: string } | undefined;
    if (!existing) throw new Error(`Expense "${expenseId}" not found`);

    const locked = db
      .prepare(`SELECT id FROM cash_closings WHERE closing_date = ?`)
      .get(existing.expense_date);
    if (locked) {
      throw new Error(`Cash closing for ${existing.expense_date} is locked; cannot delete expense`);
    }

    const now = getIstNowIso();
    db.prepare(`UPDATE expenses SET deleted_at = ?, updated_at = ? WHERE id = ?`).run(
      now,
      now,
      expenseId
    );
    appendAuditLog(db, {
      actor,
      tableName: "expenses",
      recordId: expenseId,
      action: "DELETE",
      oldData: existing,
      newData: null,
      reason: "Expense deleted",
    });
    return { deleted: true, id: expenseId };
  });

  return tx();
}

