-- Client workspaces: the client companies a brokerage serves. Run once in the Supabase SQL editor,
-- after supabase_v3_company_login.sql. It adds one table and one column to two tables; nothing is removed.
-- Do not run it again after supabase_v11_admin.sql, which has the newer app_users_bump; if you did, run v11 again.
--
-- A client company's people share its workspace: its invoices, the products it sent and their history.
-- The brokerage's declarants and seniors can open every client's workspace. Server-only, like v3.

create table if not exists public.app_clients (
  id uuid primary key,
  company_id uuid not null references public.app_companies (id) on delete cascade,
  name text not null check (length(name) between 1 and 200),
  created_at timestamptz not null default now()
);
create index if not exists app_clients_company on public.app_clients (company_id);

-- The client company a client user belongs to (null for the brokerage's own staff).
alter table public.app_users add column if not exists client_id uuid references public.app_clients (id) on delete set null;

-- Moving a client user to another workspace signs them out, like a changed role, access or password.
create or replace function public.app_users_bump() returns trigger language plpgsql as $$
begin
  if new.role is distinct from old.role or new.active is distinct from old.active
     or new.password_hash is distinct from old.password_hash or new.client_id is distinct from old.client_id then
    new.session_version := old.session_version + 1;
  end if;
  return new;
end $$;
revoke execute on function public.app_users_bump() from public, anon, authenticated;

-- The workspace a decision belongs to (null: the brokerage's own work).
alter table public.app_decisions add column if not exists client_id uuid references public.app_clients (id) on delete set null;
create index if not exists app_decisions_client on public.app_decisions (client_id, created_at desc);

alter table public.app_clients enable row level security;
revoke all on public.app_clients from anon, authenticated;
grant select, insert, update, delete on public.app_clients to service_role;
