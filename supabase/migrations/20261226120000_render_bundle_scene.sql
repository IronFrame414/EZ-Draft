-- EZD-3138 (2.5D build spec "Rendering pipeline > Flow of one render" step 2: "lights from the model's light fixtures,
-- the camera and the output size"; AC-EZD-3138-3; 20261225220001_render_bundle.sql): a bundle render's third file,
-- bundle/scene.json, beside model.glb and materials.json.
-- 1. The bundle upload (storage_renders_bundle_insert, unchanged) also signs bundle/scene.json, under the same checks:
--    the signer's own company and project scope, a render they requested, still pending with no job, and their Run
--    <tier> renders switch granted (read live).
-- 2. public.set_render_bundle needs all three files in storage and records the three paths (render.inputs bundle
--    { gltf, materials, scene }); otherwise the same as before. The renders route checks scene.json against its schema
--    (lib/renders/scene-schema.ts) before it calls this, so no job is queued with a scene.json that is not valid.
-- create or replace keeps each function's grants (execute to authenticated only, as 20261225220001 set them).

-- 1. The bundle uploads.
create or replace function private.render_bundle_upload_allowed(p_name text)
returns boolean language plpgsql stable security definer set search_path = '' as $$
declare
  v_parts text[];
  v_tenant uuid;
  v_user uuid;
  v_membership uuid;
  v_tier text;
begin
  if p_name is null or p_name !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/bundle/(model\.glb|materials\.json|scene\.json)$' then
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

-- 2. The bundle on the render. Answers { render_id, gltf, materials, scene }.
create or replace function public.set_render_bundle(p_render uuid)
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
  v_scene text;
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
  v_scene := v_dir || 'scene.json';
  if not exists (select 1 from storage.objects o where o.bucket_id = 'renders' and o.name = v_gltf)
    or not exists (select 1 from storage.objects o where o.bucket_id = 'renders' and o.name = v_materials)
    or not exists (select 1 from storage.objects o where o.bucket_id = 'renders' and o.name = v_scene) then
    raise exception 'render_bundle_missing' using errcode = 'P0002';
  end if;
  perform set_config('ezd.render_bundle', p_render::text, true);
  update public.render
  set inputs = coalesce(inputs, '{}'::jsonb)
    || jsonb_build_object('renderKind', 'bundle', 'bundle', jsonb_build_object('gltf', v_gltf, 'materials', v_materials, 'scene', v_scene))
  where id = p_render;
  perform set_config('ezd.render_bundle', '', true);
  return jsonb_build_object('render_id', p_render, 'gltf', v_gltf, 'materials', v_materials, 'scene', v_scene);
end
$$;
