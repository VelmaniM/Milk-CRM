# MILKFLOW project rules (always apply)

Project: MILKFLOW, a custom dairy distribution ERP + CRM for a milk business in Tamil Nadu, India.
Sources of truth: docs/SOFTWARE_WORKINGS.csv (and docs/MILKFLOW_SPEC_v2.md if added later). If anything conflicts, stop and ask the user.

## Stack (fixed)
Next.js App Router, TypeScript strict, Tailwind, shadcn/ui, Supabase (Postgres, Auth, Storage, RLS), Zod, React Hook Form, Recharts, Lucide, Vitest, Playwright. Deploy on Vercel. Exports: PDF and Excel (exceljs).

## Business rules (never change, never simplify)
1. Routes: VASEEKARAN Route 1, VASEEKARAN Route 2, KARTHI Route 1, KARTHI Route 2 are FOUR separate delivery routes, not morning/evening shifts. Stored as rows in delivery_routes, never hardcoded in code.
2. Products P001–P009 seeded as in the spec/sheet. CURD 140 and CURD 145 are separate products (separate rate, stock, sales, reports). Admin can add products from the UI.
3. IN, HOME, LESS, HAND: do NOT invent their meaning. Build a configurable stock_categories master with behavior flags. Seed the four codes with description "DEFINITION PENDING". The same milk unit may never be counted in two categories.
4. Monthly bill = Daily Quantity x Product Rate x Actual Billable Delivery Days. Calculate per delivery date using the rate and quantity effective that day. Never multiply by calendar days. Exclude paused and approved non-billable days. Partial deliveries follow a configurable rule. Invoices are idempotent per customer+month and immutable once finalized.
5. Cash: Excel "OPENING COINS" = previous day's closing balance, auto carried forward. Expected Closing = Opening + Cash Receipts - Cash Expenses. Difference = Actual - Expected (Shortage/Excess/Balanced). GPay/digital is tracked separately and never added to cash in hand. Finalized closings are locked; corrections need an authorized cash_adjustments entry, recompute later days in one transaction, and write audit logs.
6. Inventory: append-only inventory_movements ledger; stock is derived. No edits/deletes of movements (reverse instead). Negative stock blocked unless explicitly authorized with reason + audit.
7. Customer returns never re-enter sellable stock automatically: Recorded -> Inspected -> Approved -> stock re-entry.
8. Damages: approval creates the stock-out movement; block duplicate entries.
9. Not-delivered items are never counted as sales; reconcile at day end.
10. P&L uses weighted-average costing: Net Sales - Returns - COGS - Damage Loss - Operating Expenses. Never sales minus purchases. Show Estimated vs Finalized separately.

## Engineering standards
- Money numeric(12,2), quantity numeric(12,3), never floats. Display Indian grouping with the rupee sign.
- Business timezone Asia/Kolkata. Ledger logic never trusts the client clock.
- Every financial/stock operation runs inside ONE Postgres function (transaction). The frontend never chains multi-step writes.
- RLS on every table. Roles: Admin, Manager, Staff, Accountant, driven by roles/permissions tables.
- Service-role key is server-only. Never commit secrets. Keep .env.example current.
- audit_logs for every mutation on financial, stock and master data. All tables have created_at, updated_at, created_by.
- FKs, unique and check constraints; soft delete for masters; no hard deletes on transactions.
- Gap-free document numbering per financial year, generated in the database.
- All schema via versioned SQL migrations in supabase/migrations, with seed.sql.
- Responsive UI (mobile-first for delivery entry), loading/empty/error states, confirm before finalizing or destructive actions, print styles for delivery sheets and invoices.

## How to work
- Always produce an Implementation Plan artifact and wait for my approval before writing code for any phase.
- Keep a Task List artifact updated. After each phase produce a Walkthrough artifact: what was built, how to verify, known gaps.
- Write tests for every calculation and rule in the phase. Run lint, type-check and tests. Do not finish a phase with failing tests.
- Use the browser agent to verify UI flows for the phase and attach screenshots to the walkthrough.
- Ask before assuming business meaning. Keep uncertain rules configurable.
- Do not start the next phase until I say "continue".
- Never run destructive database commands (drop, truncate, reset) without asking.

