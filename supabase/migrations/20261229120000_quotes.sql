-- בונה הצעות מחיר (29.12.2026). רק חורחה (is_admin): המחירון כולל עלויות משרד ואחוזי רווח, ולכן גם הצוות לא רואה אותו.
-- תוכן המחירון נטען ישירות למסד ולא נשמר בריפו, כי הריפו ציבורי.
create table if not exists public.quote_catalog (
  id int primary key default 1 check (id = 1),
  data jsonb not null,
  version int not null default 1,
  updated_at timestamptz not null default now()
);
create table if not exists public.quotes (
  id uuid primary key default gen_random_uuid(),
  project_id uuid references public.projects on delete set null,
  client text not null default '',
  address text not null default '',
  status text not null default 'draft' check (status in ('draft', 'sent', 'approved', 'rejected')),
  total numeric not null default 0,
  data jsonb not null default '{}'::jsonb,
  version int not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists quotes_project on public.quotes (project_id);
alter table public.quote_catalog enable row level security;
alter table public.quotes enable row level security;
drop policy if exists quote_catalog_admin on public.quote_catalog;
create policy quote_catalog_admin on public.quote_catalog for all to authenticated using (public.is_admin()) with check (public.is_admin());
drop policy if exists quotes_admin on public.quotes;
create policy quotes_admin on public.quotes for all to authenticated using (public.is_admin()) with check (public.is_admin());
revoke all on public.quote_catalog, public.quotes from anon;
grant select, insert, update, delete on public.quote_catalog, public.quotes to authenticated;
