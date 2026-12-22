-- Shipments, their messages and paper requests, and the company's action log.
-- Run once in the Supabase SQL editor BEFORE deploying the role dashboards: those pages read these tables.
-- It only adds tables, so the site that is live now keeps working. Needs supabase_v3_company_login.sql first.
--
-- As in v3, only the site's server reads and writes them (service_role); the browser's key gets nothing.

create table if not exists public.app_shipments (
  id uuid primary key,
  company_id uuid not null references public.app_companies (id) on delete cascade,
  created_by uuid not null references public.app_users (id),
  client_id uuid references public.app_users (id),
  assigned_to uuid references public.app_users (id),
  name text not null check (length(name) between 1 and 200),
  status text not null default 'new' check (status in ('new', 'checking', 'waiting', 'declared', 'released')),
  lines jsonb not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists app_shipments_company on public.app_shipments (company_id, updated_at desc);

create table if not exists public.app_shipment_messages (
  id uuid primary key,
  company_id uuid not null references public.app_companies (id) on delete cascade,
  shipment_id uuid not null references public.app_shipments (id) on delete cascade,
  user_id uuid not null references public.app_users (id),
  kind text not null check (kind in ('message', 'document')),
  text text not null check (length(text) between 1 and 1000),
  created_at timestamptz not null default now(),
  done_at timestamptz
);
create index if not exists app_shipment_messages_company on public.app_shipment_messages (company_id, created_at desc);

create table if not exists public.app_audit (
  id uuid primary key,
  company_id uuid not null references public.app_companies (id) on delete cascade,
  user_id uuid not null references public.app_users (id),
  action text not null,
  detail text not null check (length(detail) <= 500),
  created_at timestamptz not null default now()
);
create index if not exists app_audit_company on public.app_audit (company_id, created_at desc);

alter table public.app_shipments enable row level security;
alter table public.app_shipment_messages enable row level security;
alter table public.app_audit enable row level security;

revoke all on public.app_shipments, public.app_shipment_messages, public.app_audit from anon, authenticated;
grant select, insert, update, delete on public.app_shipments, public.app_shipment_messages to service_role;
-- The log is only added to and read.
grant select, insert on public.app_audit to service_role;
