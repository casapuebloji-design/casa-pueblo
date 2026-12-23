-- "מסמכי המשרד": the office's templates (contracts, quotes, bills of quantities, letters).
-- Not tied to a project. Admin only (Jorge), both the rows and the files.
-- Files live in the private "files" bucket under office/internal/..., which can_read_file()
-- already limits to is_admin() (second folder = 'internal').
-- Versions: rows of one document share group_id; the current one has superseded_at null.

create table if not exists public.office_docs (
  id uuid primary key default gen_random_uuid(),
  group_id uuid not null default gen_random_uuid(),
  cat text not null,
  title text not null,
  ext text not null default '',
  size bigint,
  path text not null,
  note text,
  superseded_at timestamptz,
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now()
);

create index if not exists office_docs_group_idx on public.office_docs (group_id, created_at desc);

alter table public.office_docs enable row level security;

create policy office_docs_admin on public.office_docs
  for all using (public.is_admin()) with check (public.is_admin());

-- 23.12: auto-fill. The {tags} found in a Word template, read in the browser at upload time.
alter table public.office_docs add column if not exists fields text[];
