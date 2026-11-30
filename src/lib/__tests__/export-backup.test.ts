import ExcelJS from "exceljs";
import { describe, expect, it } from "vitest";
import { loadActorById } from "@/lib/auth/session";
import { createDatabase } from "@/lib/db/sqlite";
import { recordExpense } from "@/lib/services/cash-reports";
import {
  buildBackupExcelBuffer,
  buildExportFileName,
  EXPORT_SHEETS,
  getBackupPreviewStats,
} from "@/lib/services/export-backup";
import { recordPurchase, recordSale } from "@/lib/services/trading";

describe("Export Excel Backup Service", () => {
  it("builds clean, OS-safe export filenames for single day, preset ranges, and custom names", () => {
    expect(buildExportFileName("2026-11-27", "2026-11-27")).toBe(
      "MilkFlow_Backup_2026-11-27.xlsx"
    );
    expect(buildExportFileName("2026-11-18", "2026-11-27")).toBe(
      "MilkFlow_Backup_10Days_2026-11-18_to_2026-11-27.xlsx"
    );
    expect(buildExportFileName("2026-10-29", "2026-11-27")).toBe(
      "MilkFlow_Backup_30Days_2026-10-29_to_2026-11-27.xlsx"
    );
    expect(buildExportFileName("2026-08-30", "2026-11-27")).toBe(
      "MilkFlow_Backup_90Days_2026-08-30_to_2026-11-27.xlsx"
    );
    expect(
      buildExportFileName("2026-11-01", "2026-11-30", "Nov Backup / Store:1.xlsx")
    ).toBe("Nov_Backup_Store1.xlsx");
  });

  it("generates accurate preview stats and multi-sheet Excel workbook across 10/30/90 day ranges", async () => {
    const db = createDatabase(":memory:");
    const admin = loadActorById(db, "user-admin")!;

    recordPurchase(db, admin, {
      supplierId: "sup-001",
      purchaseDate: "2026-11-10",
      notes: "Morning dairy load",
      items: [{ productId: "prod-p001", quantity: "50", unitCost: "22.00" }],
    });

    recordSale(db, admin, {
      saleDate: "2026-11-12",
      paymentMode: "CASH",
      notes: "Counter sale",
      items: [{ productId: "prod-p001", quantity: "20", unitPrice: "26.00" }],
    });

    recordExpense(db, admin, {
      expenseDate: "2026-11-15",
      category: "FUEL",
      paymentMode: "CASH",
      amount: "350.00",
      description: "Van diesel",
    });

    const preview30 = getBackupPreviewStats(db, "2026-10-29", "2026-11-27");
    expect(preview30.dayCount).toBe(30);
    expect(preview30.counts.purchases).toBe(1);
    expect(preview30.counts.sales).toBe(1);
    expect(preview30.counts.expenses).toBe(1);
    expect(preview30.totals.purchaseAmount).toBe("1100.00");
    expect(preview30.totals.salesAmount).toBe("520.00");
    expect(preview30.totals.expensesAmount).toBe("350.00");

    // Generate full 90-day workbook buffer and parse back via ExcelJS
    const buf = await buildBackupExcelBuffer(db, {
      fromDate: "2026-08-30",
      toDate: "2026-11-27",
      actorName: admin.fullName,
    });
    expect(buf.length).toBeGreaterThan(1000);

    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(buf as unknown as ArrayBuffer);

    expect(wb.worksheets.map((w) => w.name)).toEqual(
      EXPORT_SHEETS.map((s) => s.label.slice(0, 31))
    );

    const purSheet = wb.getWorksheet("Purchases")!;
    expect(purSheet.rowCount).toBe(2); // 1 header + 1 purchase line
    expect(purSheet.getRow(2).getCell(8).value).toBe("CM 500");
    expect(purSheet.getRow(2).getCell(9).value).toBe(50);
    expect(purSheet.getRow(2).getCell(11).value).toBe(1100);

    const ledgerSheet = wb.getWorksheet("Daily Ledger")!;
    expect(ledgerSheet.rowCount).toBe(91); // 1 header + 90 days

    // Selective sheet export
    const selectiveBuf = await buildBackupExcelBuffer(db, {
      fromDate: "2026-11-01",
      toDate: "2026-11-30",
      sheets: ["overview", "sales"],
    });
    const wbSelective = new ExcelJS.Workbook();
    await wbSelective.xlsx.load(selectiveBuf as unknown as ArrayBuffer);
    expect(wbSelective.worksheets.map((w) => w.name)).toEqual(["Overview & P&L", "Sales"]);

    db.close();
  });

  it("rejects invalid or over-limit (>366 days) date ranges", () => {
    const db = createDatabase(":memory:");
    expect(() => getBackupPreviewStats(db, "2026-11-20", "2026-11-10")).toThrow(
      /earlier than From date/i
    );
    expect(() => getBackupPreviewStats(db, "2025-01-01", "2026-11-27")).toThrow(
      /366 days/i
    );
    db.close();
  });
});
