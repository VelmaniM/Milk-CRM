-- MILKFLOW Base Seed (for Supabase Postgres migration parity)
-- Phase 1 roles, permissions, and configurable app settings.

insert into public.roles (code, name, description, is_system)
values
  ('ADMIN', 'Admin', 'Full system access including user, role, setting, and override management', true),
  ('MANAGER', 'Manager', 'Operations management across routes, stock, returns, damages, and reports', true),
  ('STAFF', 'Staff', 'Daily route delivery, sales entry, and return recording', true),
  ('ACCOUNTANT', 'Accountant', 'Monthly billing, cash closing adjustments, expenses, and P&L reports', true)
on conflict (code) do nothing;

insert into public.permissions (key, module, description)
values
  ('dashboard.read', 'dashboard', 'View operational dashboard'),
  ('users.manage', 'auth', 'Manage users, roles, and permissions'),
  ('settings.manage', 'settings', 'Edit configurable business settings'),
  ('audit.read', 'audit', 'View append-only audit logs'),
  ('masters.read', 'masters', 'View products, routes, customers, suppliers, stock categories'),
  ('masters.write', 'masters', 'Create and update master records'),
  ('purchases.write', 'purchases', 'Record and confirm purchases'),
  ('sales.write', 'sales', 'Record cash/GPay/credit sales'),
  ('inventory.write', 'inventory', 'Post and reverse inventory movements'),
  ('inventory.override_negative', 'inventory', 'Authorize negative stock movement with audit reason'),
  ('deliveries.write', 'deliveries', 'Enter daily route deliveries and day-end reconciliation'),
  ('billing.write', 'billing', 'Generate draft monthly invoices'),
  ('billing.finalize', 'billing', 'Finalize and lock monthly invoices'),
  ('returns.inspect', 'returns', 'Inspect recorded customer/route returns'),
  ('returns.approve', 'returns', 'Approve inspected returns for stock re-entry'),
  ('damages.approve', 'damages', 'Approve damage records and post stock-out'),
  ('cash.close', 'cash', 'Close daily cash register'),
  ('cash.adjust', 'cash', 'Post authorized cash adjustments on locked closings'),
  ('reports.read', 'reports', 'View P&L and financial reports')
on conflict (key) do nothing;

-- Grant all permissions to ADMIN
insert into public.role_permissions (role_id, permission_id)
select r.id, p.id
from public.roles r
cross join public.permissions p
where r.code = 'ADMIN'
on conflict (role_id, permission_id) do nothing;

-- Grant MANAGER permissions
insert into public.role_permissions (role_id, permission_id)
select r.id, p.id
from public.roles r
join public.permissions p on p.key in (
  'dashboard.read', 'audit.read', 'masters.read', 'masters.write',
  'purchases.write', 'sales.write', 'inventory.write', 'deliveries.write',
  'billing.write', 'returns.inspect', 'returns.approve', 'damages.approve',
  'cash.close', 'reports.read'
)
where r.code = 'MANAGER'
on conflict (role_id, permission_id) do nothing;

-- Grant STAFF permissions
insert into public.role_permissions (role_id, permission_id)
select r.id, p.id
from public.roles r
join public.permissions p on p.key in (
  'dashboard.read', 'masters.read', 'sales.write', 'deliveries.write'
)
where r.code = 'STAFF'
on conflict (role_id, permission_id) do nothing;

-- Grant ACCOUNTANT permissions
insert into public.role_permissions (role_id, permission_id)
select r.id, p.id
from public.roles r
join public.permissions p on p.key in (
  'dashboard.read', 'audit.read', 'masters.read', 'billing.write',
  'billing.finalize', 'cash.close', 'cash.adjust', 'reports.read'
)
where r.code = 'ACCOUNTANT'
on conflict (role_id, permission_id) do nothing;

-- Configurable business settings
insert into public.app_settings (key, value, description)
values
  ('business.timezone', '"Asia/Kolkata"'::jsonb, 'Canonical business ledger timezone'),
  ('billing.partial_delivery_rule', '{"mode":"BILL_ACTUAL_DELIVERED_QTY"}'::jsonb, 'Configurable partial delivery billing policy'),
  ('tax.gst_config', '{"enabled":false,"default_rate_pct":"0.00"}'::jsonb, 'Configurable GST applicability until confirmed'),
  ('inventory.track_route_stock', '{"enabled":false}'::jsonb, 'Optional per-route/vehicle stock tracking flag')
on conflict (key) do nothing;

