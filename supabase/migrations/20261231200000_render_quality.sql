-- EZD-3145 (2.5D build spec "Rendering pipeline > Image rules": "Quality levels: Preview (low samples, small size) and
-- Final (full samples, 1920 wide or larger)"; AC-EZD-3145-2, -3; vault/build/assumptions/EZD-3145.md): a bundle render's
-- quality level. AI renders keep their tier and have no quality.
-- 1. render.quality: 'preview', 'final' or null. A bundle render (inputs renderKind 'bundle') always has one and no
--    other render does (render_quality_bundle). Bundle renders made before this ticket were rendered at 1920 wide, so
--    they are Final (audit decision 8: only test data).
-- 2. public.set_render_bundle(p_render, p_quality) records the quality with the bundle, in the same one write; a null
--    quality is refused render_quality_missing and any other value invalid_input, so a bundle render without a quality
--    is never queued. The one-argument function is dropped. Otherwise word for word 20261226120000's.
-- 3. private.render_touch: quality is fixed like the other request columns, except inside that one write (null to the
--    level, with the bundle keys). Otherwise word for word 20261226150000's.
-- render keeps its RLS (20261206220000_render.sql): a member reads only their own company's rows in their scope, and
-- no member writes a row directly.

-- 1. The column.
alter table public.render add column quality text check (quality in ('preview', 'final'));

update public.render set quality = 'final'
where inputs ->> 'renderKind' = 'bundle' and quality is null;

alter table public.render add constraint render_quality_bundle
  check ((coalesce(inputs ->> 'renderKind', '') = 'bundle') = (quality is not null));

comment on column public.render.quality is
  'EZD-3145: a bundle render''s quality level (preview or final); null on an AI render, which has its tier';

-- 2. The bundle on the render, with its quality. Answers { render_id, gltf, materials, scene, quality }.
drop function public.set_render_bundle(uuid);

create function public.set_render_bundle(p_render uuid, p_quality text)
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
  if p_quality is null then
    raise exception 'render_quality_missing' using errcode = '22023';
  end if;
  if p_quality not in ('preview', 'final') then
    raise exception 'invalid_input' using errcode = '22023';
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
    || jsonb_build_object('renderKind', 'bundle', 'bundle', jsonb_build_object('gltf', v_gltf, 'materials', v_materials, 'scene', v_scene)),
    quality = p_quality
  where id = p_render;
  perform set_config('ezd.render_bundle', '', true);
  return jsonb_build_object('render_id', p_render, 'gltf', v_gltf, 'materials', v_materials, 'scene', v_scene,
    'quality', p_quality);
end
$$;
revoke all on function public.set_render_bundle(uuid, text) from public, anon, service_role;
grant execute on function public.set_render_bundle(uuid, text) to authenticated;

-- 3. Quality is fixed outside that one write.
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
    and jsonb_typeof(new.inputs -> 'bundle') = 'object'
    and old.quality is null and new.quality in ('preview', 'final');
  if new.id is distinct from old.id or new.tenant_id is distinct from old.tenant_id
    or new.project_id is distinct from old.project_id or new.model_version_id is distinct from old.model_version_id
    or new.site_photo_id is distinct from old.site_photo_id or new.tier is distinct from old.tier
    or new.style is distinct from old.style or new.instructions is distinct from old.instructions
    or (new.inputs is distinct from old.inputs and not v_bundle)
    or (new.quality is distinct from old.quality and not v_bundle)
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
    or (old.status = 'running' and new.status = 'pending'
      and coalesce(current_setting('ezd.render_requeue', true), '') = old.id::text)
    or old.status not in ('pending', 'running', 'failed')
  ) then
    raise exception 'render_status_move' using errcode = '22023';
  end if;
  new.updated_at := now();
  return new;
end
$$;
revoke all on function private.render_touch() from public;
