-- EZD-3131 (2.5D build spec "Selections and materials > Sources": "An EZ Draft catalog the company maintains, reused
-- across projects"; AC-EZD-3131-1..3; CLAUDE.md rule 4; vault/build/assumptions/EZD-3131.md). material_selection
-- (EZD-3124) also holds the company's selections catalog:
--
-- 1. project_id is nullable: a null project is a row of the company catalog. The (project_id, tenant_id) foreign key
--    is MATCH SIMPLE, so a company row skips it.
-- 2. source_selection_id: null, or the company row a project row was copied from (same company, by the composite
--    foreign key). A company row has no source. Deleting a company row leaves its copies as they are (the source
--    becomes null); the copy never follows later edits of the company row.
-- 3. RLS: every member of the company reads company rows (listed-projects members too). Table policies never read
--    permission rows (EZD-102 D4), so no member writes a company row directly: insert, update and delete policies
--    take project rows only (the EZD-3124 scope rules; Edit model stays the routes' check). Company rows are written
--    only through add_company_selection, update_company_selection and delete_company_selection (security definer,
--    authenticated, behind the API gate), which read the caller's own Edit catalog switch live, as
--    set_catalog_spec_sheet does (AC-EZD-3131-3).
-- 4. Images: a saved or chosen selection gets its own copy of the image, written by the server only:
--      media/<tenant_id>/tenant/selections/<selection_id>/<uuid>.<ext>        a company row's image (Edit catalog)
--      media/<tenant_id>/<project_id>/selections/<selection_id>/<uuid>.<ext>  a project row's image (Edit model,
--                                                                             project in the member's scope)
--    Reads follow storage_media_select: the tenant folder is read by every member of the company, a project folder
--    by members of the project. No update or delete policy: nothing there is replaced, moved or removed by a member.

alter table public.material_selection alter column project_id drop not null;

alter table public.material_selection
  add constraint material_selection_id_tenant_key unique (id, tenant_id);

alter table public.material_selection add column source_selection_id uuid;

alter table public.material_selection
  add constraint material_selection_source_fkey foreign key (source_selection_id, tenant_id)
    references public.material_selection (id, tenant_id) on delete set null (source_selection_id);

alter table public.material_selection
  add constraint material_selection_company_no_source check (project_id is not null or source_selection_id is null);

create index material_selection_company_idx on public.material_selection (tenant_id, created_at)
  where project_id is null;
create index material_selection_source_idx on public.material_selection (source_selection_id)
  where source_selection_id is not null;

comment on column public.material_selection.project_id is
  'Null for a row of the company selections catalog (EZD-3131)';
comment on column public.material_selection.source_selection_id is
  'The company catalog row this project row was copied from, or null (EZD-3131)';

-- The caller's own switch, read live for the caller's membership in the caller's company. Never raises. Called only
-- by the company selection functions and the selection image upload check below, never by a table policy.
create function private.has_own_permission(p_key text)
returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce((
    select exists (
      select 1 from public.user_permission up
      where up.membership_id = nullif(auth.jwt() ->> 'membership_id', '')::uuid
        and up.tenant_id = private.tenant_id()
        and up.permission_key = p_key
        and up.granted)
  ), false);
$$;
revoke all on function private.has_own_permission(text) from public;

drop policy material_selection_select on public.material_selection;
create policy material_selection_select on public.material_selection
  for select to authenticated
  using (
    tenant_id = (select private.tenant_id())
    and (
      project_id is null
      or (select private.all_projects())
      or project_id = any ((select private.listed_project_ids())::uuid[])
    )
  );

drop policy material_selection_insert on public.material_selection;
create policy material_selection_insert on public.material_selection
  for insert to authenticated
  with check (
    tenant_id = (select private.tenant_id())
    and project_id is not null
    and ((select private.all_projects()) or project_id = any ((select private.listed_project_ids())::uuid[]))
  );

drop policy material_selection_update on public.material_selection;
create policy material_selection_update on public.material_selection
  for update to authenticated
  using (
    tenant_id = (select private.tenant_id())
    and project_id is not null
    and ((select private.all_projects()) or project_id = any ((select private.listed_project_ids())::uuid[]))
  )
  with check (
    tenant_id = (select private.tenant_id())
    and project_id is not null
    and ((select private.all_projects()) or project_id = any ((select private.listed_project_ids())::uuid[]))
  );

drop policy material_selection_delete on public.material_selection;
create policy material_selection_delete on public.material_selection
  for delete to authenticated
  using (
    tenant_id = (select private.tenant_id())
    and project_id is not null
    and ((select private.all_projects()) or project_id = any ((select private.listed_project_ids())::uuid[]))
  );

-- The company row writes. Each raises 42501 permission_denied without the caller's own Edit catalog switch and
-- P0002 selection_not_found for a row that is not a company row of the caller's company; the table's checks
-- (material_selection_data_check, 23514) and fixed columns apply as for any row.
create function public.add_company_selection(p_id uuid, p_kind text, p_name text, p_data jsonb)
returns public.material_selection language plpgsql volatile security definer set search_path = '' as $$
declare v_row public.material_selection;
begin
  perform private.require_api_gate();
  if private.tenant_id() is null or not private.has_own_permission('edit_catalog') then
    raise exception 'permission_denied' using errcode = '42501';
  end if;
  insert into public.material_selection (id, tenant_id, project_id, source_selection_id, kind, name, data)
  values (coalesce(p_id, gen_random_uuid()), private.tenant_id(), null, null, p_kind, p_name, p_data)
  returning * into v_row;
  return v_row;
end $$;
revoke all on function public.add_company_selection(uuid, text, text, jsonb) from public, anon, service_role;
grant execute on function public.add_company_selection(uuid, text, text, jsonb) to authenticated;

create function public.update_company_selection(p_id uuid, p_name text, p_data jsonb)
returns public.material_selection language plpgsql volatile security definer set search_path = '' as $$
declare v_row public.material_selection;
begin
  perform private.require_api_gate();
  if private.tenant_id() is null or not private.has_own_permission('edit_catalog') then
    raise exception 'permission_denied' using errcode = '42501';
  end if;
  update public.material_selection m set name = p_name, data = p_data
  where m.id = p_id and m.tenant_id = private.tenant_id() and m.project_id is null
  returning * into v_row;
  if v_row.id is null then
    raise exception 'selection_not_found' using errcode = 'P0002';
  end if;
  return v_row;
end $$;
revoke all on function public.update_company_selection(uuid, text, jsonb) from public, anon, service_role;
grant execute on function public.update_company_selection(uuid, text, jsonb) to authenticated;

create function public.delete_company_selection(p_id uuid)
returns boolean language plpgsql volatile security definer set search_path = '' as $$
declare v_id uuid;
begin
  perform private.require_api_gate();
  if private.tenant_id() is null or not private.has_own_permission('edit_catalog') then
    raise exception 'permission_denied' using errcode = '42501';
  end if;
  delete from public.material_selection m
  where m.id = p_id and m.tenant_id = private.tenant_id() and m.project_id is null
  returning m.id into v_id;
  if v_id is null then
    raise exception 'selection_not_found' using errcode = 'P0002';
  end if;
  return true;
end $$;
revoke all on function public.delete_company_selection(uuid) from public, anon, service_role;
grant execute on function public.delete_company_selection(uuid) to authenticated;

-- The source of a project row is a company row (project_id null) of the same company; the source never changes.
create or replace function private.material_selection_touch()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.id is distinct from old.id or new.tenant_id is distinct from old.tenant_id
    or new.project_id is distinct from old.project_id or new.kind is distinct from old.kind
    or new.created_at is distinct from old.created_at
    or (new.source_selection_id is distinct from old.source_selection_id and new.source_selection_id is not null)
  then
    raise exception 'material_selection_fixed_columns' using errcode = '42501';
  end if;
  new.updated_at := now();
  return new;
end
$$;

create function private.material_selection_source_check()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.source_selection_id is not null and not exists (
    select 1 from public.material_selection s
    where s.id = new.source_selection_id and s.tenant_id = new.tenant_id and s.project_id is null
  ) then
    raise exception 'material_selection_source_not_company' using errcode = '23514';
  end if;
  return new;
end
$$;
revoke all on function private.material_selection_source_check() from public;

create trigger material_selection_source_check
  before insert on public.material_selection
  for each row execute function private.material_selection_source_check();

-- 4. The image folders. The selection id in the path is the row the server is about to make (it picks the id first),
-- so the policy checks the folder, the company, the scope and the caller's own switch.
create function private.selection_image_upload_allowed(p_name text, p_operation text)
returns boolean language plpgsql stable security definer set search_path = '' as $$
declare
  v_tenant uuid; v_parts text[];
  v_uuid constant text := '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';
  v_file constant text := '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(png|jpe?g|webp)';
begin
  v_tenant := private.tenant_id();
  if v_tenant is null or p_name is null or p_operation is distinct from 'storage.object.upload' then
    return false;
  end if;
  v_parts := string_to_array(p_name, '/');
  if v_parts[1] is distinct from v_tenant::text then return false; end if;
  if p_name ~ ('^' || v_uuid || '/tenant/selections/' || v_uuid || '/' || v_file || '$') then
    return private.has_own_permission('edit_catalog');
  end if;
  if p_name ~ ('^' || v_uuid || '/' || v_uuid || '/selections/' || v_uuid || '/' || v_file || '$') then
    return private.can_see_project(v_parts[2]::uuid) and private.has_own_permission('edit_model');
  end if;
  return false;
end $$;
revoke all on function private.selection_image_upload_allowed(text, text) from public;
grant execute on function private.selection_image_upload_allowed(text, text) to authenticated;

create policy storage_media_selection_image_insert on storage.objects for insert to authenticated
  with check (
    bucket_id = 'media'
    and (select private.storage_request_from_server())
    and private.selection_image_upload_allowed(name, current_setting('storage.operation', true))
  );
