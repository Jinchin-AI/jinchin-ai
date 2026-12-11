-- Жинчин AI: broker decisions (Батлах / Хянуулах). Run once in Supabase → SQL Editor.
create table if not exists public.decisions (
  id             uuid primary key default gen_random_uuid(),
  created_at     timestamptz not null default now(),
  description    text not null,
  suggested_code char(6) not null,          -- what the AI proposed
  chosen_code    char(6) not null,          -- what the broker kept
  changed        boolean generated always as (suggested_code <> chosen_code) stored,
  status         text not null check (status in ('accepted','review','resolved')),
  candidates     jsonb not null default '[]',
  note           text,
  resolved_at    timestamptz
);
create index if not exists decisions_status_created on public.decisions (status, created_at desc);

-- DEMO ONLY: no sign-in, anyone with the site can read and write. Use test data only.
-- Then run docs/supabase_v2_1_before_deploy.sql and _2_after_deploy.sql (see docs/SECURITY_ROLLOUT.md).
-- New Supabase projects don't grant table access to the anon role automatically.
grant select, insert, update on public.decisions to anon;

alter table public.decisions enable row level security;
create policy "demo read"   on public.decisions for select to anon using (true);
create policy "demo insert" on public.decisions for insert to anon with check (true);
create policy "demo update" on public.decisions for update to anon using (true);
