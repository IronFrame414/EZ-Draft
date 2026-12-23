-- EZD-3124 (2.5D build spec "Selections and materials > Selection types"; AC-EZD-3124-1..3; CLAUDE.md rule 4;
-- vault/build/assumptions/EZD-3124.md). The name `selection` is taken by the client's offer choices
-- (20261129120000_selection.sql), so the typed material selections are public.material_selection.
--
-- 1. One row is one selection of a project (project_id is not null in this ticket): kind, name and the kind's stored
--    values in `data` (camelCase keys, as the API sends them), checked per kind by material_selection_data_check:
--      color          { brand, code, hex, sheen }                                  hex is "#" and six hex digits
--      product_image  { imagePath, width, height, productName, link }              width, height > 0
--      tile_plank     { imagePath, width, length, pattern, groutWidth, groutColor } pattern stack, offset,
--                                                                                   herringbone or diagonal;
--                                                                                   groutWidth >= 0
--      stone_slab     { imagePath, width, height, vein }                           vein horizontal or vertical
--    Sizes are decimal inches. Keys outside a kind's list are refused, so no cost or price can ride in `data`; the
--    table has no cost, price or supplier-cost column. Every key is present; text keys may be null; an image path,
--    when set, sits under the row's own company folder (`<tenant_id>/`); the upload comes with EZD-3127.
-- 2. RLS: the EZD-006 template (tenant from the claim, then project scope) and the API gate, as catalog_item and
--    camera_view. Members get insert, update and delete policies on the same scope; Edit model for writes is the
--    routes' check (EZD-102 D4, as camera_view).
-- 3. id, tenant, project, kind and created_at never change; updated_at follows every update.

create table public.material_selection (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenant (id) on delete cascade,
  project_id uuid not null,
  kind text not null check (kind in ('color', 'product_image', 'tile_plank', 'stone_slab')),
  name text not null check (char_length(name) between 1 and 120 and name = btrim(name)),
  data jsonb not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (project_id, tenant_id) references public.project (id, tenant_id) on delete cascade,
  -- Each CASE tests the JSON type before any cast, so a wrong type is a check refusal (23514), never a cast error.
  constraint material_selection_data_check check (
    jsonb_typeof(data) = 'object'
    and case kind
      when 'color' then
        (data - array['brand', 'code', 'hex', 'sheen']) = '{}'::jsonb
        and case jsonb_typeof(data -> 'brand')
          when 'null' then true
          when 'string' then char_length(data ->> 'brand') between 1 and 120 and data ->> 'brand' = btrim(data ->> 'brand')
          else false end
        and case jsonb_typeof(data -> 'code')
          when 'null' then true
          when 'string' then char_length(data ->> 'code') between 1 and 120 and data ->> 'code' = btrim(data ->> 'code')
          else false end
        and case jsonb_typeof(data -> 'hex')
          when 'string' then (data ->> 'hex') ~ '^#[0-9A-Fa-f]{6}$'
          else false end
        and case jsonb_typeof(data -> 'sheen')
          when 'null' then true
          when 'string' then (data ->> 'sheen') in ('flat', 'matte', 'eggshell', 'satin', 'semi_gloss', 'gloss')
          else false end
      when 'product_image' then
        (data - array['imagePath', 'width', 'height', 'productName', 'link']) = '{}'::jsonb
        and case jsonb_typeof(data -> 'imagePath')
          when 'null' then true
          when 'string' then char_length(data ->> 'imagePath') <= 1024
            and starts_with(data ->> 'imagePath', tenant_id::text || '/')
            and strpos(data ->> 'imagePath', '..') = 0
          else false end
        and case when jsonb_typeof(data -> 'width') = 'number' then (data ->> 'width')::numeric > 0 else false end
        and case when jsonb_typeof(data -> 'height') = 'number' then (data ->> 'height')::numeric > 0 else false end
        and case jsonb_typeof(data -> 'productName')
          when 'null' then true
          when 'string' then char_length(data ->> 'productName') between 1 and 200
            and data ->> 'productName' = btrim(data ->> 'productName')
          else false end
        and case jsonb_typeof(data -> 'link')
          when 'null' then true
          when 'string' then char_length(data ->> 'link') <= 2048 and (data ->> 'link') ~ '^https?://[^[:space:]]+$'
          else false end
      when 'tile_plank' then
        (data - array['imagePath', 'width', 'length', 'pattern', 'groutWidth', 'groutColor']) = '{}'::jsonb
        and case jsonb_typeof(data -> 'imagePath')
          when 'null' then true
          when 'string' then char_length(data ->> 'imagePath') <= 1024
            and starts_with(data ->> 'imagePath', tenant_id::text || '/')
            and strpos(data ->> 'imagePath', '..') = 0
          else false end
        and case when jsonb_typeof(data -> 'width') = 'number' then (data ->> 'width')::numeric > 0 else false end
        and case when jsonb_typeof(data -> 'length') = 'number' then (data ->> 'length')::numeric > 0 else false end
        and case jsonb_typeof(data -> 'pattern')
          when 'string' then (data ->> 'pattern') in ('stack', 'offset', 'herringbone', 'diagonal')
          else false end
        and case when jsonb_typeof(data -> 'groutWidth') = 'number' then (data ->> 'groutWidth')::numeric >= 0
          else false end
        and case jsonb_typeof(data -> 'groutColor')
          when 'string' then (data ->> 'groutColor') ~ '^#[0-9A-Fa-f]{6}$'
          else false end
      when 'stone_slab' then
        (data - array['imagePath', 'width', 'height', 'vein']) = '{}'::jsonb
        and case jsonb_typeof(data -> 'imagePath')
          when 'null' then true
          when 'string' then char_length(data ->> 'imagePath') <= 1024
            and starts_with(data ->> 'imagePath', tenant_id::text || '/')
            and strpos(data ->> 'imagePath', '..') = 0
          else false end
        and case when jsonb_typeof(data -> 'width') = 'number' then (data ->> 'width')::numeric > 0 else false end
        and case when jsonb_typeof(data -> 'height') = 'number' then (data ->> 'height')::numeric > 0 else false end
        and case jsonb_typeof(data -> 'vein')
          when 'string' then (data ->> 'vein') in ('horizontal', 'vertical')
          else false end
      else false
    end
  )
);

