-- EZD-1603 (S09 Add product, Product page URL; vault/build/assumptions/EZD-1603.md Settled "Where the read result
-- goes", "Who sees the pending card"; architecture AI "No dollar cost and no money in job rows"; 13b R2; CLAUDE.md
-- rule 4): the fields an Add product read found, kept out of job.result (every project member reads job rows, and the
-- page price is a company cost).
-- 1. public.catalog_read: one row per ai_read job (unique job_id, so a second run of the job rewrites its own row).
--    mode is link, text or screenshot (S09 Decision 2; text and screenshot are EZD-1604's modes). fields holds the
--    read values, confidence the high / check / guess mark and reason per field; page_cost is the page price, read
--    into Cost (S09 Decision 4), returned only with See company costs (MONEY_FIELDS). thumb_path and texture_path are
--    the found image in the media bucket.
-- 2. RLS: the creator in their own company only (the pending card is theirs alone), within project scope. Select and
--    delete (the card's close removes the row); no member insert or update: the read job writes with the secret key.
create table public.catalog_read (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenant (id) on delete cascade,
  project_id uuid not null,
  created_by uuid not null references public.app_user (id) on delete cascade,
  job_id uuid not null references public.job (id) on delete cascade,
  mode text not null check (mode in ('link', 'text', 'screenshot')),
  source_url text check (source_url is null or length(source_url) <= 2048),
  fields jsonb not null default '{}'::jsonb check (jsonb_typeof(fields) = 'object'),
  confidence jsonb not null default '{}'::jsonb check (jsonb_typeof(confidence) = 'object'),
  thumb_path text check (thumb_path is null or length(thumb_path) <= 1024),
  texture_path text check (texture_path is null or length(texture_path) <= 1024),
  page_cost numeric(12, 2) check (page_cost is null or page_cost >= 0),
  created_at timestamptz not null default now(),
  foreign key (project_id, tenant_id) references public.project (id, tenant_id) on delete cascade,
  constraint catalog_read_job_once unique (job_id)
);

create index catalog_read_tenant_id_idx on public.catalog_read (tenant_id);
create index catalog_read_project_id_idx on public.catalog_read (project_id);
create index catalog_read_created_by_idx on public.catalog_read (created_by);

alter table public.catalog_read enable row level security;

-- EZD-006 policy template (tenant from the claim, then project scope), and only the member who started the read.
create policy catalog_read_select on public.catalog_read
  for select to authenticated
  using (
    tenant_id = (select private.tenant_id())
    and created_by = (select private.app_user_id())
    and ((select private.all_projects()) or project_id = any ((select private.listed_project_ids())::uuid[]))
  );

create policy catalog_read_delete on public.catalog_read
  for delete to authenticated
  using (
    tenant_id = (select private.tenant_id())
    and created_by = (select private.app_user_id())
    and ((select private.all_projects()) or project_id = any ((select private.listed_project_ids())::uuid[]))
  );

create policy catalog_read_api_gate on public.catalog_read as restrictive for all to authenticated
  using ((select private.require_api_gate())) with check ((select private.require_api_gate()));

-- The standard grant (EZD-006 Step 6). No insert or update policy: only the read job writes rows.
grant select, insert, update, delete on public.catalog_read to authenticated;
grant select, insert, update, delete on public.catalog_read to service_role;

comment on table public.catalog_read is 'Data model entity: catalog_read (EZD-1603)';
