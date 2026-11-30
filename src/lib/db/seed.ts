import type Database from "better-sqlite3";
import { hashPassword } from "@/lib/auth/password";
import { getIstNowIso } from "@/lib/format/date";

export const ALL_PERMISSIONS: Array<{ key: string; module: string; description: string }> = [
  { key: "dashboard.read", module: "dashboard", description: "View operational dashboard" },
  { key: "users.manage", module: "auth", description: "Manage users, roles, and permissions" },
  { key: "settings.manage", module: "settings", description: "Edit configurable business settings" },
  { key: "audit.read", module: "audit", description: "View append-only audit logs" },
  { key: "masters.read", module: "masters", description: "View routes, products, stock categories, customers, suppliers" },
  { key: "masters.write", module: "masters", description: "Create and edit master records" },
  { key: "purchases.write", module: "purchases", description: "Record purchases" },
  { key: "sales.write", module: "sales", description: "Record cash/GPay/credit sales" },
  { key: "inventory.write", module: "inventory", description: "Post and reverse inventory movements" },
  { key: "inventory.override_negative", module: "inventory", description: "Authorize negative stock movement with audit reason" },
  { key: "deliveries.write", module: "deliveries", description: "Record daily deliveries and day-end reconciliation" },
  { key: "billing.write", module: "billing", description: "Generate draft monthly invoices" },
  { key: "billing.finalize", module: "billing", description: "Finalize and lock monthly invoices" },
  { key: "returns.inspect", module: "returns", description: "Inspect recorded returns" },
  { key: "returns.approve", module: "returns", description: "Approve inspected returns for stock re-entry" },
  { key: "damages.approve", module: "damages", description: "Approve damages and post stock-out" },
  { key: "cash.close", module: "cash", description: "Close daily cash register" },
  { key: "cash.adjust", module: "cash", description: "Post authorized cash adjustments on locked closings" },
  { key: "reports.read", module: "reports", description: "View P&L and financial reports" },
];

const ROLE_PERMISSION_MAP: Record<string, string[]> = {
  ADMIN: ALL_PERMISSIONS.map((p) => p.key),
  MANAGER: [
    "dashboard.read", "audit.read", "masters.read", "masters.write",
    "purchases.write", "sales.write", "inventory.write", "deliveries.write",
    "billing.write", "returns.inspect", "returns.approve", "damages.approve",
    "cash.close", "reports.read",
  ],
  STAFF: ["dashboard.read", "masters.read", "sales.write", "deliveries.write"],
  ACCOUNTANT: [
    "dashboard.read", "audit.read", "masters.read", "billing.write",
    "billing.finalize", "cash.close", "cash.adjust", "reports.read",
  ],
};