create index material_selection_tenant_id_idx on public.material_selection (tenant_id);
create index material_selection_project_id_idx on public.material_selection (project_id, created_at);

alter table public.material_selection enable row level security;

create policy material_selection_select on public.material_selection
  for select to authenticated
  using (
    tenant_id = (select private.tenant_id())
    and ((select private.all_projects()) or project_id = any ((select private.listed_project_ids())::uuid[]))
  );

create policy material_selection_insert on public.material_selection
  for insert to authenticated
  with check (
    tenant_id = (select private.tenant_id())
    and ((select private.all_projects()) or project_id = any ((select private.listed_project_ids())::uuid[]))
  );

create policy material_selection_update on public.material_selection
  for update to authenticated
  using (
    tenant_id = (select private.tenant_id())
    and ((select private.all_projects()) or project_id = any ((select private.listed_project_ids())::uuid[]))
  )
  with check (
    tenant_id = (select private.tenant_id())
    and ((select private.all_projects()) or project_id = any ((select private.listed_project_ids())::uuid[]))
  );

create policy material_selection_delete on public.material_selection
  for delete to authenticated
  using (
    tenant_id = (select private.tenant_id())
    and ((select private.all_projects()) or project_id = any ((select private.listed_project_ids())::uuid[]))
  );

create policy material_selection_api_gate on public.material_selection as restrictive for all to authenticated
  using ((select private.require_api_gate())) with check ((select private.require_api_gate()));

grant select, insert, update, delete on public.material_selection to authenticated;
grant select, insert, update, delete on public.material_selection to service_role;

comment on table public.material_selection is
  'Data model entity: material_selection (2.5D build spec "Selection types"; EZD-3124)';

create function private.material_selection_touch()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.id is distinct from old.id or new.tenant_id is distinct from old.tenant_id
    or new.project_id is distinct from old.project_id or new.kind is distinct from old.kind
    or new.created_at is distinct from old.created_at
  then
    raise exception 'material_selection_fixed_columns' using errcode = '42501';
  end if;
  new.updated_at := now();
  return new;
end
$$;
revoke all on function private.material_selection_touch() from public;

create trigger material_selection_touch
  before update on public.material_selection
  for each row execute function private.material_selection_touch();
