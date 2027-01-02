-- EZD-2232 (security audit 2027-01-02 N7, vault/plans/audit-security-2027-01-02.md; AC-EZD-2232-1, -2;
-- vault/build/assumptions/EZD-2232.md): a selection's picture must come from its own folder, the one the server
-- writes it to (app/src/server/selections/company-selections.ts, projectImageFolder and companyImageFolder):
--   <tenant_id>/<project_id>/selections/<id>/<file>   a project row
--   <tenant_id>/tenant/selections/<id>/<file>         a company row (project_id null)
-- where <file> is one plain name (letters, digits, dot, dash, underscore; not starting with a dot). Before, only the
-- company folder was checked, so a member could name another project's media file and a client send would sign it.
--
-- 1. Stored rows whose imagePath is outside their own folder keep every other value; their imagePath becomes null
--    (the selection shows no picture). No row is deleted and no file is touched. The count is raised as a notice.
-- 2. material_selection_image_folder_check: a new check of the row's own id, company and project; the old
--    material_selection_data_check (kind keys, company prefix, no '..') is unchanged.
-- 3. Backstop for sends already made: client_surfaces answers a frozen thumbPath only when it is in the frozen
--    selection's own folder of the send's project, and client_surface_image_readable lets the signed-out server sign
--    only such a path. Bodies as in 20261225200001_client_surfaces.sql with that one narrower test each.
-- No table, policy or grant is added; RLS is unchanged (CLAUDE.md rule 4: nothing new to isolate).

-- 1. Stored rows
do $$
declare
  v_count integer;
begin
  update public.material_selection ms
  set data = jsonb_set(ms.data, '{imagePath}', 'null'::jsonb)
  where jsonb_typeof(ms.data -> 'imagePath') = 'string'
    and not (
      starts_with(ms.data ->> 'imagePath',
        ms.tenant_id::text || '/' || coalesce(ms.project_id::text, 'tenant') || '/selections/' || ms.id::text || '/')
      and substr(ms.data ->> 'imagePath',
        char_length(ms.tenant_id::text || '/' || coalesce(ms.project_id::text, 'tenant') || '/selections/'
          || ms.id::text || '/') + 1) ~ '^[A-Za-z0-9_-][A-Za-z0-9._-]*$');
  get diagnostics v_count = row_count;
  raise notice 'EZD-2232: % selection image path(s) outside their own folder cleared (files kept)', v_count;
end
$$;

-- 2. The table check
alter table public.material_selection add
  constraint material_selection_image_folder_check check (
    coalesce(jsonb_typeof(data -> 'imagePath'), 'null') <> 'string'
    or (
      starts_with(data ->> 'imagePath',
        tenant_id::text || '/' || coalesce(project_id::text, 'tenant') || '/selections/' || id::text || '/')
      and substr(data ->> 'imagePath',
        char_length(tenant_id::text || '/' || coalesce(project_id::text, 'tenant') || '/selections/' || id::text
          || '/') + 1) ~ '^[A-Za-z0-9_-][A-Za-z0-9._-]*$'
    )
  );

-- 3. The client page
create or replace function public.client_surfaces(p_token_hash text)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_row public.sent_package;
begin
  perform private.require_api_gate();
  v_row := private.live_client_send(p_token_hash);
  if v_row.id is null then
    return null;
  end if;
  if not exists (select 1 from public.project p where p.id = v_row.project_id and p.tenant_id = v_row.tenant_id) then
    return null;
  end if;

  return jsonb_build_object('surfaces', coalesce((
    select jsonb_agg(jsonb_build_object(
        'objectId', e.value ->> 'objectId',
        'slotKey', e.value ->> 'slotKey',
        'room', e.value -> 'room',
        'label', e.value ->> 'label',
        'name', e.value ->> 'name',
        'kind', e.value ->> 'kind',
        'swatch', e.value -> 'swatch',
        -- EZD-2232: only a path in the frozen selection's own folder of the send's project (and so of its company).
        'thumbPath', case when jsonb_typeof(e.value -> 'thumbPath') = 'string'
          and (e.value ->> 'selectionId') ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
          and starts_with(e.value ->> 'thumbPath', v_row.tenant_id::text || '/' || v_row.project_id::text
            || '/selections/' || (e.value ->> 'selectionId') || '/')
          and substr(e.value ->> 'thumbPath', char_length(v_row.tenant_id::text || '/' || v_row.project_id::text
            || '/selections/' || (e.value ->> 'selectionId') || '/') + 1) ~ '^[A-Za-z0-9_-][A-Za-z0-9._-]*$'
          then e.value -> 'thumbPath'
          else 'null'::jsonb end,
        'approvedAt', (
          select a.approved_at from public.surface_approval a
          where a.sent_package_id = v_row.id and a.tenant_id = v_row.tenant_id
            and a.object_id::text = lower(e.value ->> 'objectId') and a.slot_key = e.value ->> 'slotKey'))
      order by e.ordinality)
    from jsonb_array_elements(case when jsonb_typeof(v_row.shared -> 'surfaces') = 'array'
      then v_row.shared -> 'surfaces' else '[]'::jsonb end) with ordinality e), '[]'::jsonb));
end
$$;

revoke all on function public.client_surfaces(text) from public, anon, authenticated, service_role;
grant execute on function public.client_surfaces(text) to anon;

create or replace function public.client_surface_image_readable(p_name text)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  -- Guards a direct API call (B9); inside a Storage request it passes, and the next line checks the header there.
  perform private.require_api_gate();
  return private.storage_request_from_server()
    and p_name is not null
    and strpos(p_name, '..') = 0
    and array_length(storage.foldername(p_name), 1) >= 2
    and exists (
      select 1 from public.sent_package s,
        jsonb_array_elements(case when jsonb_typeof(s.shared -> 'surfaces') = 'array'
          then s.shared -> 'surfaces' else '[]'::jsonb end) e
      where s.tenant_id::text = (storage.foldername(p_name))[1]
        and s.kind = 'client'
        and s.revoked_at is null
        and s.expires_at > now()
        and private.billing_mode(s.tenant_id) <> 'locked'
        and jsonb_typeof(e -> 'thumbPath') = 'string'
        and e ->> 'thumbPath' = p_name
        -- EZD-2232: the path is in the frozen selection's own folder of the send's project.
        and (e ->> 'selectionId') ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
        and starts_with(p_name, s.tenant_id::text || '/' || s.project_id::text || '/selections/'
          || (e ->> 'selectionId') || '/')
        and substr(p_name, char_length(s.tenant_id::text || '/' || s.project_id::text || '/selections/'
          || (e ->> 'selectionId') || '/') + 1) ~ '^[A-Za-z0-9_-][A-Za-z0-9._-]*$');
end
$$;

revoke all on function public.client_surface_image_readable(text) from public, anon, authenticated, service_role;
grant execute on function public.client_surface_image_readable(text) to anon;
