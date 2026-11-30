-- MILKFLOW Phase 1 Migration:
-- Auth profiles, RBAC (roles/permissions), app_settings, gap-free document_sequences,
-- append-only audit_logs, IST helpers, and Row-Level Security (RLS) on every table.

create extension if not exists pgcrypto;

-- 1. Timezone & Financial Year Helpers (Asia/Kolkata)
create or replace function public.app_ist_now()
returns timestamp
language sql
stable
as $$
  select timezone('Asia/Kolkata', now());
$$;

create or replace function public.app_ist_today()
returns date
language sql
stable
as $$
  select (timezone('Asia/Kolkata', now()))::date;
$$;

create or replace function public.app_financial_year(p_date date default public.app_ist_today())
returns text
language plpgsql
immutable
as $$
declare
  v_year integer := extract(year from p_date)::integer;
  v_month integer := extract(month from p_date)::integer;
  v_start_yy integer;
  v_end_yy integer;
begin
  if v_month >= 4 then
    v_start_yy := v_year % 100;
    v_end_yy := (v_year + 1) % 100;
  else
    v_start_yy := (v_year - 1) % 100;
    v_end_yy := v_year % 100;
  end if;

  return format('FY%02s-%02s', v_start_yy, v_end_yy);
end;
$$;

-- 2. Standard updated_at trigger helper
create or replace function public.set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

-- 3. RBAC & Profile Tables
create table if not exists public.roles (
  id uuid primary key default gen_random_uuid(),
  code text not null unique check (code ~ '^[A-Z0-9_]+$'),
  name text not null unique,
  description text not null default '',
  is_system boolean not null default true,
  is_active boolean not null default true,
  deleted_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid references auth.users(id)
);

create table if not exists public.permissions (
  id uuid primary key default gen_random_uuid(),
  key text not null unique check (key ~ '^[a-z0-9_.]+$'),
  module text not null,
  description text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid references auth.users(id)
);

create table if not exists public.role_permissions (
  id uuid primary key default gen_random_uuid(),
  role_id uuid not null references public.roles(id) on delete cascade,
  permission_id uuid not null references public.permissions(id) on delete cascade,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid references auth.users(id),
  unique (role_id, permission_id)
);

create table if not exists public.user_profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  full_name text not null check (length(trim(full_name)) > 0),
  email text,
  phone text,
  role_id uuid not null references public.roles(id),
  is_active boolean not null default true,
  deleted_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid references auth.users(id)
);

create index if not exists idx_user_profiles_role_id on public.user_profiles(role_id);

-- 4. Configurable App Settings
create table if not exists public.app_settings (
  id uuid primary key default gen_random_uuid(),
  key text not null unique check (key ~ '^[a-z0-9_.]+$'),
  value jsonb not null,
  description text not null default '',
  is_editable boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid references auth.users(id)
);

-- 5. Gap-free Document Numbering per Financial Year
create table if not exists public.document_sequences (
  id uuid primary key default gen_random_uuid(),
  doc_type text not null,
  financial_year text not null,
  prefix text not null,
  last_number integer not null default 0 check (last_number >= 0),
  padding integer not null default 5 check (padding between 3 and 10),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid references auth.users(id),
  unique (doc_type, financial_year)
);

-- 6. Append-Only Audit Logs
create table if not exists public.audit_logs (
  id uuid primary key default gen_random_uuid(),
  table_name text not null,
  record_id uuid,
  action text not null check (action in ('INSERT', 'UPDATE', 'DELETE', 'RPC')),
  actor_id uuid,
  actor_role text,
  old_data jsonb,
  new_data jsonb,
  reason text,
  occurred_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid
);

create index if not exists idx_audit_logs_table_occurred on public.audit_logs(table_name, occurred_at desc);
create index if not exists idx_audit_logs_record_id on public.audit_logs(record_id);

-- 7. Security & Permission Helpers (SECURITY DEFINER)
create or replace function public.current_user_role_code()
returns text
language sql
stable
security definer
set search_path = public
as $$
  select r.code
  from public.user_profiles up
  join public.roles r on r.id = up.role_id
  where up.id = auth.uid()
    and up.is_active = true
    and up.deleted_at is null
    and r.is_active = true
    and r.deleted_at is null
  limit 1;
$$;

create or replace function public.has_permission(p_user_id uuid, p_permission_key text)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.user_profiles up
    join public.roles r on r.id = up.role_id
    join public.role_permissions rp on rp.role_id = r.id
    join public.permissions p on p.id = rp.permission_id
    where up.id = p_user_id
      and up.is_active = true
      and up.deleted_at is null
      and r.is_active = true
      and r.deleted_at is null
      and p.key = p_permission_key
  );
