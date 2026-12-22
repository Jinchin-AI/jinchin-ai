-- Customers' details, saved quotes, and a shipment's deadline and paper checklist.
-- Run in the Supabase SQL editor AFTER supabase_v9_reasons.sql and BEFORE deploying the coordinator's pages:
-- without it «Самбар», «Харилцагчид», «Үнийн санал» and «Ачаа» answer with an error.
-- It only adds tables and columns. Running it again is safe.
--
-- As in v3, only the site's server reads and writes them (service_role); the browser's key gets nothing.

begin;

-- A customer is a user with the client role; this is what the company notes about them.
create table if not exists public.app_customers (
  user_id uuid primary key references public.app_users (id) on delete cascade,
  company_id uuid not null references public.app_companies (id) on delete cascade,
  contact text check (length(contact) <= 200),
  phone text check (length(phone) <= 40),
  reg_no text check (length(reg_no) <= 20),
  address text check (length(address) <= 300),
  note text check (length(note) <= 1000),
  updated_at timestamptz not null default now(),
  unique (company_id, reg_no)
);

create table if not exists public.app_quotes (
  id uuid primary key,
  company_id uuid not null references public.app_companies (id) on delete cascade,
  created_by uuid not null references public.app_users (id),
  client_id uuid references public.app_users (id),
  client_name text not null check (length(client_name) <= 200),
  number text not null check (length(number) <= 40),
  status text not null default 'draft' check (status in ('draft', 'sent', 'accepted', 'declined')),
  days integer not null check (days between 1 and 90),
  issued_on date,
  valid_until date,
  total double precision not null,          -- MNT
  products integer not null,
  input jsonb not null,                     -- what was typed, to open a draft again
  sheet jsonb not null,                     -- the figures as the client got them
  shipment_id uuid references public.app_shipments (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists app_quotes_company on public.app_quotes (company_id, updated_at desc);

-- Every shipment so far was made from an invoice, so that paper is here.
alter table public.app_shipments
  add column if not exists due date,
  add column if not exists papers jsonb not null default '{"invoice":"in"}'::jsonb;

alter table public.app_customers enable row level security;
alter table public.app_quotes enable row level security;
revoke all on public.app_customers, public.app_quotes from anon, authenticated;
grant select, insert, update, delete on public.app_customers, public.app_quotes to service_role;

commit;
