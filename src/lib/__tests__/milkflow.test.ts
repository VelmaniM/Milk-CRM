import { describe, expect, it } from "vitest";
import { loadActorById } from "@/lib/auth/session";
import { createDatabase } from "@/lib/db/sqlite";
import { getFinancialYear } from "@/lib/format/date";
import {
  formatINR,
  formatPaise,
  formatQty,
  multiplyQtyByRatePaise,
  parsePaise,
  parseQtyMilli,
} from "@/lib/format/decimal";
import {
  adjustCashClosing,
  closeDailyCash,
  deleteExpense,
  getDailyCashSummary,
  getProfitAndLoss,
  getTimelineReport,
  getTradeSummary,
  recordExpense,
  updateExpense,
} from "@/lib/services/cash-reports";
import {
  cancelDelivery,
  deleteDraftInvoice,
  finalizeMonthlyInvoice,
  generateMonthlyInvoice,
  recordDailyDelivery,
  reconcileDailyDelivery,
} from "@/lib/services/delivery-billing";
import {
  approveDamage,
  approveReturn,
  cancelDamage,
  cancelReturn,
  inspectReturn,
  recordDamage,
  recordReturn,
  updateDamage,
} from "@/lib/services/returns-damages";
import { getDerivedStockAndAvgCost, newId } from "@/lib/services/shared";
import {
  postInventoryMovement,
  postInventoryMovementsBatch,
  recordPurchase,
  recordSale,
  reversePurchase,
  reverseSale,
  updatePurchase,
  updateSale,
} from "@/lib/services/trading";

describe("MILKFLOW Decimal & Date Helpers", () => {
  it("formats Indian currency with exact integer paise math (no float drift)", () => {
    expect(parsePaise("19.99")).toBe(1999);
    expect(parseQtyMilli("2.500")).toBe(2500);
    expect(multiplyQtyByRatePaise(2500, 1999)).toBe(4998); // 2.5 * 19.99 = 49.975 -> 49.98
    expect(formatINR(12345678)).toBe("₹1,23,456.78");
    expect(formatPaise(4998)).toBe("49.98");
    expect(formatQty(2500)).toBe("2.500");
  });

  it("computes Indian Financial Year (Apr–Mar)", () => {
    expect(getFinancialYear("2026-03-31")).toBe("FY25-26");
    expect(getFinancialYear("2026-04-01")).toBe("FY26-27");
  });
});

