-- EZD-2164 (security audit 2026-12-17 N4, vault/plans/audit-security-2026-12-17.md; AC-EZD-2164-1..3; 03b: every
-- table, and every stored file, follows the row's own scope). A catalog item's files (spec sheet PDF, thumbnail,
-- texture; EZD-2117) sit in the company-level folder media/<tenant_id>/tenant/catalog/items/<catalog_item_id>/, and
-- storage_media_select lets every member of the company read anything under <tenant_id>/tenant/. A member whose
-- project list leaves out a project could therefore read, list and download the files of an item saved to that
-- project by calling Storage with their own session, though catalog_item_select hides the item row from them.
--
-- A restrictive select policy narrows that one folder to the scope of the item row itself (catalog_item_select,
-- 20261118120000): the caller's company and, for an item saved to one project, that project in the caller's scope.
-- Company-wide items (project_id null) keep the company read. Every other object is untouched: the policy passes
-- anything outside media/<uuid>/tenant/catalog/items/. A folder there with no item row of the caller's company is
-- refused (nothing but an item's own files is ever written there, storage_media_catalog_file_insert).

create function private.catalog_item_file_readable(p_name text)
returns boolean language plpgsql stable security definer set search_path = '' as $$
declare
  v_tenant uuid; v_parts text[]; v_project uuid; v_found boolean;
  v_uuid constant text := '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$';
begin
  v_tenant := private.tenant_id();
  if v_tenant is null or p_name is null then return false; end if;
  v_parts := string_to_array(p_name, '/');
  if v_parts[1] is distinct from v_tenant::text then return false; end if;
  if v_parts[5] is null or v_parts[5] !~ v_uuid then return false; end if;
  select true, c.project_id into v_found, v_project
  from public.catalog_item c
  where c.id = v_parts[5]::uuid and c.tenant_id = v_tenant;
  if v_found is null then return false; end if;
  return v_project is null or private.can_see_project(v_project);
end $$;
revoke all on function private.catalog_item_file_readable(text) from public;
grant execute on function private.catalog_item_file_readable(text) to authenticated;

create policy storage_media_catalog_file_scope on storage.objects as restrictive for select to authenticated
  using (
    bucket_id is distinct from 'media'
    or name !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/tenant/catalog/items/'
    or private.catalog_item_file_readable(name)
  );
