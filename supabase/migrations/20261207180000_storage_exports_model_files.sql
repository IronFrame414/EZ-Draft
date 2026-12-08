-- EZD-1014 (08 Exports "3D for EZ Binder | GLB", "iPhone AR | USDZ"; vault/build/assumptions/EZD-1014.md Settled "Which
-- version and where the files go": exports/<tenant_id>/<project_id>/model/<model_version_id>/model.glb and model.usdz;
-- "an exports insert policy accepting only server-signed upload URLs for that prefix (EZD-224 thumbnail pattern)";
-- CLAUDE.md rule 4). The browser writes the two files with upload URLs the server signs
-- (POST /api/projects/[id]/exports/model), and the member's session reads them back to sign the 900 s downloads. Both
-- need a member of the file's company with Export who can see the project, and a saved version of that project.

create function private.model_export_path_allowed(p_name text)
returns boolean language plpgsql stable security definer set search_path = '' as $$
declare v_parts text[]; v_membership uuid;
begin
  if p_name is null or p_name !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/model/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/model\.(glb|usdz)$' then
    return false;
  end if;
  v_parts := string_to_array(p_name, '/');
  if private.tenant_id() is null or v_parts[1] is distinct from private.tenant_id()::text then return false; end if;
  v_membership := nullif(auth.jwt() ->> 'membership_id', '')::uuid;
  if v_membership is null or not exists (select 1 from public.user_permission up
      where up.membership_id = v_membership and up.tenant_id = private.tenant_id()
        and up.permission_key = 'export' and up.granted) then
    return false;
  end if;
  if not private.can_see_project(v_parts[2]::uuid) then return false; end if;
  return exists (select 1 from public.model_version v
    where v.id = v_parts[4]::uuid and v.project_id = v_parts[2]::uuid and v.tenant_id = private.tenant_id());
end $$;
revoke all on function private.model_export_path_allowed(text) from public;
grant execute on function private.model_export_path_allowed(text) to authenticated;

create policy storage_exports_model_insert on storage.objects for insert to authenticated
  with check (
    bucket_id = 'exports'
    and (select private.storage_request_from_server())
    and current_setting('storage.operation', true) = 'storage.object.sign_upload_url'
    and private.model_export_path_allowed(name)
  );

create policy storage_exports_model_select on storage.objects for select to authenticated
  using (
    bucket_id = 'exports'
    and (storage.foldername(name))[1] = (select private.tenant_id())::text
    and (storage.foldername(name))[3] = 'model'
    and private.model_export_path_allowed(name)
  );
