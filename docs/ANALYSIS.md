# MILKFLOW — Analysis & Sheet Mapping

> Generated from `docs/SOFTWARE_WORKINGS.csv` and `.agent/rules/milkflow.md`.  
> Note: `docs/MILKFLOW_SPEC_v2.md` and formula cells (`.xlsx`) were not present; all uncertain business details are modeled as configurable master settings rather than hardcoded assumptions.

---

## 1. CSV-to-Software Mapping (`docs/SOFTWARE_WORKINGS.csv`)

| Sheet Section / Cells | Observed Content | MILKFLOW Module | Primary Tables | Notes / Pending Clarifications |
| :--- | :--- | :--- | :--- | :--- |
| Top-Left Stock Matrix (R1–R10, C1–C6) | Columns `NAME, IN, HOME, LESS , HAND, DATE`; products `CM 500`, `CM 200`, `GOLD 500`, `T.MATE 500`, `T.MATE 1000`, `CURD 500`, `CURD 145`, `BUTTER MILK` | Stock Categories & Inventory Ledger | `products`, `stock_categories`, `inventory_movements` | `IN`, `HOME`, `LESS`, `HAND` seeded as `DEFINITION PENDING` with behavior flags; same unit never counted in two categories. `CURD 145` is distinct from `CURD 140`. |
| Route List (R3–R9, C6) | `VASEEKARAN 1st`, `VASEEKARAN 2nd`, `KARTHI 1st`, `KARTHI 2nd` | Delivery Routes | `delivery_routes` | 4 separate routes (not morning/evening shifts). Seeded as rows, never hardcoded. |
| Navigation / Main Sections (R6–R9, C11–C12) | `1ST PAGE`, `MAIN PAGE`, `PURCHASE`, `SALES`, `DELVERY DETAILS` | Core Operations & Dashboard | `purchases`, `purchase_items`, `sales`, `sale_items`, `daily_deliveries` | Main daily workflow navigation. |
| Product Grid Header (`PARTICULAR`, R12) | `CM 500`, `CM 200`, `GOLD 500`, `T.MATE 500`, `T.MATE 1000`, `CURD 500`, `CURD 140`, `BUTTER MILK` | Product Master | `products` | Combined with `CURD 145` above gives 9 seeded products (`P001`–`P009`). |
| `DAMAGE` (R13) | Header under `MAIN PAGE` | Damages | `damages`, `damage_items`, `inventory_movements` | Approval creates stock-out movement; duplicate entries blocked. |
| `SHOP DETAILS` (R14–R16) | `NAME`, sample `GURU STORE, 20, 10, 5, 10` | Wholesale / Shop Customers & Sales | `customers`, `sales`, `sale_items` | Retail/shop orders per product column. |
| `RETURN` (R18–R22) | `VASEE 1` (`CM 500`, `CM 200`), `VASEE 2`, `KARTHI 1`, `KARTHI 2` | Customer / Route Returns | `returns`, `return_items`, `inventory_movements` | Workflow: `Recorded -> Inspected -> Approved -> stock re-entry` (never auto-restocked). |
| `CUSTOMER DETAILS MONTHLY PAGAGE` (R24–R26) | `NAME, PHONE`, sample `XXXX, XXX, 5, 2` | Customer Subscriptions / Monthly Package | `customers`, `customer_subscriptions`, `subscription_rate_history` | Tracks daily recurring product quantities & effective dates. |
| `CUSTOMER DETILS DAILY BREAKUP` (R28–R30) | `XXX, , 1, 2`, `TOTAL` | Daily Delivery Entry & Monthly Billing | `daily_deliveries`, `daily_delivery_items`, `monthly_invoices` | Actual delivered quantities per date; drives monthly bill = `Daily Qty x Product Rate x Actual Billable Days`. |
| `NOT DELIVERY DETILS` (R31–R32) | `YYY, 2` | Not-Delivered Reconciliation | `daily_delivery_items` (`not_delivered_qty`, `status`) | Never counted as sales; reconciled at day end. |
| `CASH SALES DETAILS` (R34–R43, C1) | `CM 500`, `CM 200`, `GOLD 500`, `T.MATE 1000`, `T.MATE 500`, `CURD 140`, `CURD 500`, `BUTTER MILK`, `TOTAL` | Counter / Cash Sales Breakdown | `sales`, `sale_items` | Product-wise cash sales summary. |
| Cash Reconciliation (R36–R43, C6) | `CASH SALE`, `OPENING COINS`, `GPAY`, `NOT RECEIVED`, `CASH IN HAND`, `SHORT/ EXCESS` | Cash Management & Daily Closing | `cash_closings`, `cash_transactions`, `cash_adjustments`, `expenses` | `OPENING COINS` auto-carries prior day closing. `GPAY` tracked separately, never added to cash in hand. `NOT RECEIVED` tracks credit/uncollected amounts. |

