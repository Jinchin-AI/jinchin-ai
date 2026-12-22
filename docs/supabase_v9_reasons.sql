-- Why a code was handed to a senior, what is not known about the product, and why a code was corrected.
-- Run in the Supabase SQL editor AFTER supabase_v8_review.sql and BEFORE deploying the senior's pages:
-- without it checking a code, the dashboard and «Хянах бараа» answer with an error.
-- It only adds columns. Running it again is safe.

begin;

alter table public.app_decision_events
  add column if not exists reason text check (length(reason) <= 40),
  add column if not exists missing jsonb not null default '[]'::jsonb;

-- The code as it was sent, 6 or 8 digits, kept only when whoever checked it chose another.
alter table public.app_decisions
  add column if not exists changed_from text check (changed_from ~ '^[0-9]{6}([0-9]{2})?$'),
  add column if not exists change_reason text check (length(change_reason) <= 40);

commit;