$$;

-- 8. Gap-free Sequence Generator (must be called inside transaction)
create or replace function public.next_document_number(
  p_doc_type text,
  p_prefix text,
  p_doc_date date default public.app_ist_today()
)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  v_fy text := public.app_financial_year(p_doc_date);
  v_seq record;
  v_next integer;
begin
  if auth.uid() is null then
    raise exception 'Authentication required to allocate document number';
  end if;

  insert into public.document_sequences (doc_type, financial_year, prefix, last_number, created_by)
  values (upper(trim(p_doc_type)), v_fy, upper(trim(p_prefix)), 0, auth.uid())
  on conflict (doc_type, financial_year) do nothing;

  select id, prefix, last_number, padding
  into v_seq
  from public.document_sequences
  where doc_type = upper(trim(p_doc_type))
    and financial_year = v_fy
  for update;

  v_next := v_seq.last_number + 1;

  update public.document_sequences
  set last_number = v_next
  where id = v_seq.id;

  return format('%s/%s/%s', v_seq.prefix, v_fy, lpad(v_next::text, v_seq.padding, '0'));
end;
$$;

-- 9. Audit Log Trigger & Immutability Guard
create or replace function public.write_audit_log()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_record_id uuid;
  v_actor_id uuid := auth.uid();
  v_actor_role text;
begin
  v_actor_role := public.current_user_role_code();

  if tg_op = 'INSERT' then
    v_record_id := nullif(to_jsonb(new)->>'id', '')::uuid;
    insert into public.audit_logs (
      table_name, record_id, action, actor_id, actor_role, old_data, new_data, created_by
    ) values (
      tg_table_name, v_record_id, 'INSERT', v_actor_id, v_actor_role, null, to_jsonb(new), v_actor_id
    );
    return new;
  elsif tg_op = 'UPDATE' then
    v_record_id := nullif(to_jsonb(new)->>'id', '')::uuid;
    insert into public.audit_logs (
      table_name, record_id, action, actor_id, actor_role, old_data, new_data, created_by
    ) values (
      tg_table_name, v_record_id, 'UPDATE', v_actor_id, v_actor_role, to_jsonb(old), to_jsonb(new), v_actor_id
    );
    return new;
  elsif tg_op = 'DELETE' then
    v_record_id := nullif(to_jsonb(old)->>'id', '')::uuid;
    insert into public.audit_logs (
      table_name, record_id, action, actor_id, actor_role, old_data, new_data, created_by
    ) values (
      tg_table_name, v_record_id, 'DELETE', v_actor_id, v_actor_role, to_jsonb(old), null, v_actor_id
    );
    return old;
  end if;

  return null;
end;
$$;

create or replace function public.prevent_audit_log_mutation()
returns trigger
language plpgsql
as $$
begin
  raise exception 'audit_logs is append-only and cannot be modified or deleted';
end;
$$;

-- Attach updated_at triggers
drop trigger if exists trg_roles_updated_at on public.roles;
create trigger trg_roles_updated_at before update on public.roles
  for each row execute function public.set_updated_at();

drop trigger if exists trg_permissions_updated_at on public.permissions;
create trigger trg_permissions_updated_at before update on public.permissions
  for each row execute function public.set_updated_at();

drop trigger if exists trg_role_permissions_updated_at on public.role_permissions;
create trigger trg_role_permissions_updated_at before update on public.role_permissions
  for each row execute function public.set_updated_at();

drop trigger if exists trg_user_profiles_updated_at on public.user_profiles;
create trigger trg_user_profiles_updated_at before update on public.user_profiles
  for each row execute function public.set_updated_at();

drop trigger if exists trg_app_settings_updated_at on public.app_settings;
create trigger trg_app_settings_updated_at before update on public.app_settings
  for each row execute function public.set_updated_at();

drop trigger if exists trg_document_sequences_updated_at on public.document_sequences;
create trigger trg_document_sequences_updated_at before update on public.document_sequences
  for each row execute function public.set_updated_at();

-- Attach audit triggers
drop trigger if exists trg_roles_audit on public.roles;
create trigger trg_roles_audit after insert or update or delete on public.roles
  for each row execute function public.write_audit_log();

drop trigger if exists trg_role_permissions_audit on public.role_permissions;
create trigger trg_role_permissions_audit after insert or update or delete on public.role_permissions
  for each row execute function public.write_audit_log();

