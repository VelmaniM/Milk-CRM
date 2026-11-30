import ExcelJS from "exceljs";
import { describe, expect, it } from "vitest";
import { loadActorById } from "@/lib/auth/session";
import { createDatabase } from "@/lib/db/sqlite";
import {
  adjustCashClosing,
  closeDailyCash,
  getDailyCashSummary,
  getProfitAndLoss,
  getTimelineReport,
  getTradeSummary,
  recordExpense,
  updateExpense,
} from "@/lib/services/cash-reports";
import {
  finalizeMonthlyInvoice,
  generateMonthlyInvoice,
  recordDailyDelivery,
} from "@/lib/services/delivery-billing";
import {
  buildBackupExcelBuffer,
  buildExportFileName,
  EXPORT_SHEETS,
  getBackupPreviewStats,
} from "@/lib/services/export-backup";
import {
  approveDamage,
  approveReturn,
  inspectReturn,
  recordDamage,
  recordReturn,
} from "@/lib/services/returns-damages";
import { getDerivedStockAndAvgCost } from "@/lib/services/shared";
import {
  postInventoryMovement,
  recordPurchase,
  recordSale,
  updatePurchase,
  updateSale,
} from "@/lib/services/trading";

describe("20-Day End-to-End Continuous Dairy Business Simulation", () => {
  it("runs a full 20-day workflow from setup & daily operations to billing, P&L, and 12-sheet Excel export", async () => {
    const db = createDatabase(":memory:");
    const admin = loadActorById(db, "user-admin")!;
    const manager = loadActorById(db, "user-manager")!;

    // 1. Setup realistic product selling rates
    const rates: Array<[string, number]> = [
      ["prod-p001", 2600], // CM 500 = Rs. 26
      ["prod-p002", 1200], // CM 200 = Rs. 12
      ["prod-p003", 3200], // GOLD 500 = Rs. 32
      ["prod-p004", 2500], // T.MATE 500 = Rs. 25
      ["prod-p005", 4800], // T.MATE 1000 = Rs. 48
      ["prod-p006", 3500], // CURD 500 = Rs. 35
      ["prod-p007", 1500], // CURD 145 = Rs. 15
      ["prod-p008", 1400], // CURD 140 = Rs. 14
      ["prod-p009", 1200], // BUTTER MILK = Rs. 12
    ];
    for (const [prodId, ratePaise] of rates) {
      db.prepare(`UPDATE products SET current_rate_paise = ? WHERE id = ?`).run(ratePaise, prodId);
      db.prepare(
        `INSERT INTO product_rate_history (id, product_id, rate_paise, effective_from, reason, created_at, updated_at, created_by)
         VALUES (?, ?, ?, '2026-11-01', '20-day simulation rate card', '2026-11-01T06:00:00+05:30', '2026-11-01T06:00:00+05:30', 'user-admin')`
      ).run(`rh-sim-${prodId}`, prodId, ratePaise);
    }

    // Add customer pause on Nov 10-11 for cust-002
    db.prepare(
      `INSERT INTO subscription_pauses (id, customer_id, pause_start, pause_end, reason, created_at, updated_at, created_by)
       VALUES ('pause-sim-1', 'cust-002', '2026-11-10', '2026-11-11', 'Festival travel', '2026-11-01T06:00:00+05:30', '2026-11-01T06:00:00+05:30', 'user-manager')`
    ).run();

    // 2. Simulate 20 continuous days: 2026-11-01 -> 2026-11-20
    const days = Array.from({ length: 20 }, (_, i) =>
      `2026-11-${String(i + 1).padStart(2, "0")}`
    );

    let reEditedPurchaseId = "";
    let reEditedSaleId = "";
    let zeroRemovedExpenseId = "";

    for (let idx = 0; idx < days.length; idx++) {
      const day = days[idx];
      const dayNum = idx + 1;

      // Morning Purchases (varying rates to test Weighted-Average Costing)
      const p001Cost = dayNum <= 10 ? "21.50" : "22.50";
      const pur = recordPurchase(db, manager, {
        supplierId: "sup-001",
        purchaseDate: day,
        notes: `Morning plant load Day ${dayNum}`,
        items: [
          { productId: "prod-p001", quantity: "80", unitCost: p001Cost },
          { productId: "prod-p003", quantity: "40", unitCost: "27.00" },
          { productId: "prod-p006", quantity: "25", unitCost: "29.00" },
        ],
      });
      if (dayNum === 3) reEditedPurchaseId = pur.id;

      // Re-edit workflow on Day 3
      if (dayNum === 3) {
        updatePurchase(db, manager, reEditedPurchaseId, {
          supplierId: "sup-001",
          purchaseDate: day,
          notes: "Corrected Day 3 morning load",
          items: [
            { productId: "prod-p001", quantity: "90", unitCost: p001Cost },
            { productId: "prod-p003", quantity: "0", unitCost: "27.00" }, // 0-qty item dropped cleanly
            { productId: "prod-p006", quantity: "30", unitCost: "29.00" },
          ],
        });
      }

      // Daily Route Delivery to Subscriber (skip paused days Nov 10 & 11)
      if (dayNum !== 10 && dayNum !== 11) {
        const isPartial = dayNum === 6;
        recordDailyDelivery(db, manager, {
          deliveryDate: day,
          routeId: "route-vasee-1",
          customerId: "cust-002",
          items: [
            {
              productId: "prod-p001",
              plannedQty: "4",
              deliveredQty: isPartial ? "3" : "4",
              notDeliveredQty: isPartial ? "1" : "0",
              notDeliveredReason: isPartial ? "Extra packet not needed" : "",
            },
          ],
        });
      }

      // Direct Counter & Wholesale Sales (Cash, GPay, Credit)
      const cashSale = recordSale(db, manager, {
        saleDate: day,
        paymentMode: "CASH",
        notes: `Morning counter cash Day ${dayNum}`,
        items: [
          { productId: "prod-p001", quantity: "35", unitPrice: "26.00" },
          { productId: "prod-p006", quantity: "12", unitPrice: "35.00" },
        ],
      });
      if (dayNum === 5) reEditedSaleId = cashSale.id;

      if (dayNum === 5) {
        updateSale(db, manager, reEditedSaleId, {
          saleDate: day,
          paymentMode: "CASH",
          notes: "Updated Day 5 cash sale",
          items: [
            { productId: "prod-p001", quantity: "40", unitPrice: "26.00" },
            { productId: "prod-p006", quantity: "15", unitPrice: "35.00" },
          ],
        });
      }

      recordSale(db, manager, {
        saleDate: day,
        customerId: "cust-001",
        paymentMode: "GPAY",
        notes: `Guru Store GPay Day ${dayNum}`,
        items: [
          { productId: "prod-p003", quantity: "20", unitPrice: "32.00" },
        ],
      });

      if (dayNum % 2 === 0) {
        recordSale(db, manager, {
          saleDate: day,
          customerId: "cust-001",
          paymentMode: "CREDIT",
          notes: `Guru Store credit Day ${dayNum}`,
          items: [{ productId: "prod-p001", quantity: "10", unitPrice: "26.00" }],
        });
      }

      // Manual stock adjustment (HOME consumption on every 2nd day)
      if (dayNum % 2 === 1) {
        postInventoryMovement(db, manager, {
          productId: "prod-p001",
          categoryCode: "HOME",
          movementType: "MANUAL_ADJUSTMENT",
          quantityDelta: "-1",
          movementDate: day,
          reason: `Staff tea / home use Day ${dayNum}`,
        });
      }

      // Damages (Days 2, 6, 12, 16 approved; Day 20 left PENDING)
      if ([2, 6, 12, 16, 20].includes(dayNum)) {
        const dmg = recordDamage(db, manager, {
          damageDate: day,
          routeId: "route-vasee-1",
          productId: "prod-p001",
          batchRef: `D${dayNum}`,
          quantity: "2",
          reason: `Packet leakage Day ${dayNum}`,
        });
        if (dayNum !== 20) {
          approveDamage(db, admin, dmg.id);
        }
      }

      // Returns (Days 4 & 10 approved for restock, Day 14 rejected, Day 20 left RECORDED)
      if ([4, 10, 14, 20].includes(dayNum)) {
        const ret = recordReturn(db, manager, {
          returnDate: day,
          routeId: "route-karthi-1",
          customerId: "cust-001",
          reason: `Unsold crate Day ${dayNum}`,
          items: [{ productId: "prod-p006", quantity: "2" }],
        });
        if (dayNum === 4 || dayNum === 10) {
          inspectReturn(db, manager, ret.id, {
            inspectionNotes: "Sealed & chilled OK",
            approvedForRestock: true,
          });
          approveReturn(db, admin, ret.id);
        } else if (dayNum === 14) {
          inspectReturn(db, manager, ret.id, {
            inspectionNotes: "Curd spoiled",
            approvedForRestock: false,
          });
          approveReturn(db, admin, ret.id);
        }
      }

      // Daily Expenses (Fuel & Van maintenance)
      const exp = recordExpense(db, manager, {
        expenseDate: day,
        category: dayNum % 5 === 0 ? "SALARY" : "FUEL",
        paymentMode: "CASH",
        amount: dayNum % 5 === 0 ? "1200.00" : "300.00",
        description: dayNum % 5 === 0 ? `Staff advance Day ${dayNum}` : `Route diesel Day ${dayNum}`,
      });
      if (dayNum === 8) zeroRemovedExpenseId = exp.id;

      // Test 0-value update on Day 8 expense -> cleanly deletes without error
      if (dayNum === 8) {
        updateExpense(db, manager, zeroRemovedExpenseId, { amount: 0 });
      }

      // Close Cash Drawer for Days 1..19 (leave Day 20 open for live counter operations)
      if (dayNum <= 19) {
        const summary = getDailyCashSummary(db, day);
        const expectedNum = Number(summary.expectedClosing);
        // Simulate Rs 50 shortage on Day 9
        const actualNum = dayNum === 9 ? expectedNum - 50 : expectedNum;
        closeDailyCash(db, manager, {
          closingDate: day,
          actualCashInHand: actualNum.toFixed(2),
          notes: dayNum === 9 ? "Shortage found at evening count" : `Day ${dayNum} balanced`,
        });
      }
    }

    // 3. Test retroactive cash adjustment on Day 9 (+50.00) -> auto-recomputes Days 10..19
    const adj = adjustCashClosing(db, admin, {
      closingDate: "2026-11-09",
      adjustmentDelta: "50.00",
      reason: "Found misplaced ₹50 note in crate bag",
    });
    expect(adj.recomputedLaterDates).toHaveLength(10); // Nov 10..19

    // Verify carry-forward continuity across all 19 closed days
    for (let i = 0; i < 18; i++) {
      const curr = getDailyCashSummary(db, days[i]);
      const next = getDailyCashSummary(db, days[i + 1]);
      expect(next.openingCoins).toBe(curr.actualCashInHand);
      if (days[i] === "2026-11-10") {
        // Day 10 inherits +50 higher opening balance from Day 9 adjustment
        expect(curr.varianceStatus).toBe("SHORTAGE");
      } else {
        expect(curr.varianceStatus).toBe("BALANCED");
      }
    }

    // 4. Generate & Finalize Monthly Invoice for cust-002 (2026-11)
    const invRes = generateMonthlyInvoice(db, manager, {
      customerId: "cust-002",
      billingMonth: "2026-11",
    });
    // Delivered on 18 days (20 days minus Nov 10 & 11 pause)
    expect(invRes.invoice.billableDays).toBe(18);
    // 17 days * 4 + Day 6 * 3 = 71 units of CM 500 @ ₹26 = ₹1846.00
    expect(Number(invRes.invoice.totalQty)).toBe(71);
    expect(invRes.invoice.totalAmount).toBe("1846.00");

    finalizeMonthlyInvoice(db, admin, invRes.invoice.id);
    // Finalized invoice trigger must reject edits
    expect(() =>
      db.prepare(`UPDATE monthly_invoices SET discount_paise = 100 WHERE id = ?`).run(invRes.invoice.id)
    ).toThrow(/immutable/i);

    // 5. Verify 20-day Timeline, Trade Summary, and P&L consistency
    const timeline = getTimelineReport(db, "2026-11-01", "2026-11-20");
    expect(timeline.days).toHaveLength(20);
    expect(timeline.days.every((d) => d.hasActivity)).toBe(true);

    const pnl = getProfitAndLoss(db, "2026-11-01", "2026-11-20");
    const expectedNetProfit =
      Number(pnl.finalized.grossSales) -
      Number(pnl.finalized.returns) -
      Number(pnl.finalized.cogs) -
      Number(pnl.finalized.damageLoss) -
      Number(pnl.finalized.operatingExpenses);
    expect(Number(pnl.finalized.netProfit)).toBeCloseTo(expectedNetProfit, 2);

    const trade = getTradeSummary(db, "2026-11-01", "2026-11-20");
    const stockSummary = getDerivedStockAndAvgCost(db);
    expect(Number(trade.totals.inHandQty)).toBe(
      stockSummary.reduce((acc, s) => acc + s.onHandMilli / 1000, 0)
    );

    // 6. Full 20-Day Excel Export & Verification
    const preview = getBackupPreviewStats(db, "2026-11-01", "2026-11-20");
    expect(preview.dayCount).toBe(20);
    // 20 daily purchases + 1 REVERSED audit row from Day 3 re-edit = 21 rows
    expect(preview.counts.purchases).toBe(21);
    expect(preview.counts.deliveries).toBe(18);
    expect(preview.counts.cashClosings).toBe(19);
    expect(preview.counts.invoices).toBe(1);
    // 20 expenses inserted, Day 8 deleted via 0-value => 19 active expenses
    expect(preview.counts.expenses).toBe(19);

    const fileName = buildExportFileName("2026-11-01", "2026-11-20");
    expect(fileName).toBe("MilkFlow_Backup_20Days_2026-11-01_to_2026-11-20.xlsx");

    const xlsxBuf = await buildBackupExcelBuffer(db, {
      fromDate: "2026-11-01",
      toDate: "2026-11-20",
      actorName: manager.fullName,
    });
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(xlsxBuf as unknown as ArrayBuffer);

    expect(wb.worksheets.map((w) => w.name)).toEqual(
      EXPORT_SHEETS.map((s) => s.label.slice(0, 31))
    );
    expect(wb.getWorksheet("Daily Ledger")!.rowCount).toBe(21); // 1 header + 20 days
    expect(wb.getWorksheet("Cash Closings")!.rowCount).toBe(20); // 1 header + 19 closed days
    expect(wb.getWorksheet("Expenses")!.rowCount).toBe(20); // 1 header + 19 active expenses
    expect(wb.getWorksheet("Monthly Invoices")!.rowCount).toBe(2); // 1 header + 1 invoice

    db.close();
  });
});
