-- Customers, who may see a shipment, its items, its files and its problems.
-- Run in the Supabase SQL editor AFTER supabase_v3_company_login.sql and supabase_v4_shipments.sql.
-- It only adds tables and columns, so the live site keeps working. Running it twice is harmless.
-- The website does not use these tables yet.
--
-- As in v3 and v4, only the site's server reads and writes them (service_role); the browser's key gets nothing.
-- Every link carries company_id, so the database itself refuses to join rows of two companies.
-- Prices are left out on purpose: they stay in the browser.
begin;

-- Targets for the company-wide links below.
create unique index if not exists app_users_company_id on public.app_users (company_id, id);
create unique index if not exists app_decisions_company_id on public.app_decisions (company_id, id);
create unique index if not exists app_shipments_company_id on public.app_shipments (company_id, id);
create unique index if not exists app_shipment_messages_shipment_id on public.app_shipment_messages (company_id, shipment_id, id);

-- 1. The importing firms a company works for. A customer can have several logins, or none.
create table if not exists public.app_customers (
  id uuid primary key,
  company_id uuid not null references public.app_companies (id) on delete cascade,
  name text not null check (length(name) between 1 and 200),
  register_no text check (length(register_no) between 1 and 20),
  contact_name text check (length(contact_name) <= 200),
  email text check (length(email) <= 200),
  phone text check (length(phone) <= 40),
  note text check (length(note) <= 1000),
  active boolean not null default true,
  created_at timestamptz not null default now(),
  unique (company_id, id),
  unique (company_id, register_no)
);

alter table public.app_users add column if not exists customer_id uuid;
alter table public.app_shipments add column if not exists customer_id uuid;
do $$ begin
  alter table public.app_users add constraint app_users_customer_fk
    foreign key (company_id, customer_id) references public.app_customers (company_id, id);
exception when duplicate_object then null; end $$;
do $$ begin
  alter table public.app_shipments add constraint app_shipments_customer_fk
    foreign key (company_id, customer_id) references public.app_customers (company_id, id);
exception when duplicate_object then null; end $$;
create index if not exists app_users_customer on public.app_users (company_id, customer_id);
create index if not exists app_shipments_customer on public.app_shipments (company_id, customer_id);

-- 2. People given a shipment beyond its sender, its client and its declarant.
create table if not exists public.app_shipment_access (
  company_id uuid not null references public.app_companies (id) on delete cascade,
  shipment_id uuid not null,
  user_id uuid not null,
  level text not null default 'view' check (level in ('view', 'edit')),
  granted_by uuid not null,
  created_at timestamptz not null default now(),
  primary key (shipment_id, user_id),
  foreign key (company_id, shipment_id) references public.app_shipments (company_id, id) on delete cascade,
  foreign key (company_id, user_id) references public.app_users (company_id, id) on delete cascade,
  foreign key (company_id, granted_by) references public.app_users (company_id, id)
);
create index if not exists app_shipment_access_user on public.app_shipment_access (company_id, user_id);

-- 3. One row per product. Replaces app_shipments.lines once the website reads from here.
create table if not exists public.app_shipment_items (
  id uuid primary key,
  company_id uuid not null references public.app_companies (id) on delete cascade,
  shipment_id uuid not null,
  line_no integer not null check (line_no > 0),
  description text not null check (length(description) between 1 and 2000),
  code text check (code ~ '^[0-9]{6}$'),
  nat_code text check (nat_code ~ '^[0-9]{8}$'),
  decision_id uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (nat_code is null or (code is not null and left(nat_code, 6) = code)),
  unique (shipment_id, line_no),
  unique (company_id, shipment_id, id),
  foreign key (company_id, shipment_id) references public.app_shipments (company_id, id) on delete cascade,
  foreign key (company_id, decision_id) references public.app_decisions (company_id, id)
);
create index if not exists app_shipment_items_decision on public.app_shipment_items (company_id, decision_id);

