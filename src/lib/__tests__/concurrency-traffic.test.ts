import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { NextRequest } from "next/server";
import { afterEach, describe, expect, it } from "vitest";
import { loadActorById } from "@/lib/auth/session";
import { createDatabase, getDataVersion } from "@/lib/db/sqlite";
import {
  cachedRead,
  enforceTrafficControl,
  resetTrafficControl,
  runSerializedWrite,
  runWithExportGate,
} from "@/lib/http/traffic-control";
import { recordExpense } from "@/lib/services/cash-reports";
import { getCrmSyncSnapshot, listCustomers, listPurchases, listSales } from "@/lib/services/crm-queries";
import { recordPurchase, recordSale } from "@/lib/services/trading";

describe("Multi-User Concurrency, Traffic Control & Batched Query Optimization", () => {
  const tempDirs: string[] = [];

  afterEach(() => {
    resetTrafficControl();
    for (const dir of tempDirs) {
      fs.rmSync(dir, { recursive: true, force: true });
    }
    tempDirs.length = 0;
  });

  function setupTempDb() {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "milkflow-conc-"));
    tempDirs.push(dir);
    const db = createDatabase(path.join(dir, "test.db"));
    const adminRow = db
      .prepare(
        `SELECT u.id FROM users u JOIN roles r ON r.id = u.role_id WHERE r.code = 'ADMIN' LIMIT 1`
      )
      .get() as { id: string };
    const admin = loadActorById(db, adminRow.id)!;
    return { db, admin };
  }

  it("handles 20 concurrent multi-user writes + reads without SQLITE_BUSY crashes or sequence collisions", async () => {
    const { db, admin } = setupTempDb();
    const products = db
      .prepare(`SELECT id, code FROM products WHERE is_active = 1 ORDER BY code ASC`)
      .all() as Array<{ id: string; code: string }>;
    const supplier = db.prepare(`SELECT id FROM suppliers WHERE is_active = 1 LIMIT 1`).get() as {
      id: string;
    };

    // Seed initial stock via serialized write
    await runSerializedWrite(() =>
      recordPurchase(db, admin, {
        supplierId: supplier.id,
        purchaseDate: "2026-11-30",
        categoryCode: "IN",
        notes: "Opening concurrent seed",
        items: products.slice(0, 4).map((p) => ({
          productId: p.id,
          quantity: "200.000",
          unitCost: "20.00",
        })),
      })
    );

    // Run 20 concurrent writes (purchases, sales, expenses) alongside 15 concurrent sync reads
    const tasks: Array<Promise<unknown>> = [];
    for (let i = 0; i < 10; i++) {
      const prod = products[i % 4];
      tasks.push(
        runSerializedWrite(() =>
          recordSale(db, admin, {
            saleDate: "2026-11-30",
            paymentMode: i % 2 === 0 ? "CASH" : "GPAY",
            notes: `Concurrent user sale #${i + 1}`,
            items: [{ productId: prod.id, quantity: "5.000", unitPrice: "26.00" }],
          })
        )
      );
      tasks.push(
        runSerializedWrite(() =>
          recordExpense(db, admin, {
            expenseDate: "2026-11-30",
            category: "FUEL",
            paymentMode: "CASH",
            amount: "100.00",
            description: `Concurrent route fuel #${i + 1}`,
          })
        )
      );
    }

    for (let r = 0; r < 15; r++) {
      tasks.push(
        cachedRead(db, "concurrent-sync", () =>
          getCrmSyncSnapshot(db, admin, { from: "2026-11-30", to: "2026-11-30", date: "2026-11-30" })
        )
      );
    }

    await Promise.all(tasks);

    const sales = listSales(db, "2026-11-30", "2026-11-30");
    const purchases = listPurchases(db, "2026-11-30", "2026-11-30");
    const customers = listCustomers(db, "2026-11-30", "2026-11-30");
    const snapshot = getCrmSyncSnapshot(db, admin, {
      from: "2026-11-30",
      to: "2026-11-30",
      date: "2026-11-30",
    });

    expect(sales).toHaveLength(10);
    expect(purchases).toHaveLength(1);
    expect(customers.length).toBeGreaterThanOrEqual(2);
    expect(snapshot.tradeSummary.totals.salesQty).toBe("50.000");
    expect(snapshot.tradeSummary.totals.salesAmount).toBe("1300.00");
    expect(snapshot.expenses).toHaveLength(10);
    expect(snapshot.cash.cashExpenses).toBe("1000.00");
    db.close();
  });

  it("coalesces simultaneous identical reads and invalidates cache on mutation", async () => {
    const { db, admin } = setupTempDb();
    let producerRuns = 0;

    const producer = async () => {
      producerRuns += 1;
      await new Promise((r) => setTimeout(r, 15));
      return { ver: getDataVersion(db), ranAt: producerRuns };
    };

    // 10 simultaneous callers should only execute producer ONCE
    const results = await Promise.all(
      Array.from({ length: 10 }, () => cachedRead(db, "coalesce-test", producer))
    );
    expect(producerRuns).toBe(1);
    expect(results.every((r) => r.ranAt === 1)).toBe(true);

    // Cached hit at same dataVersion should NOT rerun producer
    await cachedRead(db, "coalesce-test", producer);
    expect(producerRuns).toBe(1);

    // Perform a mutation -> dataVersion bumps -> cache invalidates automatically
    const prod = db.prepare(`SELECT id FROM products LIMIT 1`).get() as { id: string };
    const sup = db.prepare(`SELECT id FROM suppliers LIMIT 1`).get() as { id: string };
    await runSerializedWrite(() =>
      recordPurchase(db, admin, {
        supplierId: sup.id,
        purchaseDate: "2026-11-30",
        items: [{ productId: prod.id, quantity: "10.000", unitCost: "20.00" }],
      })
    );

    const afterMutation = await cachedRead(db, "coalesce-test", producer);
    expect(producerRuns).toBe(2);
    expect(afterMutation.ranAt).toBe(2);
    db.close();
  });

  it("enforces traffic rate limits and caps concurrent heavy exports cleanly", async () => {
    const req = new NextRequest("http://localhost:3000/api/auth/login", {
      headers: { "x-forwarded-for": "10.0.0.55" },
    });

    // Auth bucket allows 60 req/min per IP and blocks the 61st cleanly
    for (let i = 0; i < 60; i++) {
      enforceTrafficControl(req, "auth");
    }
    expect(() => enforceTrafficControl(req, "auth")).toThrow(/Too many requests/);

    // Heavy export concurrency gate limits active tasks to <= 3 concurrently
    let inFlight = 0;
    let maxObserved = 0;
    await Promise.all(
      Array.from({ length: 8 }, () =>
        runWithExportGate(async () => {
          inFlight += 1;
          maxObserved = Math.max(maxObserved, inFlight);
          await new Promise((r) => setTimeout(r, 15));
          inFlight -= 1;
        })
      )
    );
    expect(maxObserved).toBeLessThanOrEqual(3);
  });
});
