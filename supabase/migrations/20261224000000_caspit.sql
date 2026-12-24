-- Caspit (כספית בענן) → the portal (24.12.2026).
-- Every hour the "caspit" edge function fetches new documents of each linked Caspit customer (tax invoice, receipt,
-- invoice-receipt, work order), saves the PDF in the project's documents and puts a bell notification for the family.
-- The Caspit login (user, password, osek number) is typed by Jorge in the Back Office and kept only in Vault:
-- no browser can read it back. Only the edge function (service role) reads it.

-- Which Caspit customer is which project. Read by Jorge; written by the edge function (linking also records a baseline).
create table if not exists public.caspit_links (
  project_id uuid primary key references public.projects on delete cascade,
  customer_id text not null,
  customer_name text,
  linked_at timestamptz not null default now(),
  linked_by uuid
);

-- Every Caspit document the portal has seen. imported = false: it existed before the link (the baseline), so it was skipped.
create table if not exists public.caspit_docs (
  document_id text primary key,
  project_id uuid references public.projects on delete cascade,
  trx_type int,
  number text,
  doc_date date,
  total numeric,
  imported boolean not null default false,
  path text,
  created_at timestamptz not null default now()
);
create index if not exists caspit_docs_project on public.caspit_docs (project_id, created_at desc);

-- One row: connection status for the Back Office screen (never the password).
create table if not exists public.caspit_state (
  id int primary key default 1 check (id = 1),
  caspit_user text,
  osek text,
  connected_at timestamptz,
  last_sync_at timestamptz,
  last_error text,
  last_imported int
);
insert into public.caspit_state (id) values (1) on conflict (id) do nothing;

alter table public.caspit_links enable row level security;
alter table public.caspit_docs enable row level security;
alter table public.caspit_state enable row level security;
create policy caspit_links_admin_read on public.caspit_links for select using (public.is_admin());
create policy caspit_docs_admin_read on public.caspit_docs for select using (public.is_admin());
create policy caspit_state_admin_read on public.caspit_state for select using (public.is_admin());

-- ---------- for the edge function only (service role) ----------
create or replace function public.caspit_set_secret(secret_name text, secret_value text) returns void
language plpgsql security definer set search_path = public as $$
declare sid uuid;
begin
  select id into sid from vault.secrets where name = secret_name;
  if sid is null then perform vault.create_secret(secret_value, secret_name);
  else perform vault.update_secret(sid, secret_value); end if;
end $$;

create or replace function public.caspit_get_secret(secret_name text) returns text
language sql stable security definer set search_path = public as $$
  select decrypted_secret from vault.decrypted_secrets where name = secret_name;
$$;

-- Adds one imported document to the project, atomically: record, document, bell notification, activity log.
-- Returns false if this Caspit document was already recorded.
create or replace function public.caspit_add_doc(pid uuid, rec jsonb, doc jsonb, note jsonb, log jsonb) returns boolean
language plpgsql security definer set search_path = public as $$
begin
  insert into caspit_docs (document_id, project_id, trx_type, number, doc_date, total, imported, path)
  values (rec ->> 'document_id', pid, (rec ->> 'trx_type')::int, rec ->> 'number', (rec ->> 'doc_date')::date, (rec ->> 'total')::numeric, true, rec ->> 'path')
  on conflict (document_id) do nothing;
  if not found then return false; end if;
  update projects set
    data = jsonb_set(jsonb_set(jsonb_set(data,
      '{documents}', jsonb_build_array(doc) || coalesce(data -> 'documents', '[]'::jsonb)),
      '{notifications}', jsonb_build_array(note) || coalesce(data -> 'notifications', '[]'::jsonb)),
      '{audit}', jsonb_build_array(log) || coalesce(data -> 'audit', '[]'::jsonb)),
    version = version + 1,
    updated_at = now()
  where id = pid;
  insert into audit_log (project_id, actor, actor_email, action, detail)
  values (pid, null, 'caspit', 'caspit_import', jsonb_build_object('title', doc ->> 'title', 'number', rec ->> 'number'));
  return true;
end $$;

revoke execute on function public.caspit_set_secret(text, text) from public, anon, authenticated;
revoke execute on function public.caspit_get_secret(text) from public, anon, authenticated;
revoke execute on function public.caspit_add_doc(uuid, jsonb, jsonb, jsonb, jsonb) from public, anon, authenticated;
grant execute on function public.caspit_set_secret(text, text) to service_role;
grant execute on function public.caspit_get_secret(text) to service_role;
grant execute on function public.caspit_add_doc(uuid, jsonb, jsonb, jsonb, jsonb) to service_role;

-- ---------- hourly run ----------
-- Its own secret (not run_function's cron_secret, which would also wake the undeployed weekly/reminders jobs).
do $$ begin
  if not exists (select 1 from vault.secrets where name = 'caspit_cron_secret') then
    perform vault.create_secret(encode(extensions.gen_random_bytes(32), 'hex'), 'caspit_cron_secret');
  end if;
end $$;

create or replace function public.run_caspit_sync() returns void
language plpgsql security definer set search_path = public as $$
declare secret text;
begin
  select decrypted_secret into secret from vault.decrypted_secrets where name = 'caspit_cron_secret';
  if secret is null then return; end if;
  perform net.http_post(
    url := 'https://yomliylemvynbjpowbkw.supabase.co/functions/v1/caspit',
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-cron-secret', secret),
    body := '{"action":"sync"}'::jsonb,
    timeout_milliseconds := 120000);
end $$;
revoke execute on function public.run_caspit_sync() from public, anon, authenticated;

select cron.schedule('casa-caspit', '7 * * * *', 'select public.run_caspit_sync()');
