-- EZD-801 (S10 Data shown; 03c detail; 03b rule 3; 13b R3; Q-0773; vault/build/assumptions/EZD-801.md Settled "Where
-- details live"; AC-EZD-801-1):
-- 1. A project detail is a model object (type detail), saved, versioned, frozen and reverted with the model
--    (packages/geometry/src/schema/detail.ts). Like a sheet set it belongs to the whole project, so the level check
--    lets a detail row through without a level. Copied from 20261121183700 with that one change.
-- 2. public.detail: the company detail library (S10 Tab: Library; Save to company library needs Edit catalog). It is
--    its own table because library_item backs every Settings > Libraries tab except Details. data holds a detail in
--    the shape the geometry schema checks on write (the routes parse it before any insert). Library rows are not
--    versioned. The library starts empty (Q-0773). Every member reads their own company's rows; there is no member
--    write policy yet: EZD-814 adds Save to company library, behind Edit catalog.

-- 1. The level check.
create or replace function private.model_object_level_check()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row public.model_object;
  v_level text;
  v_blocker uuid;
begin
  -- The row as it stands at commit, not as this event left it.
  select o.* into v_row from public.model_object o
  where o.project_id = new.project_id and o.object_id = new.object_id;
  if not found then
    return null;
  end if;

  -- (a) a live row that is not a floor, a sheet set, a design option or a detail names a live floor of the project;
  -- a missing or non-uuid level names none.
  if not v_row.deleted and v_row.type not in ('floor', 'sheet_set', 'design_option', 'detail') then
    v_level := v_row.data ->> 'level';
    if coalesce(v_level !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$', true) then
      raise exception using errcode = '23503', message = 'level_not_found', detail = v_row.object_id::text;
    end if;
    if not exists (
      select 1 from public.model_object f
      where f.project_id = v_row.project_id
        and f.object_id = v_level::uuid
        and f.type = 'floor'
        and not f.deleted
    ) then
      raise exception using errcode = '23503', message = 'level_not_found', detail = v_row.object_id::text;
    end if;
  end if;

  -- (b) a floor deleted or retyped while a live non-floor row still names it: the lowest such id.
  if tg_op = 'UPDATE' and old.type = 'floor' and (v_row.deleted or v_row.type <> 'floor') then
    select o.object_id into v_blocker from public.model_object o
    where o.project_id = v_row.project_id
      and not o.deleted
      and o.type <> 'floor'
      and lower(o.data ->> 'level') = v_row.object_id::text
    order by o.object_id
    limit 1;
    if found then
      raise exception using errcode = '23503', message = 'level_not_found', detail = v_blocker::text;
    end if;
  end if;

  return null;
end
$$;

-- 2. The company detail library.
create table public.detail (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenant (id) on delete cascade,
  title text not null check (length(btrim(title)) > 0 and length(title) <= 120),
  scale text not null check (scale in ('3/4', '1', '1-1/2', '3', '6', 'full', 'nts')),
  data jsonb not null check (jsonb_typeof(data) = 'object'),
  created_by uuid references public.app_user (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index detail_tenant_title_idx on public.detail (tenant_id, lower(title), id);
alter table public.detail enable row level security;
create trigger detail_set_updated_at before update on public.detail
  for each row execute function public.set_updated_at();
-- EZD-006 policy template: every member of the company reads its library (S10 Tab: Library).
create policy detail_select on public.detail for select to authenticated
  using (tenant_id = (select private.tenant_id()));
create policy detail_api_gate on public.detail as restrictive for all to authenticated
  using ((select private.require_api_gate())) with check ((select private.require_api_gate()));
-- The standard grant (EZD-006 Step 6); with no insert, update or delete policy RLS refuses every member write.
grant select, insert, update, delete on public.detail to authenticated;
grant select, insert, update, delete on public.detail to service_role;
comment on table public.detail is 'Data model entity: detail, the company detail library (03c; EZD-801)';
