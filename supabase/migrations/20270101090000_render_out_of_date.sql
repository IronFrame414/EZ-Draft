-- EZD-3146 (2.5D build spec "Image rules": "Every render records which model version it shows. A render from an older
-- version is marked Out of date"; behavior test 12 "A render records the model version. Editing the model afterward
-- marks that render Out of date."; AC-EZD-3146-1 to -3; vault/build/assumptions/EZD-3146.md).
--
-- Out of date is worked out when a render is read, for every render, with no job and no person's choice: a render is
-- out of date when any object of its project's model (deleted ones too: a delete is an edit) was saved after the
-- render was requested (model_object.updated_at, which every save sets, later than render.created_at). The save path
-- is not touched: no trigger, no index, no change to save_objects. The EZD-1115 sweep, model_changed and the
-- keep / outdated / hide choice stay as they are; the choice never clears this mark.
--
-- 1. public.render_out_of_date(render): a PostgREST computed field, security invoker, so the members' own
--    model_object policies apply. The office's renders list and Render view select it as out_of_date.
-- 2. public.client_renders(token hash): the same test for each gallery render, one more field out_of_date; every
--    other field, filter and grant is as in 20261209193311_client_renders.sql.

-- 1. The computed field.
create function public.render_out_of_date(r public.render)
returns boolean
language sql
stable
security invoker
set search_path = ''
as $$
  select exists (
    select 1 from public.model_object o
    where o.project_id = r.project_id and o.tenant_id = r.tenant_id and o.updated_at > r.created_at
  );
$$;

revoke all on function public.render_out_of_date(public.render) from public, anon, authenticated, service_role;
grant execute on function public.render_out_of_date(public.render) to authenticated, service_role;

comment on function public.render_out_of_date(public.render) is
  'True when an object of the render''s project was saved after the render was requested: the render shows Out of date (EZD-3146)';

-- 2. The client gallery's read, with out_of_date.
create or replace function public.client_renders(p_token_hash text)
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

  if p_token_hash is null or p_token_hash !~ '^[0-9a-f]{64}$' then
    return null;
  end if;

  select * into v_row from public.sent_package s
  where s.token_hash = p_token_hash and s.revoked_at is null and s.expires_at > now()
    and s.kind = 'client'
    and private.billing_mode(s.tenant_id) <> 'locked';
  if not found then
    return null;
  end if;
  if not exists (select 1 from public.project p where p.id = v_row.project_id and p.tenant_id = v_row.tenant_id) then
    return null;
  end if;

  return jsonb_build_object('renders', coalesce((
    select jsonb_agg(jsonb_build_object(
        'id', g.id,
        'code', g.code,
        'name', g.name,
        'preview_path', g.preview_path,
        'thumb_path', g.thumb_path,
        'design_option_id', g.design_option_id,
        'camera_view_id', g.camera_view_id,
        'site_photo_id', g.site_photo_id,
        'before_path', case when g.site_photo_id is null then null
          when exists (select 1 from public.source_file f
            where f.id = g.site_photo_id and f.tenant_id = g.tenant_id and f.project_id = g.project_id
              and f.kind = 'photo')
            then g.tenant_id::text || '/' || g.project_id::text || '/photo/' || g.site_photo_id::text || '.jpg'
          else null end,
        'out_of_date', exists (select 1 from public.model_object o
          where o.project_id = g.project_id and o.tenant_id = g.tenant_id and o.updated_at > g.created_at))
      order by g.code asc nulls last, g.render_no asc)
    from private.client_gallery_renders(v_row) g), '[]'::jsonb));
end
$$;

revoke all on function public.client_renders(text) from public, anon, authenticated, service_role;
grant execute on function public.client_renders(text) to anon;
