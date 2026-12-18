-- טופס "צור קשר" באתר: כל פנייה נכנסת כליד ל"על הפרק" בפורטל (18.12.2026).
-- האתר לא מחובר לחשבון, לכן הוא לא כותב לטבלה ישירות אלא קורא לפונקציה הזאת בלבד.
alter table public.leads add column if not exists source text;          -- 'site' = הגיע מטופס האתר
alter table public.leads add column if not exists seen_at timestamptz;  -- מתי מישהו מהצוות פתח את הפנייה

create or replace function public.submit_site_lead(p_name text, p_phone text, p_msg text default null, p_page text default null)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_name  text := left(btrim(coalesce(p_name, '')), 80);
  v_phone text := left(btrim(coalesce(p_phone, '')), 30);
  v_msg   text := nullif(left(btrim(coalesce(p_msg, '')), 2000), '');
  v_page  text := nullif(left(btrim(coalesce(p_page, '')), 200), '');
  v_digits text := regexp_replace(v_phone, '\D', '', 'g');
begin
  if v_name = '' or length(v_digits) < 9 or length(v_digits) > 15 then
    raise exception 'invalid' using errcode = '22023';
  end if;
  -- אותו טלפון בעשר הדקות האחרונות: כבר קיבלנו (לחיצה כפולה וכדומה)
  if exists (select 1 from public.leads where source = 'site'
             and regexp_replace(coalesce(phone, ''), '\D', '', 'g') = v_digits
             and created_at > now() - interval '10 minutes') then
    return true;
  end if;
  -- הגנה מהצפה
  if (select count(*) from public.leads where source = 'site' and created_at > now() - interval '1 hour') >= 30 then
    raise exception 'busy' using errcode = '54000';
  end if;
  insert into public.leads (client, phone, status, notes, source, created_by)
  values (v_name, v_phone, 'lead',
          concat_ws(E'\n', v_msg, case when v_page is not null then 'נשלח מהאתר: ' || v_page end),
          'site', 'טופס האתר');
  return true;
end $$;

revoke all on function public.submit_site_lead(text, text, text, text) from public;
grant execute on function public.submit_site_lead(text, text, text, text) to anon, authenticated;
