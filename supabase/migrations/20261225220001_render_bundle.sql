-- EZD-3137 (2.5D build spec "Rendering pipeline > Flow of one render" step 2: "EZ Draft builds a render job: the model
-- exported as glTF, a materials file (each slot's selection, image and real size)"; AC-EZD-3137-2, -3; CLAUDE.md rule
-- 4; the guide and mask pattern of 20261208100000_render_generate_uploads.sql).
--
-- 1. The browser writes a bundle render's two files to renders/<tenant>/<project>/<render>/bundle/model.glb and
--    bundle/materials.json, only through an upload URL the server signs, only for a render of a project the signer can
--    see that the signer requested, that is still pending with no job (not yet queued), and only while the signer's
--    own Run <tier> renders switch for that render's tier is granted (read live). No update or delete policy: each file
--    is written once. Reads (and so signed download links) stay the scope-only storage_renders_select: the caller's own
--    company's folder, a project in their scope.
-- 2. public.set_render_bundle records on a pending, unqueued render the caller requested that it is a bundle render
--    and where its two files are (render.inputs: renderKind 'bundle', bundle { gltf, materials }), once both files are
--    in storage; the same caller checks as set_render_mask. queue_render then queues it, so the files are always
--    uploaded before the job exists.
-- 3. render.inputs never change (private.render_touch, 20261206220000_render.sql) except for that one write: the
--    trigger lets inputs change only inside set_render_bundle (a transaction-local setting names the render), only on a
--    pending row with no job, and only to the old inputs plus the two bundle keys. Every other fixed column and the
--    status flow are checked exactly as before.
-- 4. A render is never made with the bundle keys (renderKind, bundle) in its inputs: only set_render_bundle writes them,
--    after both files are in its own folder, so no request can name another folder or skip the uploads.

-- 1. The bundle uploads.
create function private.render_bundle_upload_allowed(p_name text)
returns boolean language plpgsql stable security definer set search_path = '' as $$
declare
  v_parts text[];
  v_tenant uuid;
  v_user uuid;
  v_membership uuid;
  v_tier text;
begin
  if p_name is null or p_name !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/bundle/(model\.glb|materials\.json)$' then
    return false;
  end if;
  v_tenant := private.tenant_id();
  v_user := private.app_user_id();
  v_membership := nullif(auth.jwt() ->> 'membership_id', '')::uuid;
  if v_tenant is null or v_user is null or v_membership is null then return false; end if;
  v_parts := string_to_array(p_name, '/');
  if v_parts[1] is distinct from v_tenant::text then return false; end if;
  if not private.can_see_project(v_parts[2]::uuid) then return false; end if;
  select r.tier into v_tier from public.render r
  where r.id = v_parts[3]::uuid
    and r.project_id = v_parts[2]::uuid
    and r.tenant_id = v_tenant
    and r.status = 'pending'
    and r.job_id is null
    and r.created_by = v_user;
  if v_tier is null then return false; end if;
  return exists (
    select 1 from public.user_permission up
    where up.membership_id = v_membership and up.tenant_id = v_tenant
      and up.permission_key = 'run_' || v_tier || '_renders'
      and up.granted
  );
end $$;
revoke all on function private.render_bundle_upload_allowed(text) from public;
grant execute on function private.render_bundle_upload_allowed(text) to authenticated;

create policy storage_renders_bundle_insert on storage.objects for insert to authenticated
  with check (
    bucket_id = 'renders'
    and (select private.storage_request_from_server())
    and current_setting('storage.operation', true) = 'storage.object.sign_upload_url'
    and private.render_bundle_upload_allowed(name)
  );

-- 2. The bundle on the render. Answers { render_id, gltf, materials }.
create function public.set_render_bundle(p_render uuid)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_tenant uuid;
  v_row public.render;
  v_dir text;
  v_gltf text;
  v_materials text;
begin
  perform private.require_api_gate();
  v_tenant := private.tenant_id();
  if v_tenant is null or p_render is null then
    raise exception 'render_not_found' using errcode = 'P0002';
  end if;
  select * into v_row from public.render r where r.id = p_render and r.tenant_id = v_tenant for update;
  if not found or not private.can_see_project(v_row.project_id) then
    raise exception 'render_not_found' using errcode = 'P0002';
  end if;
  perform private.render_caller(v_row.project_id, v_row.tier);
  if v_row.created_by is distinct from private.app_user_id() then
    raise exception 'render_not_found' using errcode = 'P0002';
  end if;
  if v_row.status <> 'pending' or v_row.job_id is not null then
    raise exception 'render_already_queued' using errcode = '22023';
  end if;
  v_dir := v_tenant::text || '/' || v_row.project_id::text || '/' || p_render::text || '/bundle/';
  v_gltf := v_dir || 'model.glb';
  v_materials := v_dir || 'materials.json';
  if not exists (select 1 from storage.objects o where o.bucket_id = 'renders' and o.name = v_gltf)
    or not exists (select 1 from storage.objects o where o.bucket_id = 'renders' and o.name = v_materials) then
    raise exception 'render_bundle_missing' using errcode = 'P0002';
  end if;
  perform set_config('ezd.render_bundle', p_render::text, true);
  update public.render
  set inputs = coalesce(inputs, '{}'::jsonb)
    || jsonb_build_object('renderKind', 'bundle', 'bundle', jsonb_build_object('gltf', v_gltf, 'materials', v_materials))
  where id = p_render;
  perform set_config('ezd.render_bundle', '', true);
  return jsonb_build_object('render_id', p_render, 'gltf', v_gltf, 'materials', v_materials);
end
$$;
revoke all on function public.set_render_bundle(uuid) from public, anon, service_role;
grant execute on function public.set_render_bundle(uuid) to authenticated;

-- 3. The one inputs write.
create or replace function private.render_touch()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_bundle boolean;
begin
  v_bundle := new.inputs is distinct from old.inputs
    and coalesce(current_setting('ezd.render_bundle', true), '') = old.id::text
    and old.status = 'pending' and old.job_id is null and new.job_id is null
    and new.inputs = old.inputs || jsonb_build_object('renderKind', 'bundle', 'bundle', new.inputs -> 'bundle')
    and jsonb_typeof(new.inputs -> 'bundle') = 'object';
  if new.id is distinct from old.id or new.tenant_id is distinct from old.tenant_id
    or new.project_id is distinct from old.project_id or new.model_version_id is distinct from old.model_version_id
    or new.site_photo_id is distinct from old.site_photo_id or new.tier is distinct from old.tier
    or new.style is distinct from old.style or new.instructions is distinct from old.instructions
    or (new.inputs is distinct from old.inputs and not v_bundle)
    or new.visible_object_ids is distinct from old.visible_object_ids
    or new.render_no is distinct from old.render_no or new.design_option_id is distinct from old.design_option_id
    or new.created_by is distinct from old.created_by or new.created_at is distinct from old.created_at
  then
    raise exception 'render_fixed_columns' using errcode = '42501';
  end if;
  if new.status is distinct from old.status and not (
    (old.status = 'pending' and new.status in ('running', 'failed'))
    or (old.status = 'running' and new.status in ('needs_review', 'failed'))
    or (old.status = 'failed' and new.status = 'pending')
    or old.status not in ('pending', 'running', 'failed')
  ) then
    raise exception 'render_status_move' using errcode = '22023';
  end if;
  new.updated_at := now();
  return new;
end
$$;
revoke all on function private.render_touch() from public;

-- 4. No render is made with the bundle keys.
create function private.render_insert_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.inputs ? 'renderKind' or new.inputs ? 'bundle' then
    raise exception 'invalid_input' using errcode = '22023';
  end if;
  return new;
end
$$;
revoke all on function private.render_insert_guard() from public;

create trigger render_insert_guard
  before insert on public.render
  for each row execute function private.render_insert_guard();
