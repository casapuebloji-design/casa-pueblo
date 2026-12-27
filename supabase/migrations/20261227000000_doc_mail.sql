-- Email to the family for every new Casa Pueblo invoice, receipt or work order (Jorge, 27.12.2026).
-- The same documents that already ring the bell: an invoice (cat "חשבוניות קאסה פואבלו"), a work order (cat "הזמנת עבודה…")
-- added by the team, and anything imported from Caspit. Manual uploads and Caspit imports both end up in projects.data,
-- so one trigger on projects queues them, and the "doc-mail" edge function sends them through Resend with the PDF attached.
-- Recipients: the project's invites (the family members Jorge invited). Bcc to Jorge. Sender ji@casa-pueblo.co.il.
-- Nothing is sent until Jorge saves a Resend key and turns sending on (Back Office → מיילים ללקוחות);
-- documents queued before that are skipped, so turning it on never sends old documents.

create table if not exists doc_mails (
  id bigserial primary key,
  project_id uuid not null references projects(id) on delete cascade,
  doc_id text not null,
  doc jsonb not null,
  created_at timestamptz not null default now(),
  status text not null default 'pending',   -- pending | sending | sent | failed | skipped
  attempts int not null default 0,
  recipients text[],
  resend_id text,
  error text,
  sent_at timestamptz,
  unique (project_id, doc_id)
);
alter table doc_mails enable row level security;
create policy doc_mails_admin_read on doc_mails for select using (is_admin());

create table if not exists mail_state (
  id int primary key default 1 check (id = 1),
  enabled boolean not null default false,
  enabled_at timestamptz,
  key_set_at timestamptz,
  last_test_at timestamptz,
  last_test_ok boolean,
  last_error text
);
insert into mail_state (id) values (1) on conflict do nothing;
alter table mail_state enable row level security;
create policy mail_state_admin_read on mail_state for select using (is_admin());

-- The edge function's cron secret (random, never leaves the database and the function).
do $$ begin
  if not exists (select 1 from vault.secrets where name = 'mail_cron_secret') then
    perform vault.create_secret(encode(extensions.gen_random_bytes(32), 'hex'), 'mail_cron_secret');
  end if;
end $$;

create or replace function run_doc_mail() returns void language plpgsql security definer set search_path = public as $$
declare secret text;
begin
  if not coalesce((select enabled from mail_state where id = 1), false) then return; end if;
  select decrypted_secret into secret from vault.decrypted_secrets where name = 'mail_cron_secret';
  perform net.http_post(url := 'https://yomliylemvynbjpowbkw.supabase.co/functions/v1/doc-mail',
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-cron-secret', secret),
    body := '{"action":"process"}'::jsonb, timeout_milliseconds := 60000);
end $$;
revoke all on function run_doc_mail() from public, anon, authenticated;

create or replace function queue_doc_mails() returns trigger language plpgsql security definer set search_path = public as $$
declare n int;
begin
  if (new.data -> 'documents') is not distinct from (old.data -> 'documents') then return new; end if;
  -- the team (or the server: Caspit import, auth.uid() is null); a family member's own upload is not mailed back to them
  if auth.uid() is not null and not is_project_staff(new.id) then return new; end if;
  insert into doc_mails (project_id, doc_id, doc)
  select new.id, d ->> 'id', d
  from jsonb_array_elements(coalesce(new.data -> 'documents', '[]')) d
  where d ->> 'id' is not null
    and (d ->> 'cat' = 'חשבוניות קאסה פואבלו' or d ->> 'cat' ~ '^הזמנ(ת|ות) עבודה' or d ? 'caspit')
    and not exists (select 1 from jsonb_array_elements(coalesce(old.data -> 'documents', '[]')) o where o ->> 'id' = d ->> 'id')
  on conflict do nothing;
  get diagnostics n = row_count;
  if n > 0 then perform run_doc_mail(); end if;  -- sent right after the save commits (pg_net)
  return new;
exception when others then
  raise notice 'queue_doc_mails failed: %', sqlerrm;  -- a save never fails because of email
  return new;
end $$;
revoke all on function queue_doc_mails() from public, anon, authenticated;

create or replace trigger projects_doc_mails after update of data on projects
  for each row execute function queue_doc_mails();

-- Safety net: retries failed sends and anything the immediate call missed, every 10 minutes (no-op when off or nothing waits).
create or replace function run_doc_mail_if_waiting() returns void language plpgsql security definer set search_path = public as $$
begin
  if exists (select 1 from doc_mails where status in ('pending', 'failed', 'sending') and attempts < 3
             and created_at > now() - interval '3 days') then perform run_doc_mail(); end if;
end $$;
revoke all on function run_doc_mail_if_waiting() from public, anon, authenticated;
select cron.schedule('casa-doc-mail', '*/10 * * * *', 'select public.run_doc_mail_if_waiting()');
