export interface UserInfo {
  id: string;
  email: string;
  fullName: string;
  roleCode: string;
  roleName: string;
  permissions: string[];
}

export interface RouteRow {
  id: string;
  code: string;
  name: string;
  driver_name: string;
}

export interface ProductRow {
  id: string;
  code: string;
  name: string;
  unit: string;
  currentRate: string;
  isActive: boolean;
}

export interface CategoryRow {
  code: string;
  name: string;
  description: string;
  direction: string;
  affects_sellable_stock: number;
  counts_as_sale: number;
  is_definition_pending: number;
  inQty?: string;
  outQty?: string;
  netQty?: string;
  movementCount?: number;
  currentInHandQty?: string;
}

export interface CustomerSubscriptionRow {
  id: string;
  productId: string;
  productCode: string;
  productName: string;
  dailyQty: string;
  effectiveFrom: string;
  effectiveTo: string | null;
}

export interface CustomerPauseRow {
  id: string;
  pause_start: string;
  pause_end: string;
  reason: string;
}

export interface CustomerRow {
  id: string;
  code: string;
  name: string;
  phone: string;
  customer_type: string;
  route_id: string | null;
  route_name: string | null;
  address: string;
  openingBalance?: string;
  is_active?: number;
  subscriptions?: CustomerSubscriptionRow[];
  pauses?: CustomerPauseRow[];
  periodSummary?: {
    fromDate: string;
    toDate: string;
    salesAmount: string;
    cashAmount: string;
    gpayAmount: string;
    creditAmount: string;
    deliveredQty: string;
    deliveryAmount: string;
  };
}

export interface SupplierRow {
  id: string;
  code: string;
  name: string;
  phone: string;
  address: string;
}

export interface StockRow {
  productId: string;
  productCode: string;
  productName: string;
  opening?: string;
  onHand: string;
  totalIn: string;
  totalOut: string;
  weightedAvgCost: string;
  inventoryValue: string;
}

export interface MovementRow {
  id: string;
  product_id: string;
  product_code: string;
  product_name: string;
  category_code: string;
  movement_type: string;
  qty_delta: string;
  unit_cost: string;
  value_delta: string;
  movement_date: string;
  is_reversal: number;
  reversed_movement_id?: string | null;
  negative_override_reason: string | null;
}

export interface PurchaseLineItem {
  id: string;
  productId: string;
  productCode: string;
  productName: string;
  quantity: string;
  unitCost: string;
  lineTotal: string;
}

export interface PurchaseRow {
  id: string;
  doc_number: string;
  purchase_date: string;
  supplier_id?: string;
  supplier_name: string;
  category_code: string;
  total_amount: string;
  status: string;
  notes: string;
  items?: PurchaseLineItem[];
}

export interface SaleLineItem {
  id: string;
  productId: string;
  productCode: string;
  productName: string;
  quantity: string;
  unitPrice: string;
  lineTotal: string;
}

export interface SaleRow {
  id: string;
  doc_number: string;
  sale_date: string;
  customer_id?: string | null;
  customer_name: string | null;
  route_id?: string | null;
  payment_mode: string;
  total_amount: string;
  total_cogs: string;
  status: string;
  items?: SaleLineItem[];
}

export interface TradeSummaryTotals {
  purchaseQty: string;
  purchaseAmount: string;
  damageQty: string;
  damageLoss: string;
  salesQty: string;
  salesAmount: string;
  cashQty: string;
  cashAmount: string;
  gpayQty: string;
  gpayAmount: string;
  notReceivedQty: string;
  notReceivedAmount: string;
  inHandQty: string;
  deliveryQty: string;
  returnRestockQty: string;
}

export interface TradeSummaryProductRow extends TradeSummaryTotals {
  productId: string;
  productCode: string;
  productName: string;
}

export interface TradeSummary {
  period: { fromDate: string; toDate: string };
  productId: string | null;
  totals: TradeSummaryTotals;
  byProduct: TradeSummaryProductRow[];
}

export interface TimelineDayRow {
  date: string;
  hasActivity: boolean;
  openingInHandQty: string;
  purchaseQty: string;
  purchaseAmount: string;
  salesQty: string;
  salesAmount: string;
  cashAmount: string;
  gpayAmount: string;
  notReceivedAmount: string;
  deliveredQty: string;
  notDeliveredQty: string;
  deliveryAmount: string;
  damageQty: string;
  damageLoss: string;
  returnQty: string;
  returnRestockQty: string;
  manualAdjustmentQty: string;
  closingInHandQty: string;
  cashExpense: string;
  otherExpense: string;
  cashClosingStatus: string;
  actualCashInHand: string | null;
  cashVarianceStatus: string | null;
}