drop trigger if exists trg_user_profiles_audit on public.user_profiles;
create trigger trg_user_profiles_audit after insert or update or delete on public.user_profiles
  for each row execute function public.write_audit_log();

drop trigger if exists trg_app_settings_audit on public.app_settings;
create trigger trg_app_settings_audit after insert or update or delete on public.app_settings
  for each row execute function public.write_audit_log();

drop trigger if exists trg_audit_logs_immutable on public.audit_logs;
create trigger trg_audit_logs_immutable before update or delete on public.audit_logs
  for each row execute function public.prevent_audit_log_mutation();

-- 10. Row-Level Security (RLS) on every table
alter table public.roles enable row level security;
alter table public.permissions enable row level security;
alter table public.role_permissions enable row level security;
alter table public.user_profiles enable row level security;
alter table public.app_settings enable row level security;
alter table public.document_sequences enable row level security;
alter table public.audit_logs enable row level security;

-- roles policies
drop policy if exists "roles_select_authenticated" on public.roles;
create policy "roles_select_authenticated" on public.roles
  for select to authenticated
  using (public.has_permission(auth.uid(), 'dashboard.read') or public.has_permission(auth.uid(), 'users.manage'));

drop policy if exists "roles_manage_admin" on public.roles;
create policy "roles_manage_admin" on public.roles
  for all to authenticated
  using (public.has_permission(auth.uid(), 'users.manage'))
  with check (public.has_permission(auth.uid(), 'users.manage'));

-- permissions policies
drop policy if exists "permissions_select_authenticated" on public.permissions;
create policy "permissions_select_authenticated" on public.permissions
  for select to authenticated
  using (public.has_permission(auth.uid(), 'dashboard.read') or public.has_permission(auth.uid(), 'users.manage'));

drop policy if exists "permissions_manage_admin" on public.permissions;
create policy "permissions_manage_admin" on public.permissions
  for all to authenticated
  using (public.has_permission(auth.uid(), 'users.manage'))
  with check (public.has_permission(auth.uid(), 'users.manage'));

-- role_permissions policies
drop policy if exists "role_permissions_select_authenticated" on public.role_permissions;
create policy "role_permissions_select_authenticated" on public.role_permissions
  for select to authenticated
  using (public.has_permission(auth.uid(), 'dashboard.read') or public.has_permission(auth.uid(), 'users.manage'));

drop policy if exists "role_permissions_manage_admin" on public.role_permissions;
create policy "role_permissions_manage_admin" on public.role_permissions
  for all to authenticated
  using (public.has_permission(auth.uid(), 'users.manage'))
  with check (public.has_permission(auth.uid(), 'users.manage'));

-- user_profiles policies (users can always view their own profile; admins manage all)
drop policy if exists "user_profiles_select_self_or_admin" on public.user_profiles;
create policy "user_profiles_select_self_or_admin" on public.user_profiles
  for select to authenticated
  using (id = auth.uid() or public.has_permission(auth.uid(), 'users.manage'));

drop policy if exists "user_profiles_insert_admin" on public.user_profiles;
create policy "user_profiles_insert_admin" on public.user_profiles
  for insert to authenticated
  with check (public.has_permission(auth.uid(), 'users.manage'));

drop policy if exists "user_profiles_update_admin" on public.user_profiles;
create policy "user_profiles_update_admin" on public.user_profiles
  for update to authenticated
  using (public.has_permission(auth.uid(), 'users.manage'))
  with check (public.has_permission(auth.uid(), 'users.manage'));

-- app_settings policies
drop policy if exists "app_settings_select_authenticated" on public.app_settings;
create policy "app_settings_select_authenticated" on public.app_settings
  for select to authenticated
  using (public.has_permission(auth.uid(), 'dashboard.read') or public.has_permission(auth.uid(), 'settings.manage'));

drop policy if exists "app_settings_manage_admin" on public.app_settings;
create policy "app_settings_manage_admin" on public.app_settings
  for all to authenticated
  using (public.has_permission(auth.uid(), 'settings.manage'))
  with check (public.has_permission(auth.uid(), 'settings.manage'));

-- document_sequences policies
drop policy if exists "document_sequences_select" on public.document_sequences;
create policy "document_sequences_select" on public.document_sequences
  for select to authenticated
  using (public.has_permission(auth.uid(), 'dashboard.read') or public.has_permission(auth.uid(), 'settings.manage'));

-- audit_logs policies (append-only; readable only with audit.read)
drop policy if exists "audit_logs_select_authorized" on public.audit_logs;
create policy "audit_logs_select_authorized" on public.audit_logs
  for select to authenticated
  using (public.has_permission(auth.uid(), 'audit.read'));

