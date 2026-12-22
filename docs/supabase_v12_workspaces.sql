-- Shipments belong to a client company's workspace (supabase_v4_client_workspaces.sql), not to one person there.
-- Run in the Supabase SQL editor AFTER supabase_v11_admin.sql and BEFORE deploying: without it «Самбар» and «Ачаа» fail.
-- It only adds a column. Running it again is safe.

begin;

-- client_id stays the person whom staff deal with; everyone at the company sees the shipment.
alter table public.app_shipments
  add column if not exists workspace_id uuid references public.app_clients (id) on delete set null;
create index if not exists app_shipments_workspace on public.app_shipments (workspace_id, updated_at desc);

-- Shipments from before: the company of their client, or of the client who sent them.
update public.app_shipments s set workspace_id = u.client_id
  from public.app_users u
  where s.workspace_id is null and u.client_id is not null and u.id = coalesce(s.client_id, s.created_by);

commit;