-- 4. Files. The file itself goes to a private Storage bucket; this row says whose it is and where.
create table if not exists public.app_documents (
  id uuid primary key,
  company_id uuid not null references public.app_companies (id) on delete cascade,
  shipment_id uuid not null,
  request_id uuid,                      -- the paper request it answers (app_shipment_messages)
  uploaded_by uuid not null,
  kind text not null default 'other' check (kind in ('invoice', 'packing_list', 'transport', 'origin', 'permit', 'contract', 'other')),
  file_name text not null check (length(file_name) between 1 and 200),
  storage_path text not null unique check (length(storage_path) between 1 and 500),
  mime_type text not null check (length(mime_type) <= 100),
  size_bytes bigint not null check (size_bytes > 0),
  created_at timestamptz not null default now(),
  deleted_at timestamptz,
  foreign key (company_id, shipment_id) references public.app_shipments (company_id, id) on delete cascade,
  foreign key (company_id, shipment_id, request_id) references public.app_shipment_messages (company_id, shipment_id, id),
  foreign key (company_id, uploaded_by) references public.app_users (company_id, id)
);
create index if not exists app_documents_shipment on public.app_documents (company_id, shipment_id, created_at desc);

-- 5. Problems that must be closed before the declaration.
create table if not exists public.app_issues (
  id uuid primary key,
  company_id uuid not null references public.app_companies (id) on delete cascade,
  shipment_id uuid not null,
  item_id uuid,                         -- empty: about the whole shipment
  kind text not null check (kind in ('code', 'document', 'data', 'other')),
  blocking boolean not null default true,
  text text not null check (length(text) between 1 and 1000),
  opened_by uuid,                       -- empty: found by the system
  assigned_to uuid,
  created_at timestamptz not null default now(),
  resolved_at timestamptz,
  resolved_by uuid,
  resolution text check (length(resolution) <= 1000),
  check ((resolved_at is null) = (resolved_by is null)),
  foreign key (company_id, shipment_id) references public.app_shipments (company_id, id) on delete cascade,
  foreign key (company_id, shipment_id, item_id) references public.app_shipment_items (company_id, shipment_id, id) on delete cascade,
  foreign key (company_id, opened_by) references public.app_users (company_id, id),
  foreign key (company_id, assigned_to) references public.app_users (company_id, id),
  foreign key (company_id, resolved_by) references public.app_users (company_id, id)
);
create index if not exists app_issues_shipment on public.app_issues (company_id, shipment_id);
create index if not exists app_issues_open on public.app_issues (company_id, created_at desc) where resolved_at is null;

-- 6. The action log is app_audit from v4 (app_audit_events in the plan). It gains the shipment it is about.
alter table public.app_audit add column if not exists shipment_id uuid;
do $$ begin
  alter table public.app_audit add constraint app_audit_shipment_fk
    foreign key (company_id, shipment_id) references public.app_shipments (company_id, id);
exception when duplicate_object then null; end $$;
create index if not exists app_audit_shipment on public.app_audit (company_id, shipment_id, created_at desc);

-- 7. The code first sent for checking. Until now a reviewer's code replaced it and it was lost.
--    Rows already resolved stay empty: their first code is not known.
alter table public.app_decisions
  add column if not exists submitted_code text check (submitted_code ~ '^[0-9]{6}$'),
  add column if not exists submitted_nat_code text check (submitted_nat_code ~ '^[0-9]{8}$');
update public.app_decisions set submitted_code = chosen_code, submitted_nat_code = nat_code
  where submitted_code is null and status in ('accepted', 'review');

create or replace function public.app_decisions_keep_first() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.submitted_code := new.chosen_code;
  new.submitted_nat_code := new.nat_code;
  return new;
end $$;
drop trigger if exists app_decisions_keep_first on public.app_decisions;
create trigger app_decisions_keep_first before insert on public.app_decisions
  for each row execute function public.app_decisions_keep_first();
revoke execute on function public.app_decisions_keep_first() from public, anon, authenticated;

-- Access: the server only.
alter table public.app_customers enable row level security;
alter table public.app_shipment_access enable row level security;
alter table public.app_shipment_items enable row level security;
alter table public.app_documents enable row level security;
alter table public.app_issues enable row level security;
revoke all on public.app_customers, public.app_shipment_access, public.app_shipment_items, public.app_documents, public.app_issues from anon, authenticated;
grant select, insert, update, delete on public.app_customers, public.app_shipment_access, public.app_shipment_items, public.app_documents, public.app_issues to service_role;

commit;