export function seedDatabase(db: Database.Database): void {
  const now = getIstNowIso();

  const runSeed = db.transaction(() => {
    // 1. Roles
    const insertRole = db.prepare(`
      INSERT OR IGNORE INTO roles (id, code, name, description, is_system, is_active, created_at, updated_at, created_by)
      VALUES (?, ?, ?, ?, 1, 1, ?, ?, 'system')
    `);
    const roles = [
      { id: "role-admin", code: "ADMIN", name: "Admin", desc: "Full system access including overrides and user management" },
      { id: "role-manager", code: "MANAGER", name: "Manager", desc: "Operations across routes, stock, returns, damages, and reports" },
      { id: "role-staff", code: "STAFF", name: "Staff", desc: "Route delivery entry, sales entry, and return recording" },
      { id: "role-accountant", code: "ACCOUNTANT", name: "Accountant", desc: "Billing, cash closing adjustments, expenses, and P&L" },
    ];
    for (const r of roles) {
      insertRole.run(r.id, r.code, r.name, r.desc, now, now);
    }

    // 2. Permissions & role_permissions
    const insertPerm = db.prepare(`
      INSERT OR IGNORE INTO permissions (id, key, module, description, created_at, updated_at, created_by)
      VALUES (?, ?, ?, ?, ?, ?, 'system')
    `);
    const insertRolePerm = db.prepare(`
      INSERT OR IGNORE INTO role_permissions (id, role_id, permission_id, created_at, updated_at, created_by)
      VALUES (?, ?, ?, ?, ?, 'system')
    `);

    for (const p of ALL_PERMISSIONS) {
      const permId = `perm-${p.key.replace(/\./g, "-")}`;
      insertPerm.run(permId, p.key, p.module, p.description, now, now);
    }

    for (const r of roles) {
      const keys = ROLE_PERMISSION_MAP[r.code] ?? [];
      for (const key of keys) {
        const permId = `perm-${key.replace(/\./g, "-")}`;
        insertRolePerm.run(`rp-${r.code.toLowerCase()}-${key}`, r.id, permId, now, now);
      }
    }

    // 3. Seeded local dev users (password: milkflow123)
    const userExists = db.prepare("SELECT COUNT(*) as cnt FROM users").get() as { cnt: number };
    if (userExists.cnt === 0) {
      const defaultHash = hashPassword("milkflow123");
      const insertUser = db.prepare(`
        INSERT OR IGNORE INTO users (id, email, full_name, phone, password_hash, role_id, is_active, created_at, updated_at, created_by)
        VALUES (?, ?, ?, ?, ?, ?, 1, ?, ?, 'system')
      `);
      insertUser.run("user-admin", "admin@milkflow.local", "MILKFLOW Admin", "9000000001", defaultHash, "role-admin", now, now);
      insertUser.run("user-manager", "manager@milkflow.local", "Operations Manager", "9000000002", defaultHash, "role-manager", now, now);
      insertUser.run("user-staff", "staff@milkflow.local", "Vaseekaran Route Staff", "9000000003", defaultHash, "role-staff", now, now);
      insertUser.run("user-accountant", "accountant@milkflow.local", "MILKFLOW Accountant", "9000000004", defaultHash, "role-accountant", now, now);
    }

    // 4. Configurable App Settings
    const insertSetting = db.prepare(`
      INSERT OR IGNORE INTO app_settings (key, value_json, description, created_at, updated_at, created_by)
      VALUES (?, ?, ?, ?, ?, 'system')
    `);
    insertSetting.run("business.timezone", JSON.stringify("Asia/Kolkata"), "Business ledger timezone", now, now);
    insertSetting.run(
      "billing.partial_delivery_rule",
      JSON.stringify({ mode: "BILL_ACTUAL_DELIVERED_QTY" }),
      "Configurable partial delivery billing policy (BILL_ACTUAL_DELIVERED_QTY | SKIP_PARTIAL | FULL_IF_PARTIAL)",
      now,
      now
    );
    insertSetting.run(
      "tax.gst_config",
      JSON.stringify({ enabled: false, defaultRateBps: 0 }),
      "Configurable GST applicability until confirmed",
      now,
      now
    );

    // 5. Four Delivery Routes (Rule 1: separate routes, stored as rows)
    const insertRoute = db.prepare(`
      INSERT OR IGNORE INTO delivery_routes (id, code, name, driver_name, sort_order, is_active, created_at, updated_at, created_by)
      VALUES (?, ?, ?, ?, ?, 1, ?, ?, 'system')
    `);
    const routes = [
      { id: "route-vasee-1", code: "VASEE_1", name: "VASEEKARAN Route 1", driver: "Vaseekaran", order: 1 },
      { id: "route-vasee-2", code: "VASEE_2", name: "VASEEKARAN Route 2", driver: "Vaseekaran", order: 2 },
      { id: "route-karthi-1", code: "KARTHI_1", name: "KARTHI Route 1", driver: "Karthi", order: 3 },
      { id: "route-karthi-2", code: "KARTHI_2", name: "KARTHI Route 2", driver: "Karthi", order: 4 },
    ];
    for (const rt of routes) {
      insertRoute.run(rt.id, rt.code, rt.name, rt.driver, rt.order, now, now);
    }

    // 6. Products P001-P009 (Rule 2: CURD 140 and CURD 145 are separate products)
    const insertProduct = db.prepare(`
      INSERT OR IGNORE INTO products (id, code, name, unit, current_rate_paise, is_active, created_at, updated_at, created_by)
      VALUES (?, ?, ?, 'PACKET', 0, 1, ?, ?, 'system')
    `);
    const insertRateHist = db.prepare(`
      INSERT OR IGNORE INTO product_rate_history (id, product_id, rate_paise, effective_from, reason, created_at, updated_at, created_by)
      VALUES (?, ?, 0, '2026-01-01', 'Initial seeded rate (configure via Admin/API)', ?, ?, 'system')
    `);
    const products = [
      { id: "prod-p001", code: "P001", name: "CM 500" },
      { id: "prod-p002", code: "P002", name: "CM 200" },
      { id: "prod-p003", code: "P003", name: "GOLD 500" },
      { id: "prod-p004", code: "P004", name: "T.MATE 500" },
      { id: "prod-p005", code: "P005", name: "T.MATE 1000" },
      { id: "prod-p006", code: "P006", name: "CURD 500" },
      { id: "prod-p007", code: "P007", name: "CURD 145" },
      { id: "prod-p008", code: "P008", name: "CURD 140" },
      { id: "prod-p009", code: "P009", name: "BUTTER MILK" },
    ];
    for (const prod of products) {
      insertProduct.run(prod.id, prod.code, prod.name, now, now);
      insertRateHist.run(`rh-init-${prod.code.toLowerCase()}`, prod.id, now, now);
    }

    // 7. Stock Categories (Rule 3: IN, HOME, LESS, HAND seeded with DEFINITION PENDING)
    const insertCat = db.prepare(`
      INSERT OR IGNORE INTO stock_categories (
        code, name, description, direction, affects_sellable_stock, counts_as_sale, is_definition_pending, is_active, created_at, updated_at, created_by
      ) VALUES (?, ?, 'DEFINITION PENDING', 'NEUTRAL', 0, 0, 1, 1, ?, ?, 'system')
    `);
    for (const code of ["IN", "HOME", "LESS", "HAND"]) {
      insertCat.run(code, code, now, now);
    }

    // 8. Sample Supplier & Customers from SOFTWARE_WORKINGS.csv
    db.prepare(`
      INSERT OR IGNORE INTO suppliers (id, code, name, phone, address, opening_balance_paise, is_active, created_at, updated_at, created_by)
      VALUES ('sup-001', 'SUP001', 'MAIN DAIRY PLANT', '9000000100', 'Tamil Nadu', 0, 1, ?, ?, 'system')
    `).run(now, now);

    db.prepare(`
      INSERT OR IGNORE INTO customers (id, code, name, phone, customer_type, route_id, address, opening_balance_paise, is_active, created_at, updated_at, created_by)
      VALUES
        ('cust-001', 'CUS001', 'GURU STORE', '9000000201', 'SHOP', 'route-vasee-1', 'Main Bazaar', 0, 1, ?, ?, 'system'),
        ('cust-002', 'CUS002', 'KUMAR HOUSEHOLD', '9000000202', 'MONTHLY_SUBSCRIBER', 'route-vasee-1', '12 Gandhi Street', 0, 1, ?, ?, 'system')
    `).run(now, now, now, now);

    db.prepare(`
      INSERT OR IGNORE INTO customer_subscriptions (id, customer_id, product_id, daily_qty_milli, effective_from, is_active, created_at, updated_at, created_by)
      VALUES ('sub-001', 'cust-002', 'prod-p001', 2000, '2026-01-01', 1, ?, ?, 'system')
    `).run(now, now);
  });

  runSeed();
}

