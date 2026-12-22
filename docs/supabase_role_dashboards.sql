-- Everything the role dashboards need, in one go: supabase_v4_shipments and v6 to v12, in their order.
-- Paste the whole file into the Supabase SQL editor and press Run, BEFORE deploying the dashboards.
-- It only adds tables, columns and rules; no row is deleted. All of it is saved or none. Running it again is safe.
-- Needs supabase_v3_company_login.sql and supabase_v4_client_workspaces.sql, which the site uses already.
-- It ends with one line: ready = true.

begin;

-- ===== supabase_v4_shipments.sql =====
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

-- ===== supabase_v6_demo_requests.sql =====
create table if not exists public.app_demo_requests (
  id uuid primary key,
  name text not null check (length(name) between 1 and 100),
  company text not null check (length(company) between 1 and 100),
  email text not null check (length(email) between 3 and 200),
  phone text check (length(phone) <= 40),
  monthly_volume text check (length(monthly_volume) <= 20),
  message text check (length(message) <= 1000),
  created_at timestamptz not null default now()
);

-- For a table made by the first version of this script. Running the whole script again is safe.
alter table public.app_demo_requests add column if not exists monthly_volume text check (length(monthly_volume) <= 20);

alter table public.app_demo_requests enable row level security;
revoke all on public.app_demo_requests from anon, authenticated;
-- The site's server only adds requests.
grant insert on public.app_demo_requests to service_role;

-- ===== supabase_v7_clarifications.sql =====
alter table public.app_shipment_messages
  add column if not exists line integer check (line >= 0),   -- question: the product, by its place in app_shipments.lines
  add column if not exists reply_to uuid;                     -- answer: the question or paper it belongs to

alter table public.app_shipment_messages drop constraint if exists app_shipment_messages_kind_check;
alter table public.app_shipment_messages add constraint app_shipment_messages_kind_check
  check (kind in ('message', 'document', 'question', 'answer', 'status'));

create index if not exists app_shipment_messages_shipment on public.app_shipment_messages (shipment_id, created_at desc);

-- ===== supabase_v8_review.sql =====
create table if not exists public.app_decision_events (
  id uuid primary key,
  company_id uuid not null references public.app_companies (id) on delete cascade,
  decision_id uuid not null references public.app_decisions (id) on delete cascade,
  user_id uuid not null references public.app_users (id),
  kind text not null check (kind in ('escalate', 'return', 'resolve')),
  text text not null check (length(text) <= 1000),
  created_at timestamptz not null default now(),
  seen_at timestamptz                      -- resolve: when the declarant who asked read it
);
create index if not exists app_decision_events_company on public.app_decision_events (company_id, created_at desc);
create index if not exists app_decision_events_decision on public.app_decision_events (decision_id);

alter table public.app_decision_events enable row level security;
revoke all on public.app_decision_events from anon, authenticated;
grant select, insert, update, delete on public.app_decision_events to service_role;

alter table public.app_shipment_messages drop constraint if exists app_shipment_messages_kind_check;
alter table public.app_shipment_messages add constraint app_shipment_messages_kind_check
  check (kind in ('message', 'document', 'question', 'answer', 'status', 'assigned', 'invoice'));

-- Finding the shipment of a saved code.
create index if not exists app_shipments_lines on public.app_shipments using gin (lines jsonb_path_ops);

-- ===== supabase_v9_reasons.sql =====
alter table public.app_decision_events
  add column if not exists reason text check (length(reason) <= 40),
  add column if not exists missing jsonb not null default '[]'::jsonb;

-- The code as it was sent, 6 or 8 digits, kept only when whoever checked it chose another.
alter table public.app_decisions
  add column if not exists changed_from text check (changed_from ~ '^[0-9]{6}([0-9]{2})?$'),
  add column if not exists change_reason text check (length(change_reason) <= 40);

-- ===== supabase_v10_coordinator.sql =====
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

-- ===== supabase_v11_admin.sql =====
-- role = 'admin' runs the company; work_role is the professional work they do besides, if any.
alter table public.app_users
  add column if not exists work_role text check (work_role in ('senior', 'broker', 'sales'));

create or replace function public.app_users_bump() returns trigger language plpgsql as $$
begin
  if new.role is distinct from old.role or new.work_role is distinct from old.work_role or new.active is distinct from old.active
     or new.password_hash is distinct from old.password_hash or new.client_id is distinct from old.client_id then
    new.session_version := old.session_version + 1;
  end if;
  return new;
end $$;

-- Two administrators removing each other at the same moment must not leave the company without one:
-- the company's row is locked, so the second change sees the first.
create or replace function public.app_users_keep_admin() returns trigger language plpgsql as $$
begin
  if old.role = 'admin' and old.active and not (new.role = 'admin' and new.active) then
    perform 1 from public.app_companies where id = old.company_id for update;
    if not exists (select 1 from public.app_users where company_id = old.company_id and role = 'admin' and active and id <> old.id) then
      raise exception 'last_admin';
    end if;
  end if;
  return new;
end $$;
drop trigger if exists app_users_keep_admin on public.app_users;
create trigger app_users_keep_admin before update on public.app_users for each row execute function public.app_users_keep_admin();

alter table public.app_companies
  add column if not exists reg_no text check (length(reg_no) <= 20),
  add column if not exists phone text check (length(phone) <= 40),
  add column if not exists email text check (length(email) <= 200),
  add column if not exists address text check (length(address) <= 300),
  add column if not exists quote_days integer not null default 7 check (quote_days between 1 and 90),
  add column if not exists quote_terms text check (length(quote_terms) <= 1000);

-- What it was, what it became, and the page it is about.
alter table public.app_audit
  add column if not exists old_value text check (length(old_value) <= 500),
  add column if not exists new_value text check (length(new_value) <= 500),
  add column if not exists ref text check (length(ref) <= 200);

revoke execute on function public.app_users_bump(), public.app_users_keep_admin() from public, anon, authenticated;

-- ===== supabase_v12_workspaces.sql =====
-- client_id stays the person whom staff deal with; everyone at the company sees the shipment.
alter table public.app_shipments
  add column if not exists workspace_id uuid references public.app_clients (id) on delete set null;
create index if not exists app_shipments_workspace on public.app_shipments (workspace_id, updated_at desc);

-- Shipments from before: the company of their client, or of the client who sent them.
update public.app_shipments s set workspace_id = u.client_id
  from public.app_users u
  where s.workspace_id is null and u.client_id is not null and u.id = coalesce(s.client_id, s.created_by);

commit;

notify pgrst, 'reload schema';
select to_regclass('public.app_shipments') is not null and to_regclass('public.app_demo_requests') is not null
   and to_regclass('public.app_decision_events') is not null and to_regclass('public.app_quotes') is not null
   and exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'app_shipments' and column_name = 'workspace_id') as ready;
