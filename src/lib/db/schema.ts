export const SQLITE_SCHEMA_SQL = `
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS roles (
  id TEXT PRIMARY KEY,
  code TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL UNIQUE,
  description TEXT NOT NULL DEFAULT '',
  is_system INTEGER NOT NULL DEFAULT 1,
  is_active INTEGER NOT NULL DEFAULT 1,
  deleted_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  created_by TEXT
);

CREATE TABLE IF NOT EXISTS permissions (
  id TEXT PRIMARY KEY,
  key TEXT NOT NULL UNIQUE,
  module TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  created_by TEXT
);

CREATE TABLE IF NOT EXISTS role_permissions (
  id TEXT PRIMARY KEY,
  role_id TEXT NOT NULL REFERENCES roles(id) ON DELETE CASCADE,
  permission_id TEXT NOT NULL REFERENCES permissions(id) ON DELETE CASCADE,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  created_by TEXT,
  UNIQUE(role_id, permission_id)
);

CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL UNIQUE,
  full_name TEXT NOT NULL,
  phone TEXT,
  password_hash TEXT NOT NULL,
  role_id TEXT NOT NULL REFERENCES roles(id),
  is_active INTEGER NOT NULL DEFAULT 1,
  deleted_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  created_by TEXT
);

CREATE TABLE IF NOT EXISTS app_settings (
  key TEXT PRIMARY KEY,
  value_json TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  created_by TEXT
);

CREATE TABLE IF NOT EXISTS document_sequences (
  id TEXT PRIMARY KEY,
  doc_type TEXT NOT NULL,
  financial_year TEXT NOT NULL,
  prefix TEXT NOT NULL,
  last_number INTEGER NOT NULL DEFAULT 0 CHECK (last_number >= 0),
  padding INTEGER NOT NULL DEFAULT 5 CHECK (padding BETWEEN 3 AND 10),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  created_by TEXT,
  UNIQUE(doc_type, financial_year)
);

CREATE TABLE IF NOT EXISTS audit_logs (
  id TEXT PRIMARY KEY,
  table_name TEXT NOT NULL,
  record_id TEXT,
  action TEXT NOT NULL CHECK (action IN ('INSERT', 'UPDATE', 'DELETE', 'RPC')),
  actor_id TEXT,
  actor_role TEXT,
  old_data TEXT,
  new_data TEXT,
  reason TEXT,
  occurred_at TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  created_by TEXT
);

CREATE TRIGGER IF NOT EXISTS trg_audit_logs_no_update
BEFORE UPDATE ON audit_logs
BEGIN
  SELECT RAISE(ABORT, 'audit_logs is append-only and cannot be updated');
END;

CREATE TRIGGER IF NOT EXISTS trg_audit_logs_no_delete
BEFORE DELETE ON audit_logs
BEGIN
  SELECT RAISE(ABORT, 'audit_logs is append-only and cannot be deleted');
END;

-- Masters
CREATE TABLE IF NOT EXISTS delivery_routes (
  id TEXT PRIMARY KEY,
  code TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL UNIQUE,
  driver_name TEXT NOT NULL DEFAULT '',
  sort_order INTEGER NOT NULL DEFAULT 0,
  is_active INTEGER NOT NULL DEFAULT 1,
  deleted_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  created_by TEXT
);

CREATE TABLE IF NOT EXISTS products (
  id TEXT PRIMARY KEY,
  code TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL UNIQUE,
  unit TEXT NOT NULL DEFAULT 'PACKET',
  current_rate_paise INTEGER NOT NULL DEFAULT 0 CHECK (current_rate_paise >= 0),
  hsn_code TEXT DEFAULT '',
  gst_rate_bps INTEGER NOT NULL DEFAULT 0 CHECK (gst_rate_bps >= 0),
  is_active INTEGER NOT NULL DEFAULT 1,
  deleted_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  created_by TEXT
);

CREATE TABLE IF NOT EXISTS product_rate_history (
  id TEXT PRIMARY KEY,
  product_id TEXT NOT NULL REFERENCES products(id),
  rate_paise INTEGER NOT NULL CHECK (rate_paise >= 0),
  effective_from TEXT NOT NULL,
  reason TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  created_by TEXT
);

CREATE INDEX IF NOT EXISTS idx_product_rate_history_lookup
  ON product_rate_history(product_id, effective_from DESC);

CREATE TABLE IF NOT EXISTS stock_categories (
  code TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT 'DEFINITION PENDING',
  direction TEXT NOT NULL DEFAULT 'NEUTRAL' CHECK (direction IN ('IN', 'OUT', 'NEUTRAL')),
  affects_sellable_stock INTEGER NOT NULL DEFAULT 0,
  counts_as_sale INTEGER NOT NULL DEFAULT 0,
  is_definition_pending INTEGER NOT NULL DEFAULT 1,
  is_active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  created_by TEXT
);

CREATE TABLE IF NOT EXISTS suppliers (
  id TEXT PRIMARY KEY,
  code TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  phone TEXT DEFAULT '',
  address TEXT DEFAULT '',
  opening_balance_paise INTEGER NOT NULL DEFAULT 0,
  is_active INTEGER NOT NULL DEFAULT 1,
  deleted_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  created_by TEXT
);

CREATE TABLE IF NOT EXISTS customers (
  id TEXT PRIMARY KEY,
  code TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  phone TEXT DEFAULT '',
  customer_type TEXT NOT NULL CHECK (customer_type IN ('MONTHLY_SUBSCRIBER', 'SHOP', 'WALK_IN')),
  route_id TEXT REFERENCES delivery_routes(id),
  address TEXT DEFAULT '',
  opening_balance_paise INTEGER NOT NULL DEFAULT 0,
  is_active INTEGER NOT NULL DEFAULT 1,
  deleted_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  created_by TEXT
);

CREATE TABLE IF NOT EXISTS customer_product_rates (
  id TEXT PRIMARY KEY,
  customer_id TEXT NOT NULL REFERENCES customers(id),
  product_id TEXT NOT NULL REFERENCES products(id),
  rate_paise INTEGER NOT NULL CHECK (rate_paise >= 0),
  effective_from TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  created_by TEXT
);

CREATE TABLE IF NOT EXISTS customer_subscriptions (
  id TEXT PRIMARY KEY,
  customer_id TEXT NOT NULL REFERENCES customers(id),
  product_id TEXT NOT NULL REFERENCES products(id),
  daily_qty_milli INTEGER NOT NULL CHECK (daily_qty_milli > 0),
  effective_from TEXT NOT NULL,
  effective_to TEXT,
  is_active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  created_by TEXT
);

CREATE TABLE IF NOT EXISTS subscription_pauses (
  id TEXT PRIMARY KEY,
  customer_id TEXT NOT NULL REFERENCES customers(id),
  pause_start TEXT NOT NULL,
  pause_end TEXT NOT NULL,
  reason TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  created_by TEXT,
  CHECK (pause_end >= pause_start)
);

CREATE TABLE IF NOT EXISTS non_billable_days (
  id TEXT PRIMARY KEY,
  non_billable_date TEXT NOT NULL UNIQUE,
  reason TEXT NOT NULL,
  approved_by TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  created_by TEXT
);

-- Purchases & Sales
CREATE TABLE IF NOT EXISTS purchases (
  id TEXT PRIMARY KEY,
  doc_number TEXT NOT NULL UNIQUE,
  supplier_id TEXT NOT NULL REFERENCES suppliers(id),
  purchase_date TEXT NOT NULL,
  category_code TEXT NOT NULL REFERENCES stock_categories(code),
  total_amount_paise INTEGER NOT NULL CHECK (total_amount_paise >= 0),
  status TEXT NOT NULL DEFAULT 'CONFIRMED' CHECK (status IN ('CONFIRMED', 'REVERSED')),
  notes TEXT DEFAULT '',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  created_by TEXT
);

CREATE TABLE IF NOT EXISTS purchase_items (
  id TEXT PRIMARY KEY,
  purchase_id TEXT NOT NULL REFERENCES purchases(id),
  product_id TEXT NOT NULL REFERENCES products(id),
  qty_milli INTEGER NOT NULL CHECK (qty_milli > 0),
  unit_cost_paise INTEGER NOT NULL CHECK (unit_cost_paise >= 0),
  line_total_paise INTEGER NOT NULL CHECK (line_total_paise >= 0),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  created_by TEXT
);

CREATE TABLE IF NOT EXISTS sales (
  id TEXT PRIMARY KEY,
  doc_number TEXT NOT NULL UNIQUE,
  sale_date TEXT NOT NULL,
  customer_id TEXT REFERENCES customers(id),
  route_id TEXT REFERENCES delivery_routes(id),
  payment_mode TEXT NOT NULL CHECK (payment_mode IN ('CASH', 'GPAY', 'CREDIT')),
  total_amount_paise INTEGER NOT NULL CHECK (total_amount_paise >= 0),
  total_cogs_paise INTEGER NOT NULL DEFAULT 0 CHECK (total_cogs_paise >= 0),
  status TEXT NOT NULL DEFAULT 'CONFIRMED' CHECK (status IN ('CONFIRMED', 'REVERSED')),
  notes TEXT DEFAULT '',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  created_by TEXT
);

CREATE TABLE IF NOT EXISTS sale_items (
  id TEXT PRIMARY KEY,
  sale_id TEXT NOT NULL REFERENCES sales(id),
  product_id TEXT NOT NULL REFERENCES products(id),
  qty_milli INTEGER NOT NULL CHECK (qty_milli > 0),
  unit_price_paise INTEGER NOT NULL CHECK (unit_price_paise >= 0),
  line_total_paise INTEGER NOT NULL CHECK (line_total_paise >= 0),
  unit_cogs_paise INTEGER NOT NULL DEFAULT 0 CHECK (unit_cogs_paise >= 0),
  line_cogs_paise INTEGER NOT NULL DEFAULT 0 CHECK (line_cogs_paise >= 0),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  created_by TEXT
);

-- Append-Only Inventory Ledger
CREATE TABLE IF NOT EXISTS inventory_movements (
  id TEXT PRIMARY KEY,
  product_id TEXT NOT NULL REFERENCES products(id),
  category_code TEXT NOT NULL REFERENCES stock_categories(code),
  movement_type TEXT NOT NULL CHECK (movement_type IN (
    'PURCHASE_IN', 'SALE_OUT', 'DELIVERY_OUT', 'RETURN_RESTOCK_IN',
    'DAMAGE_OUT', 'MANUAL_ADJUSTMENT', 'REVERSAL'
  )),
  qty_delta_milli INTEGER NOT NULL CHECK (qty_delta_milli <> 0),
  unit_cost_paise INTEGER NOT NULL DEFAULT 0 CHECK (unit_cost_paise >= 0),
  value_delta_paise INTEGER NOT NULL DEFAULT 0,
  reference_type TEXT NOT NULL,
  reference_id TEXT NOT NULL,
  movement_date TEXT NOT NULL,
  is_reversal INTEGER NOT NULL DEFAULT 0,
  reversed_movement_id TEXT REFERENCES inventory_movements(id),
  negative_override_reason TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  created_by TEXT
);

CREATE INDEX IF NOT EXISTS idx_inv_movements_product_date
  ON inventory_movements(product_id, movement_date, created_at);

CREATE TRIGGER IF NOT EXISTS trg_inventory_movements_no_update
BEFORE UPDATE ON inventory_movements
BEGIN
  SELECT RAISE(ABORT, 'inventory_movements is append-only; post a reversal instead');
END;

CREATE TRIGGER IF NOT EXISTS trg_inventory_movements_no_delete
BEFORE DELETE ON inventory_movements
BEGIN
  SELECT RAISE(ABORT, 'inventory_movements is append-only; cannot be deleted');
END;

-- Daily Delivery & Not-Delivered Reconciliation
CREATE TABLE IF NOT EXISTS daily_deliveries (
  id TEXT PRIMARY KEY,
  doc_number TEXT NOT NULL UNIQUE,
  delivery_date TEXT NOT NULL,
  route_id TEXT NOT NULL REFERENCES delivery_routes(id),
  customer_id TEXT NOT NULL REFERENCES customers(id),
  status TEXT NOT NULL DEFAULT 'RECORDED' CHECK (status IN ('RECORDED', 'RECONCILED')),
  reconciled_at TEXT,
  reconciled_by TEXT,
  reconciliation_note TEXT DEFAULT '',
  deleted_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  created_by TEXT,
  UNIQUE(delivery_date, route_id, customer_id)
);

CREATE TABLE IF NOT EXISTS daily_delivery_items (
  id TEXT PRIMARY KEY,
  delivery_id TEXT NOT NULL REFERENCES daily_deliveries(id),
  product_id TEXT NOT NULL REFERENCES products(id),
  planned_qty_milli INTEGER NOT NULL CHECK (planned_qty_milli >= 0),
  delivered_qty_milli INTEGER NOT NULL CHECK (delivered_qty_milli >= 0),
  not_delivered_qty_milli INTEGER NOT NULL CHECK (not_delivered_qty_milli >= 0),
  unit_rate_paise INTEGER NOT NULL CHECK (unit_rate_paise >= 0),
  billable_amount_paise INTEGER NOT NULL CHECK (billable_amount_paise >= 0),
  cogs_paise INTEGER NOT NULL DEFAULT 0 CHECK (cogs_paise >= 0),
  not_delivered_reason TEXT DEFAULT '',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  created_by TEXT,
  CHECK (delivered_qty_milli + not_delivered_qty_milli = planned_qty_milli)
);

-- Monthly Billing (Idempotent & Immutable once Finalized)
CREATE TABLE IF NOT EXISTS monthly_invoices (
  id TEXT PRIMARY KEY,
  invoice_number TEXT NOT NULL UNIQUE,
  customer_id TEXT NOT NULL REFERENCES customers(id),
  billing_month TEXT NOT NULL,
  billable_days INTEGER NOT NULL DEFAULT 0,
  total_qty_milli INTEGER NOT NULL DEFAULT 0,
  subtotal_paise INTEGER NOT NULL DEFAULT 0,
  discount_paise INTEGER NOT NULL DEFAULT 0,
  gst_paise INTEGER NOT NULL DEFAULT 0,
  total_amount_paise INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'DRAFT' CHECK (status IN ('DRAFT', 'FINALIZED')),
  finalized_at TEXT,
  finalized_by TEXT,
  deleted_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  created_by TEXT,
  UNIQUE(customer_id, billing_month)
);

CREATE TRIGGER IF NOT EXISTS trg_monthly_invoices_immutable_finalized
BEFORE UPDATE ON monthly_invoices
WHEN OLD.status = 'FINALIZED'
BEGIN
  SELECT RAISE(ABORT, 'Finalized monthly invoice is immutable');
END;

CREATE TABLE IF NOT EXISTS monthly_invoice_lines (
  id TEXT PRIMARY KEY,
  invoice_id TEXT NOT NULL REFERENCES monthly_invoices(id),
  delivery_date TEXT NOT NULL,
  product_id TEXT NOT NULL REFERENCES products(id),
  qty_milli INTEGER NOT NULL CHECK (qty_milli >= 0),
  rate_paise INTEGER NOT NULL CHECK (rate_paise >= 0),
  line_amount_paise INTEGER NOT NULL CHECK (line_amount_paise >= 0),
  source_type TEXT NOT NULL CHECK (source_type IN ('DELIVERY', 'SUBSCRIPTION')),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  created_by TEXT
);

-- Returns Workflow: RECORDED -> INSPECTED -> APPROVED -> stock re-entry
CREATE TABLE IF NOT EXISTS returns (
  id TEXT PRIMARY KEY,
  doc_number TEXT NOT NULL UNIQUE,
  return_date TEXT NOT NULL,
  route_id TEXT REFERENCES delivery_routes(id),
  customer_id TEXT REFERENCES customers(id),
  reason TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'RECORDED' CHECK (status IN ('RECORDED', 'INSPECTED', 'APPROVED', 'REJECTED')),
  inspection_notes TEXT DEFAULT '',
  approved_for_restock INTEGER NOT NULL DEFAULT 0,
  inspected_at TEXT,
  inspected_by TEXT,
  approved_at TEXT,
  approved_by TEXT,
  total_value_paise INTEGER NOT NULL DEFAULT 0,
  deleted_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  created_by TEXT
);

CREATE TABLE IF NOT EXISTS return_items (
  id TEXT PRIMARY KEY,
  return_id TEXT NOT NULL REFERENCES returns(id),
  product_id TEXT NOT NULL REFERENCES products(id),
  qty_milli INTEGER NOT NULL CHECK (qty_milli > 0),
  unit_rate_paise INTEGER NOT NULL DEFAULT 0,
  line_value_paise INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  created_by TEXT
);

-- Damages Workflow (Duplicate Guard + Approval creates Stock-Out)
CREATE TABLE IF NOT EXISTS damages (
  id TEXT PRIMARY KEY,
  doc_number TEXT NOT NULL UNIQUE,
  damage_date TEXT NOT NULL,
  route_id TEXT REFERENCES delivery_routes(id),
  product_id TEXT NOT NULL REFERENCES products(id),
  batch_ref TEXT NOT NULL DEFAULT 'DEFAULT',
  qty_milli INTEGER NOT NULL CHECK (qty_milli > 0),
  loss_amount_paise INTEGER NOT NULL DEFAULT 0,
  reason TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING', 'APPROVED', 'REJECTED')),
  approved_at TEXT,
  approved_by TEXT,
  deleted_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  created_by TEXT,
  UNIQUE(damage_date, route_id, product_id, batch_ref)
);

-- Expenses & Cash Management
CREATE TABLE IF NOT EXISTS expenses (
  id TEXT PRIMARY KEY,
  doc_number TEXT NOT NULL UNIQUE,
  expense_date TEXT NOT NULL,
  category TEXT NOT NULL,
  payment_mode TEXT NOT NULL CHECK (payment_mode IN ('CASH', 'GPAY', 'BANK')),
  amount_paise INTEGER NOT NULL CHECK (amount_paise > 0),
  description TEXT NOT NULL,
  deleted_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  created_by TEXT
);

CREATE TABLE IF NOT EXISTS cash_closings (
  id TEXT PRIMARY KEY,
  closing_date TEXT NOT NULL UNIQUE,
  opening_coins_paise INTEGER NOT NULL DEFAULT 0,
  cash_receipts_paise INTEGER NOT NULL DEFAULT 0,
  cash_expenses_paise INTEGER NOT NULL DEFAULT 0,
  expected_closing_paise INTEGER NOT NULL DEFAULT 0,
  actual_cash_in_hand_paise INTEGER NOT NULL DEFAULT 0,
  difference_paise INTEGER NOT NULL DEFAULT 0,
  variance_status TEXT NOT NULL CHECK (variance_status IN ('BALANCED', 'SHORTAGE', 'EXCESS')),
  gpay_total_paise INTEGER NOT NULL DEFAULT 0,
  not_received_paise INTEGER NOT NULL DEFAULT 0,
  adjustment_total_paise INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'LOCKED' CHECK (status IN ('LOCKED')),
  notes TEXT DEFAULT '',
  closed_at TEXT NOT NULL,
  closed_by TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  created_by TEXT
);

CREATE TABLE IF NOT EXISTS cash_adjustments (
  id TEXT PRIMARY KEY,
  doc_number TEXT NOT NULL UNIQUE,
  closing_id TEXT NOT NULL REFERENCES cash_closings(id),
  closing_date TEXT NOT NULL,
  adjustment_delta_paise INTEGER NOT NULL CHECK (adjustment_delta_paise <> 0),
  reason TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  created_by TEXT
);

-- Query performance indexes for date-range ledgers, reports, and Excel backup exports
CREATE INDEX IF NOT EXISTS idx_purchases_date_status ON purchases(purchase_date, status);
CREATE INDEX IF NOT EXISTS idx_purchase_items_purchase ON purchase_items(purchase_id);
CREATE INDEX IF NOT EXISTS idx_purchase_items_product ON purchase_items(product_id);
CREATE INDEX IF NOT EXISTS idx_sales_date_status_mode ON sales(sale_date, status, payment_mode);
CREATE INDEX IF NOT EXISTS idx_sales_customer_date ON sales(customer_id, sale_date, status);
CREATE INDEX IF NOT EXISTS idx_sale_items_sale ON sale_items(sale_id);
CREATE INDEX IF NOT EXISTS idx_sale_items_product ON sale_items(product_id);
CREATE INDEX IF NOT EXISTS idx_inv_movements_category_date ON inventory_movements(category_code, movement_date);
CREATE INDEX IF NOT EXISTS idx_inv_movements_ref ON inventory_movements(reference_type, reference_id);
CREATE INDEX IF NOT EXISTS idx_deliveries_date_deleted ON daily_deliveries(delivery_date, deleted_at);
CREATE INDEX IF NOT EXISTS idx_deliveries_customer_date ON daily_deliveries(customer_id, delivery_date, deleted_at);
CREATE INDEX IF NOT EXISTS idx_delivery_items_delivery ON daily_delivery_items(delivery_id);
CREATE INDEX IF NOT EXISTS idx_delivery_items_product ON daily_delivery_items(product_id);
CREATE INDEX IF NOT EXISTS idx_customer_subs_customer ON customer_subscriptions(customer_id, is_active);
CREATE INDEX IF NOT EXISTS idx_sub_pauses_customer ON subscription_pauses(customer_id, pause_start);
CREATE INDEX IF NOT EXISTS idx_expenses_date_deleted ON expenses(expense_date, deleted_at);
CREATE INDEX IF NOT EXISTS idx_damages_date_status ON damages(damage_date, deleted_at, status);
CREATE INDEX IF NOT EXISTS idx_damages_product_date ON damages(product_id, damage_date, deleted_at);
CREATE INDEX IF NOT EXISTS idx_returns_date_status ON returns(return_date, deleted_at, status);
CREATE INDEX IF NOT EXISTS idx_return_items_return ON return_items(return_id);
CREATE INDEX IF NOT EXISTS idx_audit_logs_occurred_at ON audit_logs(occurred_at DESC);
`;

