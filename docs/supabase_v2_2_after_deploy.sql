-- Жинчин AI: close the anonymous-key door. STEP 2 of 2.
-- Run ONLY after the frontend that signs visitors in anonymously is live on Vercel, and after
-- you have saved one decision on the live site (History should show it with a user_id).
-- From here on, the publishable key alone can no longer read or write decisions.

drop policy if exists "demo read"   on public.decisions;
drop policy if exists "demo insert" on public.decisions;
drop policy if exists "demo update" on public.decisions;
revoke all on public.decisions from anon;

-- Check: only the three "signed-in" policies remain.
select policyname, roles, cmd from pg_policies where tablename = 'decisions' order by policyname;

-- Clean-up after vandalism: every row now carries the user_id of whoever saved it, e.g.
--   delete from public.decisions where user_id = '<id>';        -- (SQL Editor runs as owner)
-- Full restore of the 2026-12-11 state: run backups/decisions-2026-12-11.sql (kept out of git).

-- Rollback (re-opens the table to the publishable key, as before):
--   grant select, insert, update on public.decisions to anon;
--   create policy "demo read"   on public.decisions for select to anon using (true);
--   create policy "demo insert" on public.decisions for insert to anon with check (true);
--   create policy "demo update" on public.decisions for update to anon using (true);
