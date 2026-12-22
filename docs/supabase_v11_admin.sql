-- Administrators apart from professional work, the company's profile, and clearer entries in the action log.
-- Run in the Supabase SQL editor AFTER supabase_v4_client_workspaces.sql and supabase_v10_coordinator.sql, and BEFORE deploying the administrator's pages:
-- without it changing someone's role, «Компани» and the action log fail.
-- Running it again is safe.
--
-- NOTE: from this version an administrator does no professional work (approving codes, shipments, quotes) unless given it
-- in «Хэрэглэгчид». Everyone who is an administrator now starts without it.

begin;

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

commit;
