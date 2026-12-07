-- The team can add categories in every list, not only in documents: plans, photo stages, budget categories,
-- spaces and trades. One shared table for all projects; "kind" says which list a name belongs to.
alter table public.doc_categories add column if not exists kind text not null default 'doc'
  check (kind in ('doc', 'plan', 'photo', 'budget', 'space', 'pro'));
alter table public.doc_categories drop constraint if exists doc_categories_pkey;
alter table public.doc_categories add primary key (kind, name);
comment on table public.doc_categories is 'Categories the team added, shared by all projects. kind: doc / plan / photo / budget / space / pro. The fixed lists are in js/data.js and js/client.js.';
