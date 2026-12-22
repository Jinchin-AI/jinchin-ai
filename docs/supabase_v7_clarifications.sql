-- Questions to the client with their answers, and the time each status was set.
-- Run in the Supabase SQL editor AFTER supabase_v4_shipments.sql and BEFORE deploying the client dashboard:
-- without it, messages, questions and status changes on a shipment answer with an error.
-- It keeps every row that is there. Running it again is safe.

begin;

alter table public.app_shipment_messages
  add column if not exists line integer check (line >= 0),   -- question: the product, by its place in app_shipments.lines
  add column if not exists reply_to uuid;                     -- answer: the question or paper it belongs to

alter table public.app_shipment_messages drop constraint if exists app_shipment_messages_kind_check;
alter table public.app_shipment_messages add constraint app_shipment_messages_kind_check
  check (kind in ('message', 'document', 'question', 'answer', 'status'));

create index if not exists app_shipment_messages_shipment on public.app_shipment_messages (shipment_id, created_at desc);

commit;
