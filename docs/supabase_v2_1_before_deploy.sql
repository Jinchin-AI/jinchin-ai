-- Жинчин AI: audit columns + rules for signed-in (anonymous) visitors. STEP 1 of 2.
-- Safe to run while the current site is live: it only ADDS columns, grants and policies.
-- The old "demo" policies for the anon key stay until step 2, so nothing breaks in between.
--
-- Before running: Supabase → Authentication → Sign In / Providers → turn on "Allow anonymous sign-ins".
-- Run in Supabase → SQL Editor. Running it twice is harmless.

-- 1. Audit trail: who saved/resolved a row, the 8-digit code, and what produced the suggestion.
alter table public.decisions
  add column if not exists user_id        uuid default auth.uid() references auth.users (id) on delete set null,
  add column if not exists resolved_by    uuid references auth.users (id) on delete set null,
  add column if not exists nat_code       varchar(10),          -- 8-digit БТКУС code the broker kept
  add column if not exists model          text,                 -- LLM id, e.g. gemini-3.8-flash (null = search only)
  add column if not exists prompt_version text,                 -- e.g. gir-017e0812 (hash of the agent prompt)
  add column if not exists tariff_edition text,                 -- e.g. HS 2022 / БТКУС (gaali.mn)
  add column if not exists confidence     numeric(4, 3),        -- the score shown to the broker
  add column if not exists reason         text;                 -- the AI's explanation at the time

do $$ begin
  alter table public.decisions add constraint decisions_confidence_range check (confidence between 0 and 1) not valid;
exception when duplicate_object then null; end $$;
do $$ begin
  -- Limits junk rows; "not valid" leaves the existing rows alone.
  alter table public.decisions add constraint decisions_description_len check (char_length(description) <= 2000) not valid;
exception when duplicate_object then null; end $$;

create index if not exists decisions_user_created on public.decisions (user_id, created_at desc);

-- 2. Signed-in visitors (Supabase gives each one an anonymous user, role "authenticated").
--    Shared read keeps the history, queue and memory working across browsers.
--    Insert only as yourself; update only to close an open review; never delete.
revoke all on public.decisions from authenticated;
grant select, insert on public.decisions to authenticated;
grant update (status, chosen_code, note, resolved_at, resolved_by) on public.decisions to authenticated;

drop policy if exists "signed-in read" on public.decisions;
drop policy if exists "signed-in insert own" on public.decisions;
drop policy if exists "signed-in resolve review" on public.decisions;

create policy "signed-in read" on public.decisions
  for select to authenticated using (true);

create policy "signed-in insert own" on public.decisions
  for insert to authenticated
  with check (user_id = auth.uid() and status in ('accepted', 'review') and resolved_at is null);

create policy "signed-in resolve review" on public.decisions
  for update to authenticated
  using (status = 'review')
  with check (status = 'resolved' and resolved_by = auth.uid());

-- Check: should list the three "signed-in" policies plus the old "demo" ones.
select policyname, roles, cmd from pg_policies where tablename = 'decisions' order by policyname;
