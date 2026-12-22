-- Hand-overs between declarants and seniors, and who took a shipment or which invoices joined it.
-- Run in the Supabase SQL editor AFTER supabase_v7_clarifications.sql and BEFORE deploying the declarant's pages:
-- without it the dashboard, «Ирсэн бараа» and «Ачаа» answer with an error for staff.
-- It keeps every row that is there. Running it again is safe.

begin;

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

commit;
