-- Demo requests from the public start page (/demo).
-- Run once in the Supabase SQL editor BEFORE deploying the start page; without it the form answers with an error.
-- It only adds one table. It needs no other script.
--
-- To read the requests: Supabase → Table Editor → app_demo_requests. The website itself never shows them.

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