---

## 2. Open Questions & Configurable Defaults

Because no formula `.xlsx` or `MILKFLOW_SPEC_v2.md` is present yet, the following are modeled as **configurable settings** in `app_settings` / master tables and flagged for user confirmation:

1. **`IN`, `HOME`, `LESS`, `HAND` definitions** — Seeded in `stock_categories` with `"DEFINITION PENDING"` and configurable flags (`affects_sellable_stock`, `direction`, `is_billable`).
2. **Product Rates & Pricing** — Needs default unit rates for `P001`–`P009` plus optional customer-specific price overrides (`customer_product_rates`).
3. **GST / HSN / Tax** — Configurable tax profile per product and invoice (`gst_enabled`, `hsn_code`, `gst_rate`).
4. **Partial Delivery & Non-Billable Day Rules** — Configurable billing policy (`bill_actual_delivered_qty` vs `skip_partial`) and approved non-billable day reasons.
5. **Monthly Billing Cycle** — Configurable billing cutoff day, due days, late-fee toggle, and discount support.
6. **Route Staff Cash/GPay Collection & Vehicle Stock** — Configurable per-route handover mode and optional route-level stock allocation.
7. **Opening Balances & Migration** — Initial opening stock, opening coins (`cash_closings`), and customer/supplier opening balances via admin onboarding/import.

---

## 3. Proposed ER Diagram

```mermaid
erDiagram
    roles ||--o{ role_permissions : has
    roles ||--o{ user_profiles : assigned_to
    delivery_routes ||--o{ customers : serves
    delivery_routes ||--o{ daily_deliveries : schedules
    products ||--o{ product_rate_history : tracks
    products ||--o{ customer_subscriptions : subscribed
    customers ||--o{ customer_subscriptions : has
    customers ||--o{ subscription_pauses : pauses
    customers ||--o{ daily_deliveries : receives
    customers ||--o{ monthly_invoices : billed
    purchases ||--o{ purchase_items : contains
    suppliers ||--o{ purchases : supplies
    sales ||--o{ sale_items : contains
    stock_categories ||--o{ inventory_movements : categorizes
    products ||--o{ inventory_movements : moves
    returns ||--o{ return_items : contains
    damages ||--o{ damage_items : contains
    cash_closings ||--o{ cash_adjustments : corrected_by
```

---

## 4. Planned Table List

- **Auth & Audit**: `roles`, `permissions`, `role_permissions`, `user_profiles`, `app_settings`, `document_sequences`, `audit_logs`
- **Masters**: `products` (`P001`–`P009`), `product_rate_history`, `customers`, `customer_product_rates`, `suppliers`, `delivery_routes`, `stock_categories`
- **Purchasing & Sales**: `purchases`, `purchase_items`, `sales`, `sale_items`
- **Inventory**: `inventory_movements`, `inventory_batches` (for weighted-average costing)
- **Delivery & Billing**: `customer_subscriptions`, `subscription_pauses`, `non_billable_days`, `daily_deliveries`, `daily_delivery_items`, `monthly_invoices`, `monthly_invoice_lines`
- **Returns & Damages**: `returns`, `return_items`, `damages`, `damage_items`
- **Cash & Expenses**: `expenses`, `cash_transactions`, `cash_closings`, `cash_adjustments`

---

## 5. Planned 10-Phase Roadmap

1. **Phase 1**: Project setup, authentication, roles/permissions, base schema, RLS, audit logging.
2. **Phase 2**: Product, Customer, Route, and Supplier masters.
3. **Phase 3**: Purchase and Sales (transactional RPCs, financial-year numbering, ledgers).
4. **Phase 4**: Stock Categories (`IN/HOME/LESS/HAND`) and append-only Inventory ledger.
5. **Phase 5**: Delivery Routes (`VASEEKARAN 1/2`, `KARTHI 1/2`) and Daily Delivery (mobile-first entry, not-delivered reconciliation, printable route sheets).
6. **Phase 6**: Monthly Billing (rate/quantity history, pauses, idempotent immutable invoices) + calculation tests.
7. **Phase 7**: Returns (`Recorded -> Inspected -> Approved -> stock re-entry`) and Damages (duplicate prevention + approval stock-out).
8. **Phase 8**: Cash Management (`OPENING COINS` carry-forward, `GPAY` separation, `SHORT/EXCESS`, closing lock & `cash_adjustments` recomputation) and Expenses.
9. **Phase 9**: Reports, Dashboard, and P&L (weighted-average costing, Estimated vs Finalized, PDF & Excel exports).
10. **Phase 10**: End-to-end testing, security/RLS review, backup/recovery docs, and Vercel deployment readiness.