export interface TimelineReport {
  period: { fromDate: string; toDate: string; productId: string | null };
  openingInHandQty: string;
  closingInHandQty: string;
  totals: {
    purchaseQty: string;
    purchaseAmount: string;
    salesQty: string;
    salesAmount: string;
    cashAmount: string;
    gpayAmount: string;
    notReceivedAmount: string;
    deliveredQty: string;
    notDeliveredQty: string;
    deliveryAmount: string;
    damageQty: string;
    damageLoss: string;
    returnQty: string;
    returnRestockQty: string;
    manualAdjustmentQty: string;
    cashExpense: string;
    otherExpense: string;
  };
  days: TimelineDayRow[];
}

export interface DeliveryRow {
  id: string;
  doc_number: string;
  delivery_date: string;
  route_name: string;
  customer_name: string;
  status: string;
  reconciliation_note: string;
}

export interface InvoiceRow {
  id: string;
  invoice_number: string;
  customer_name: string;
  billing_month: string;
  billable_days: number;
  total_qty: string;
  subtotal: string;
  discount: string;
  total_amount: string;
  status: string;
}

export interface ReturnRow {
  id: string;
  doc_number: string;
  return_date: string;
  route_name: string | null;
  customer_name: string | null;
  reason: string;
  status: string;
  inspection_notes: string;
  approved_for_restock: number;
  total_value: string;
}

export interface DamageRow {
  id: string;
  doc_number: string;
  damage_date: string;
  route_name: string | null;
  product_code: string;
  product_name: string;
  batch_ref: string;
  quantity: string;
  loss_amount: string;
  reason: string;
  status: string;
}

export interface ExpenseRow {
  id: string;
  doc_number: string;
  expense_date: string;
  category: string;
  payment_mode: string;
  amount: string;
  description: string;
}

export interface CashSummary {
  date: string;
  isLocked: boolean;
  carriedForwardFromDate: string | null;
  openingCoins: string;
  cashReceipts: string;
  cashExpenses: string;
  expectedClosing: string;
  actualCashInHand: string | null;
  difference: string | null;
  varianceStatus: string | null;
  gpayTotal: string;
  notReceived: string;
  adjustmentTotal: string;
  status: string;
}

export interface PnlReport {
  period: { fromDate: string; toDate: string };
  costingMethod: string;
  finalized: {
    grossSales: string;
    returns: string;
    cogs: string;
    damageLoss: string;
    operatingExpenses: string;
    netProfit: string;
  };
  estimated: {
    pendingSales: string;
    pendingReturns: string;
    estimatedCogs: string;
    estimatedContribution: string;
  };
  combinedProjectedNetProfit: string;
}

export interface AuditRow {
  id: string;
  table_name: string;
  action: string;
  actor_role: string | null;
  reason: string | null;
  occurred_at: string;
}

export interface SharedTabProps {
  today: string;
  user: UserInfo;
  routes: RouteRow[];
  products: ProductRow[];
  categories: CategoryRow[];
  customers: CustomerRow[];
  suppliers: SupplierRow[];
  onNotify: (kind: "success" | "error", msg: string) => void;
  onRefresh: () => Promise<void>;
}

export function fmtQty(val: string | number | null | undefined): string {
  if (val === null || val === undefined || val === "") return "0";
  const str = String(val).trim();
  const num = Number(str);
  if (!Number.isFinite(num)) return str;
  if (Number.isInteger(num)) return String(num);
  return str.replace(/(\.\d*?[1-9])0+$/, "$1").replace(/\.0+$/, "");
}

export function fmtMoney(val: string | number | null | undefined): string {
  if (val === null || val === undefined || val === "") return "₹0";
  const str = String(val).trim();
  const num = Number(str);
  if (!Number.isFinite(num)) return `₹${str}`;
  const neg = num < 0;
  const abs = Math.abs(num);
  const isWhole = Math.abs(abs - Math.round(abs)) < 1e-9;
  const formatted = new Intl.NumberFormat("en-IN", {
    minimumFractionDigits: isWhole ? 0 : 2,
    maximumFractionDigits: isWhole ? 0 : 2,
  }).format(isWhole ? Math.round(abs) : abs);
  return `${neg ? "-" : ""}₹${formatted}`;
}

export async function apiRequest<T>(url: string, init?: RequestInit): Promise<T> {
  const maxAttempts = 2;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    const res = await fetch(url, {
      ...init,
      headers: {
        "Content-Type": "application/json",
        ...(init?.headers ?? {}),
      },
    });

    if (res.status === 503 && attempt < maxAttempts) {
      await new Promise((r) => setTimeout(r, 350));
      continue;
    }

    const data = await res.json();
    if (!res.ok) {
      throw new Error(data?.error?.message ?? `Request failed (${res.status})`);
    }
    return data as T;
  }
  throw new Error("Request failed");
}
