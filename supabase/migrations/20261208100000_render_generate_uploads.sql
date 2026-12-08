-- EZD-1109 (S08 Controls "Generate · [$ estimate] | Queues the render job with angle, model version, option, style,
-- direction inputs, tier."; AC-EZD-1109-2; vault/build/assumptions/EZD-1101.md Settled "Storage": "guide.png and
-- mask.png, uploaded through server-signed uploads after the row exists"; EZD-1101 Open "Guide image and mask uploaded
-- 'after the row exists'": request_render with p_queue false, upload, then queue_render; CLAUDE.md rule 4).
--
-- 1. The browser writes a render's guide image and mask to renders/<tenant>/<project>/<render>/guide.png and mask.png,
--    only through an upload URL the server signs (the 3D model export and site photo pattern, 20261207180000 and
--    20261207160000), only for a render of a project the signer can see that the signer requested, that is still
--    pending with no job (not yet queued), and only while the signer's own Run <tier> renders switch for that render's
--    tier is granted (read live, as private.render_caller). No update or delete policy: each file is written once; the
--    render job (secret key) reads them. Reads stay the scope-only storage_renders_select.
-- 2. public.set_render_mask points a pending, unqueued render the caller requested at its uploaded mask.png (render.mask
--    has no member write path otherwise); the same caller checks as queue_render.

-- 1. The guide image and mask uploads.
create function private.render_input_upload_allowed(p_name text)
returns boolean language plpgsql stable security definer set search_path = '' as $$
declare
  v_parts text[];
  v_tenant uuid;
  v_user uuid;
  v_membership uuid;
  v_tier text;
begin
  if p_name is null or p_name !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/(guide|mask)\.png$' then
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
revoke all on function private.render_input_upload_allowed(text) from public;
grant execute on function private.render_input_upload_allowed(text) to authenticated;

create policy storage_renders_input_insert on storage.objects for insert to authenticated
  with check (
    bucket_id = 'renders'
    and (select private.storage_request_from_server())
    and current_setting('storage.operation', true) = 'storage.object.sign_upload_url'
    and private.render_input_upload_allowed(name)
  );

-- 2. The mask's path on the render. Answers { render_id, mask }.
create function public.set_render_mask(p_render uuid)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_tenant uuid;
  v_row public.render;
  v_path text;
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
  v_path := v_tenant::text || '/' || v_row.project_id::text || '/' || p_render::text || '/mask.png';
  if not exists (select 1 from storage.objects o where o.bucket_id = 'renders' and o.name = v_path) then
    raise exception 'render_mask_missing' using errcode = 'P0002';
  end if;
  update public.render set mask = v_path where id = p_render;
  return jsonb_build_object('render_id', p_render, 'mask', v_path);
end
$$;
revoke all on function public.set_render_mask(uuid) from public, anon, service_role;
grant execute on function public.set_render_mask(uuid) to authenticated;
