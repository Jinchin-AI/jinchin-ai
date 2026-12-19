-- Жинчин AI: when a senior changes the 6-digit code, do not keep the old 8-digit code.
-- Run once in Supabase → SQL Editor, after supabase_v2_1 and v2_2. Running it twice is harmless.
-- The website needs no change, and works the same before and after this.
--
-- Why: visitors may not update nat_code (see v2_1), so after "Шийдэх" with another code the row
-- would say chosen_code 090121 and nat_code 61091000. An empty nat_code is correct: nobody has
-- picked the 8-digit code for the new 6-digit code yet.

create or replace function public.clear_old_nat_code() returns trigger
language plpgsql set search_path = '' as $$
begin
  if new.nat_code is not null and left(new.nat_code, 6) <> new.chosen_code then
    new.nat_code := null;
  end if;
  return new;
end $$;

drop trigger if exists decisions_clear_old_nat_code on public.decisions;
create trigger decisions_clear_old_nat_code
  before update of chosen_code on public.decisions
  for each row execute function public.clear_old_nat_code();

-- Check: how many rows still have an 8-digit code of another 6-digit code (0 on 2026-12-19).
select count(*) from public.decisions where nat_code is not null and left(nat_code, 6) <> chosen_code;

-- Rollback: drop trigger decisions_clear_old_nat_code on public.decisions; drop function public.clear_old_nat_code();
