-- גישה לתמונות ולסרטונים בלבד (29.12.2026): מי שברשימה רואה את יומן התמונות של כל הפרויקטים הפעילים, ותו לא.
-- אין לו גישה לטבלת projects (תשלומים, מסמכים וכו'): הוא מקבל רק את media_feed(), וקורא רק קבצים שמופיעים ביומן.
create table if not exists public.media_emails (
  email text primary key check (email = lower(email)),
  name text,
  added_at timestamptz not null default now()
);
alter table public.media_emails enable row level security;
drop policy if exists media_emails_admin on public.media_emails;
create policy media_emails_admin on public.media_emails for all to authenticated
  using (public.is_admin()) with check (public.is_admin());
revoke all on public.media_emails from anon;
grant select, insert, update, delete on public.media_emails to authenticated;

create or replace function public.is_media() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from profiles p join media_emails m on m.email = p.email where p.id = auth.uid());
$$;

create or replace function public.media_feed() returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if not is_media() then raise exception 'not allowed'; end if;
  return (
    select coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'name', p.name, 'updates', (
      select coalesce(jsonb_agg(jsonb_build_object('id', u->'id', 'title', u->'title', 'date', u->'date',
        'stage', u->'stage', 'stages', u->'stages', 'photos', u->'photos') order by u->>'date' desc), '[]'::jsonb)
      from jsonb_array_elements(case when jsonb_typeof(p.data->'updates') = 'array' then p.data->'updates' else '[]'::jsonb end) u
      where jsonb_typeof(u->'photos') = 'array' and jsonb_array_length(u->'photos') > 0
    )) order by p.updated_at desc), '[]'::jsonb)
    from projects p where not p.archived);
end $$;

-- קובץ מותר רק אם הוא מופיע ביומן התמונות של הפרויקט שבתיקייה שלו.
create or replace function public.can_read_media(path text) returns boolean
language plpgsql stable security definer set search_path = public as $$
declare f text := split_part(path, '/', 1);
begin
  if not is_media() or split_part(path, '/', 2) = 'internal'
     or f !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then return false; end if;
  return exists (select 1 from projects p where p.id = f::uuid and not p.archived
    and p.data->'updates' @> jsonb_build_array(jsonb_build_object('photos', jsonb_build_array('f:' || path))));
end $$;

revoke execute on function public.is_media() from public, anon;
revoke execute on function public.media_feed() from public, anon;
revoke execute on function public.can_read_media(text) from public, anon;
grant execute on function public.is_media() to authenticated;
grant execute on function public.media_feed() to authenticated;
grant execute on function public.can_read_media(text) to authenticated;

-- קריאה בלבד. אין העלאה, עדכון או מחיקה.
drop policy if exists files_media_read on storage.objects;
create policy files_media_read on storage.objects for select to authenticated
  using (bucket_id = 'files' and public.can_read_media(name));
