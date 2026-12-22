-- Company login: companies, their users, and the codes each company approves or sends for checking.
-- Run once in the Supabase SQL editor. It adds three tables and leaves public.decisions as it is.
--
-- Only the site's server reads and writes these tables, with the secret key (SUPABASE_SECRET_KEY on Vercel).
-- Row-level security is on with no policies, and anon/authenticated have no grants, so the publishable key
-- in the browser gets nothing. Password hashes never leave the server.

create table if not exists public.app_companies (
  id uuid primary key,
  name text not null check (length(name) between 1 and 200),
  created_at timestamptz not null default now()
);

create table if not exists public.app_users (
  id uuid primary key,
  company_id uuid not null references public.app_companies (id) on delete cascade,
  email text not null unique,
  name text not null check (length(name) between 1 and 200),
  role text not null check (role in ('admin', 'senior', 'broker', 'sales', 'client')),
  password_hash text not null,
  active boolean not null default true,
  session_version integer not null default 1,
  created_at timestamptz not null default now(),
  last_login_at timestamptz
);
create index if not exists app_users_company on public.app_users (company_id);

create table if not exists public.app_decisions (
  id uuid primary key,
  seq bigint generated always as identity,
  company_id uuid not null references public.app_companies (id) on delete cascade,
  user_id uuid not null constraint app_decisions_user_fk references public.app_users (id),
  submitted_role text not null check (submitted_role in ('admin', 'senior', 'broker', 'sales', 'client')),
  created_at timestamptz not null default now(),
  description text not null check (length(description) between 1 and 2000),
  suggested_code text not null check (suggested_code ~ '^[0-9]{6}$'),
  chosen_code text not null check (chosen_code ~ '^[0-9]{6}$'),
  status text not null check (status in ('accepted', 'review', 'resolved')),
  candidates jsonb not null default '[]'::jsonb,
  note text check (length(note) <= 1000),
  resolved_at timestamptz,
  resolved_by uuid constraint app_decisions_resolver_fk references public.app_users (id),
  nat_code text check (nat_code ~ '^[0-9]{8}$'),
  model text,
  prompt_version text,
  tariff_edition text,
  confidence double precision check (confidence between 0 and 1),
  reason text
);
create index if not exists app_decisions_company on public.app_decisions (company_id, created_at desc, seq desc);

-- A changed role, access or password signs the user out everywhere: the session token carries this number.
create or replace function public.app_users_bump() returns trigger language plpgsql as $$
begin
  if new.role is distinct from old.role or new.active is distinct from old.active
     or new.password_hash is distinct from old.password_hash then
    new.session_version := old.session_version + 1;
  end if;
  return new;
end $$;
drop trigger if exists app_users_bump on public.app_users;
create trigger app_users_bump before update on public.app_users for each row execute function public.app_users_bump();

-- A new company and its first admin, both or neither.
create or replace function public.app_create_company(
  p_company_id uuid, p_company text, p_user_id uuid, p_email text, p_name text, p_hash text
) returns void language sql as $$
  insert into public.app_companies (id, name) values (p_company_id, p_company);
  insert into public.app_users (id, company_id, email, name, role, password_hash)
  values (p_user_id, p_company_id, p_email, p_name, 'admin', p_hash);
$$;

alter table public.app_companies enable row level security;
alter table public.app_users enable row level security;
alter table public.app_decisions enable row level security;

revoke all on public.app_companies, public.app_users, public.app_decisions from anon, authenticated;
grant select, insert, update, delete on public.app_companies, public.app_users, public.app_decisions to service_role;

revoke execute on function public.app_create_company(uuid, text, uuid, text, text, text) from public, anon, authenticated;
grant execute on function public.app_create_company(uuid, text, uuid, text, text, text) to service_role;
revoke execute on function public.app_users_bump() from public, anon, authenticated;