describe("MILKFLOW Local SQLite ERP Flows", () => {
  it("seeds 4 routes, 9 products (CURD 140 & CURD 145 separate), and 4 DEFINITION PENDING categories", () => {
    const db = createDatabase(":memory:");
    const routes = db.prepare("SELECT code, name FROM delivery_routes ORDER BY sort_order").all() as Array<{
      code: string;
      name: string;
    }>;
    expect(routes.map((r) => r.name)).toEqual([
      "VASEEKARAN Route 1",
      "VASEEKARAN Route 2",
      "KARTHI Route 1",
      "KARTHI Route 2",
    ]);

    const products = db.prepare("SELECT code, name FROM products ORDER BY code").all() as Array<{
      code: string;
      name: string;
    }>;
    expect(products).toHaveLength(9);
    expect(products.find((p) => p.code === "P007")?.name).toBe("CURD 145");
    expect(products.find((p) => p.code === "P008")?.name).toBe("CURD 140");

    const categories = db
      .prepare("SELECT code, description FROM stock_categories ORDER BY code")
      .all() as Array<{ code: string; description: string }>;
    expect(categories).toEqual([
      { code: "HAND", description: "DEFINITION PENDING" },
      { code: "HOME", description: "DEFINITION PENDING" },
      { code: "IN", description: "DEFINITION PENDING" },
      { code: "LESS", description: "DEFINITION PENDING" },
    ]);
    db.close();
  });

  it("enforces weighted-average costing, negative stock blocks, and append-only immutability", () => {
    const db = createDatabase(":memory:");
    const admin = loadActorById(db, "user-admin")!;
    const staff = loadActorById(db, "user-staff")!;

    // Purchase 100 @ 20.00 and 100 @ 24.00 => WAC = 22.00
    recordPurchase(db, admin, {
      supplierId: "sup-001",
      purchaseDate: "2026-11-10",
      items: [{ productId: "prod-p001", quantity: "100.000", unitCost: "20.00" }],
    });
    recordPurchase(db, admin, {
      supplierId: "sup-001",
      purchaseDate: "2026-11-11",
      items: [{ productId: "prod-p001", quantity: "100.000", unitCost: "24.00" }],
    });

    const stockBeforeSale = getDerivedStockAndAvgCost(db, "prod-p001")[0];
    expect(stockBeforeSale.onHandMilli).toBe(200000);
    expect(stockBeforeSale.weightedAvgCostPaise).toBe(2200);

    // Sale 50 @ 26.00 => COGS = 50 * 22.00 = 1100.00
    const sale = recordSale(db, admin, {
      saleDate: "2026-11-12",
      customerId: "cust-001",
      paymentMode: "CASH",
      items: [{ productId: "prod-p001", quantity: "50.000", unitPrice: "26.00" }],
    });
    expect(sale.totalAmount).toBe("1300.00");
    expect(sale.totalCogs).toBe("1100.00");

    // Negative stock blocked by default
    expect(() =>
      recordSale(db, staff, {
        saleDate: "2026-11-12",
        paymentMode: "CASH",
        items: [{ productId: "prod-p001", quantity: "500.000", unitPrice: "26.00" }],
      })
    ).toThrow(/Negative stock blocked/);

    // Staff cannot override negative stock
    expect(() =>
      postInventoryMovement(db, staff, {
        productId: "prod-p001",
        categoryCode: "HAND",
        movementType: "MANUAL_ADJUSTMENT",
        quantityDelta: "-500.000",
        movementDate: "2026-11-12",
        allowNegativeStock: true,
        reason: "Unauthorized test",
      })
    ).toThrow(/lacks inventory\.override_negative|not authorized/);

    // Append-only triggers block UPDATE/DELETE on inventory_movements and audit_logs
    expect(() =>
      db.prepare("UPDATE inventory_movements SET qty_delta_milli = 1").run()
    ).toThrow(/append-only/);
    expect(() => db.prepare("DELETE FROM audit_logs").run()).toThrow(/append-only/);
    db.close();
  });

  it("calculates monthly billing per effective rate/day, excludes pauses & non-billable days, is idempotent and immutable once finalized", () => {
    const db = createDatabase(":memory:");
    const admin = loadActorById(db, "user-admin")!;

    // Seed stock so deliveries succeed
    recordPurchase(db, admin, {
      supplierId: "sup-001",
      purchaseDate: "2026-11-01",
      items: [{ productId: "prod-p001", quantity: "500.000", unitCost: "20.00" }],
    });

    // Rate history: ₹25.00 from 2026-11-01, ₹27.00 from 2026-11-03
    db.prepare(
      `INSERT INTO product_rate_history (id, product_id, rate_paise, effective_from, reason, created_at, updated_at, created_by)
       VALUES (?, 'prod-p001', 2500, '2026-11-01', 'Nov 1 rate', '2026-11-01T00:00:00+05:30', '2026-11-01T00:00:00+05:30', ?),
              (?, 'prod-p001', 2700, '2026-11-03', 'Nov 3 hike', '2026-11-03T00:00:00+05:30', '2026-11-03T00:00:00+05:30', ?)`
    ).run(newId("rh"), admin.id, newId("rh"), admin.id);

    // Pause on 2026-11-02; approved non-billable day on 2026-11-04
    db.prepare(
      `INSERT INTO subscription_pauses (id, customer_id, pause_start, pause_end, reason, created_at, updated_at, created_by)
       VALUES (?, 'cust-002', '2026-11-02', '2026-11-02', 'Out of town', '2026-11-01T00:00:00+05:30', '2026-11-01T00:00:00+05:30', ?)`
    ).run(newId("pause"), admin.id);
    db.prepare(
      `INSERT INTO non_billable_days (id, non_billable_date, reason, approved_by, created_at, updated_at, created_by)
       VALUES (?, '2026-11-04', 'Festival holiday', ?, '2026-11-01T00:00:00+05:30', '2026-11-01T00:00:00+05:30', ?)`
    ).run(newId("nbd"), admin.id, admin.id);

    // Deliveries: Nov 1 (2 units @25 = 50), Nov 2 (paused -> excluded), Nov 3 (partial 1.5 of 2 @27 = 40.50), Nov 4 (non-billable -> excluded)
    const d1 = recordDailyDelivery(db, admin, {
      deliveryDate: "2026-11-01",
      routeId: "route-vasee-1",
      customerId: "cust-002",
      items: [{ productId: "prod-p001", plannedQty: "2.000", deliveredQty: "2.000" }],
    });
    reconcileDailyDelivery(db, admin, d1.id, "OK");

    recordDailyDelivery(db, admin, {
      deliveryDate: "2026-11-02",
      routeId: "route-vasee-1",
      customerId: "cust-002",
      items: [{ productId: "prod-p001", plannedQty: "2.000", deliveredQty: "2.000" }],
    });
    recordDailyDelivery(db, admin, {
      deliveryDate: "2026-11-03",
      routeId: "route-vasee-1",
      customerId: "cust-002",
      items: [
        {
          productId: "prod-p001",
          plannedQty: "2.000",
          deliveredQty: "1.500",
          notDeliveredQty: "0.500",
          notDeliveredReason: "Shortage",
        },
      ],
    });
    recordDailyDelivery(db, admin, {
      deliveryDate: "2026-11-04",
      routeId: "route-vasee-1",
      customerId: "cust-002",
      items: [{ productId: "prod-p001", plannedQty: "2.000", deliveredQty: "2.000" }],
    });

    const firstGen = generateMonthlyInvoice(db, admin, {
      customerId: "cust-002",
      billingMonth: "2026-11",
    });
    expect(firstGen.idempotentHit).toBe(false);
    expect(firstGen.invoice.billableDays).toBe(2);
    expect(firstGen.invoice.totalQty).toBe("3.500");
    expect(firstGen.invoice.totalAmount).toBe("90.50"); // 2*25 + 1.5*27

    // Idempotent second call returns existing invoice without duplicating
    const secondGen = generateMonthlyInvoice(db, admin, {
      customerId: "cust-002",
      billingMonth: "2026-11",
    });
    expect(secondGen.idempotentHit).toBe(true);
    expect(secondGen.invoice.id).toBe(firstGen.invoice.id);

    // Finalize makes invoice immutable
    finalizeMonthlyInvoice(db, admin, firstGen.invoice.id);
    expect(() =>
      db.prepare("UPDATE monthly_invoices SET total_amount_paise = 0 WHERE id = ?").run(firstGen.invoice.id)
    ).toThrow(/immutable/);
    db.close();
  });

  it("handles Returns approval gate, Damage duplicate prevention, Cash carry-forward & adjustment recomputation, and P&L", () => {
    const db = createDatabase(":memory:");
    const admin = loadActorById(db, "user-admin")!;

    recordPurchase(db, admin, {
      supplierId: "sup-001",
      purchaseDate: "2026-11-10",
      items: [{ productId: "prod-p001", quantity: "100.000", unitCost: "20.00" }],
    });

    // Return workflow: RECORDED does NOT change stock until APPROVED
    const ret = recordReturn(db, admin, {
      returnDate: "2026-11-10",
      routeId: "route-vasee-1",
      reason: "Unsold packet",
      items: [{ productId: "prod-p001", quantity: "5.000" }],
    });
    expect(getDerivedStockAndAvgCost(db, "prod-p001")[0].onHandMilli).toBe(100000);
    inspectReturn(db, admin, ret.id, { inspectionNotes: "Cold & sealed", approvedForRestock: true });
    approveReturn(db, admin, ret.id);
    expect(getDerivedStockAndAvgCost(db, "prod-p001")[0].onHandMilli).toBe(105000);

    // Damage workflow: duplicate blocked, approval creates stock-out
    const dmg = recordDamage(db, admin, {
      damageDate: "2026-11-10",
      routeId: "route-vasee-1",
      productId: "prod-p001",
      batchRef: "MORNING",
      quantity: "2.000",
      reason: "Torn pouch",
    });
    expect(() =>
      recordDamage(db, admin, {
        damageDate: "2026-11-10",
        routeId: "route-vasee-1",
        productId: "prod-p001",
        batchRef: "MORNING",
        quantity: "1.000",
        reason: "Duplicate entry",
      })
    ).toThrow(/Duplicate damage entry/);

    approveDamage(db, admin, dmg.id);
    expect(getDerivedStockAndAvgCost(db, "prod-p001")[0].onHandMilli).toBe(103000);

    // Cash Day 1: Cash sale 500, GPay sale 200 (separate!), Cash expense 100 => Expected 400
    recordSale(db, admin, {
      saleDate: "2026-11-10",
      paymentMode: "CASH",
      items: [{ productId: "prod-p001", quantity: "20.000", unitPrice: "25.00" }],
    });
    recordSale(db, admin, {
      saleDate: "2026-11-10",
      paymentMode: "GPAY",
      items: [{ productId: "prod-p001", quantity: "8.000", unitPrice: "25.00" }],
    });
    recordExpense(db, admin, {
      expenseDate: "2026-11-10",
      category: "FUEL",
      paymentMode: "CASH",
      amount: "100.00",
      description: "Van fuel",
    });

    const day1Preview = getDailyCashSummary(db, "2026-11-10");
    expect(day1Preview.expectedClosing).toBe("400.00");
    expect(day1Preview.gpayTotal).toBe("200.00");

    // Count actual ₹380 -> SHORTAGE of -20.00
    const day1Closed = closeDailyCash(db, admin, {
      closingDate: "2026-11-10",
      actualCashInHand: "380.00",
    });
    expect(day1Closed.varianceStatus).toBe("SHORTAGE");
    expect(day1Closed.difference).toBe("-20.00");

    // Day 2 auto-carries forward ₹380.00 as OPENING COINS
    const day2Closed = closeDailyCash(db, admin, {
      closingDate: "2026-11-11",
      actualCashInHand: "380.00",
    });
    expect(day2Closed.openingCoins).toBe("380.00");
    expect(day2Closed.varianceStatus).toBe("BALANCED");

    // Cash adjustment +20.00 on Day 1 recomputes Day 1 & Day 2 in ONE transaction
    const adj = adjustCashClosing(db, admin, {
      closingDate: "2026-11-10",
      adjustmentDelta: "20.00",
      reason: "Found ₹20 note",
    });
    expect(adj.closing.varianceStatus).toBe("BALANCED");
    expect(adj.recomputedLaterDates).toEqual(["2026-11-11"]);
    const day2After = getDailyCashSummary(db, "2026-11-11");
    expect(day2After.openingCoins).toBe("400.00");
    expect(day2After.varianceStatus).toBe("SHORTAGE");
    expect(day2After.difference).toBe("-20.00");

    // P&L uses weighted-average costing (Sales 700 - COGS 560 - Damage 40 - Expenses 100 = 0.00)
    const pnl = getProfitAndLoss(db, "2026-11-01", "2026-11-30");
    expect(pnl.costingMethod).toBe("WEIGHTED_AVERAGE");
    expect(pnl.finalized.grossSales).toBe("700.00");
    expect(pnl.finalized.cogs).toBe("560.00");
    expect(pnl.finalized.damageLoss).toBe("40.00");
    expect(pnl.finalized.operatingExpenses).toBe("100.00");
    expect(pnl.finalized.netProfit).toBe("0.00");

    // Record a CREDIT (No Cash Received) sale and check Trade Summary breakdown
    recordSale(db, admin, {
      saleDate: "2026-11-10",
      customerId: "cust-001",
      paymentMode: "CREDIT",
      items: [{ productId: "prod-p001", quantity: "4.000", unitPrice: "25.00" }],
    });
    const trade = getTradeSummary(db, "2026-11-01", "2026-11-30", "prod-p001");
    expect(trade.totals.purchaseQty).toBe("100.000");
    expect(trade.totals.purchaseAmount).toBe("2000.00");
    expect(trade.totals.damageQty).toBe("2.000");
    expect(trade.totals.damageLoss).toBe("40.00");
    expect(trade.totals.salesAmount).toBe("800.00");
    expect(trade.totals.cashAmount).toBe("500.00");
    expect(trade.totals.gpayAmount).toBe("200.00");
    expect(trade.totals.notReceivedAmount).toBe("100.00");
    // 100 purchased + 5 approved return - 2 approved damage - 20 cash sale - 8 gpay sale - 4 credit sale = 71.000 in hand
    expect(trade.totals.inHandQty).toBe("71.000");

    // Timeline report from start to end carries forward daily opening -> closing In Hand
    const tl = getTimelineReport(db, "2026-11-10", "2026-11-12", "prod-p001");
    expect(tl.openingInHandQty).toBe("0.000");
    expect(tl.closingInHandQty).toBe("71.000");
    expect(tl.days).toHaveLength(3);
    expect(tl.days[0].date).toBe("2026-11-10");
    expect(tl.days[0].openingInHandQty).toBe("0.000");
    expect(tl.days[0].purchaseQty).toBe("100.000");
    expect(tl.days[0].closingInHandQty).toBe("71.000");
    expect(tl.days[1].openingInHandQty).toBe("71.000");
    expect(tl.days[1].closingInHandQty).toBe("71.000");

    // Tally period-scoped stock: on 2026-11-11 opening is 71, inward 0, outward 0, closing 71
    const nov11Stock = getDerivedStockAndAvgCost(db, "prod-p001", {
      fromDate: "2026-11-11",
      toDate: "2026-11-11",
    })[0];
    expect(nov11Stock.openingMilli).toBe(71000);
    expect(nov11Stock.totalInMilli).toBe(0);
    expect(nov11Stock.totalOutMilli).toBe(0);
    expect(nov11Stock.onHandMilli).toBe(71000);
    db.close();
  });

  it("supports full CRUD (edit/update and safe reversal/cancel) across purchases, sales, deliveries, invoices, damages, returns, and expenses", () => {
    const db = createDatabase(":memory:");
    const admin = loadActorById(db, "user-admin")!;

    // Purchase Add -> Update -> Delete (Reverse)
    const pur1 = recordPurchase(db, admin, {
      supplierId: "sup-001",
      purchaseDate: "2026-11-12",
      items: [{ productId: "prod-p001", quantity: "50", unitCost: "20" }],
    });
    const pur2 = updatePurchase(db, admin, pur1.id, {
      supplierId: "sup-001",
      purchaseDate: "2026-11-12",
      items: [{ productId: "prod-p001", quantity: "80", unitCost: "20" }],
    });
    expect(getDerivedStockAndAvgCost(db, "prod-p001")[0].onHandMilli).toBe(80000);

    // Sale Add -> Update -> Reverse
    const sal1 = recordSale(db, admin, {
      saleDate: "2026-11-12",
      paymentMode: "CASH",
      items: [{ productId: "prod-p001", quantity: "10", unitPrice: "25" }],
    });
    const sal2 = updateSale(db, admin, sal1.id, {
      saleDate: "2026-11-12",
      paymentMode: "GPAY",
      items: [{ productId: "prod-p001", quantity: "20", unitPrice: "25" }],
    });
    expect(getDerivedStockAndAvgCost(db, "prod-p001")[0].onHandMilli).toBe(60000);
    reverseSale(db, admin, sal2.id);
    expect(getDerivedStockAndAvgCost(db, "prod-p001")[0].onHandMilli).toBe(80000);

    // Delivery Add -> Cancel reverses stock
    const del = recordDailyDelivery(db, admin, {
      deliveryDate: "2026-11-12",
      routeId: "route-vasee-1",
      customerId: "cust-002",
      items: [{ productId: "prod-p001", plannedQty: "5", deliveredQty: "5" }],
    });
    expect(getDerivedStockAndAvgCost(db, "prod-p001")[0].onHandMilli).toBe(75000);
    cancelDelivery(db, admin, del.id);
    expect(getDerivedStockAndAvgCost(db, "prod-p001")[0].onHandMilli).toBe(80000);

    // Draft invoice can be deleted; Finalized cannot
    const inv = generateMonthlyInvoice(db, admin, {
      customerId: "cust-002",
      billingMonth: "2026-11",
    });
    deleteDraftInvoice(db, admin, inv.invoice.id);

    // Damage Update & Cancel (after approve)
    const dmg = recordDamage(db, admin, {
      damageDate: "2026-11-12",
      productId: "prod-p001",
      quantity: "2",
      reason: "Leak",
    });
    updateDamage(db, admin, dmg.id, { quantity: "4", reason: "Updated leak" });
    approveDamage(db, admin, dmg.id);
    expect(getDerivedStockAndAvgCost(db, "prod-p001")[0].onHandMilli).toBe(76000);
    cancelDamage(db, admin, dmg.id);
    expect(getDerivedStockAndAvgCost(db, "prod-p001")[0].onHandMilli).toBe(80000);

    // Return Cancel after approve reverses restock
    const ret = recordReturn(db, admin, {
      returnDate: "2026-11-12",
      reason: "Unsold",
      items: [{ productId: "prod-p001", quantity: "5" }],
    });
    inspectReturn(db, admin, ret.id, { inspectionNotes: "OK", approvedForRestock: true });
    approveReturn(db, admin, ret.id);
    expect(getDerivedStockAndAvgCost(db, "prod-p001")[0].onHandMilli).toBe(85000);
    cancelReturn(db, admin, ret.id);
    expect(getDerivedStockAndAvgCost(db, "prod-p001")[0].onHandMilli).toBe(80000);

    // Reverse the edited purchase too
    reversePurchase(db, admin, pur2.id);
    expect(getDerivedStockAndAvgCost(db, "prod-p001")[0].onHandMilli).toBe(0);

    // Expense Update & Delete
    const exp = recordExpense(db, admin, {
      expenseDate: "2026-11-12",
      category: "FUEL",
      paymentMode: "CASH",
      amount: "100",
      description: "Diesel",
    });
    updateExpense(db, admin, exp.id, { amount: "120", description: "Updated diesel" });
    deleteExpense(db, admin, exp.id);
    expect(getDailyCashSummary(db, "2026-11-12").cashExpenses).toBe("0.00");
    db.close();
  });

  it("applies postInventoryMovementsBatch atomically across products and rolls back on failure", () => {
    const db = createDatabase(":memory:");
    const admin = loadActorById(db, "user-admin")!;

    // Batch Add across P001 and P002
    const added = postInventoryMovementsBatch(db, admin, [
      {
        productId: "prod-p001",
        categoryCode: "IN",
        movementType: "MANUAL_ADJUSTMENT",
        quantityDelta: "25",
        movementDate: "2026-11-12",
        reason: "Manual sheet add P001",
      },
      {
        productId: "prod-p002",
        categoryCode: "IN",
        movementType: "MANUAL_ADJUSTMENT",
        quantityDelta: "15",
        movementDate: "2026-11-12",
        reason: "Manual sheet add P002",
      },
    ]);
    expect(added).toHaveLength(2);
    expect(getDerivedStockAndAvgCost(db, "prod-p001")[0].onHandMilli).toBe(25000);
    expect(getDerivedStockAndAvgCost(db, "prod-p002")[0].onHandMilli).toBe(15000);

    // Mixed Add + Less succeeds cleanly when sufficient stock exists
    postInventoryMovementsBatch(db, admin, [
      {
        productId: "prod-p001",
        categoryCode: "LESS",
        movementType: "MANUAL_ADJUSTMENT",
        quantityDelta: "-5",
        movementDate: "2026-11-12",
        reason: "Manual sheet less P001",
      },
      {
        productId: "prod-p002",
        categoryCode: "HOME",
        movementType: "MANUAL_ADJUSTMENT",
        quantityDelta: "-3",
        movementDate: "2026-11-12",
        reason: "Home consumption P002",
      },
    ]);
    expect(getDerivedStockAndAvgCost(db, "prod-p001")[0].onHandMilli).toBe(20000);
    expect(getDerivedStockAndAvgCost(db, "prod-p002")[0].onHandMilli).toBe(12000);

    // Atomic rollback: valid row + invalid negative-stock row leaves BOTH unchanged
    expect(() =>
      postInventoryMovementsBatch(db, admin, [
        {
          productId: "prod-p001",
          categoryCode: "LESS",
          movementType: "MANUAL_ADJUSTMENT",
          quantityDelta: "-5",
          movementDate: "2026-11-12",
          reason: "Should roll back",
        },
        {
          productId: "prod-p002",
          categoryCode: "LESS",
          movementType: "MANUAL_ADJUSTMENT",
          quantityDelta: "-99",
          movementDate: "2026-11-12",
          reason: "Exceeds 12 available",
        },
      ])
    ).toThrow(/Negative stock/);

    expect(getDerivedStockAndAvgCost(db, "prod-p001")[0].onHandMilli).toBe(20000);
    expect(getDerivedStockAndAvgCost(db, "prod-p002")[0].onHandMilli).toBe(12000);

    // Verify updating purchase with quantity 0 reverses it cleanly without throwing
    const initialPurStock = getDerivedStockAndAvgCost(db, "prod-p001")[0].onHandMilli;
    const pur = recordPurchase(db, admin, {
      supplierId: "sup-001",
      purchaseDate: "2026-11-12",
      categoryCode: "IN",
      items: [{ productId: "prod-p001", quantity: "15", unitCost: "22" }],
    });
    expect(getDerivedStockAndAvgCost(db, "prod-p001")[0].onHandMilli).toBe(initialPurStock + 15000);

    // Update with quantity: "0" should reverse and set total to 0.00
    const zeroUpdatedPur = updatePurchase(db, admin, pur.id, {
      supplierId: "sup-001",
      purchaseDate: "2026-11-12",
      categoryCode: "IN",
      items: [{ productId: "prod-p001", quantity: "0", unitCost: "22" }],
    });
    expect(zeroUpdatedPur.totalAmount).toBe("0.00");
    // Stock is restored back
    expect(getDerivedStockAndAvgCost(db, "prod-p001")[0].onHandMilli).toBe(initialPurStock);

    db.close();
  });
});

