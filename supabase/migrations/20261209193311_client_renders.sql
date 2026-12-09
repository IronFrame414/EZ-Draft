-- EZD-1203 (AC-EZD-1203-1 "An approved but not client-ready render does not appear"; S18 Render gallery swipe / dots,
-- Before/after slider, States "Render outdated or hidden: hidden renders are removed until re-rendered"; S08b
-- Validation "Only approved, client-ready renders reach the share link"; Q-0700 03 row; 03b rule 11; 13b R14;
-- vault/build/assumptions/EZD-1203.md Settled rows): the client page's render gallery, fed by the renders ticked in
-- the EZD-1215 composer (sent_package.shared.renders).
--
-- 1. private.client_gallery_renders(sent_package): for each ticked render, the newest client-ready render of the same
--    project with the same code and the same design option at or after it (render_no), else the ticked render itself
--    while it is client-ready; a render without a code stands only for itself. A ticked render that is needs review,
--    approved, rejected, outdated or hidden with no newer client-ready version is left out. Only rows with their three
--    files. Read live: renders are not versioned.
-- 2. public.client_renders(token hash), anon only, the same live-link filters as client_page and client_sheets: null
--    for a link that is not live; otherwise { renders: [...] } in code order (room letter, then number), each with a
--    fixed field list: id, code, name, preview and thumb paths, design_option_id, camera_view_id, site_photo_id, and
--    the site photo's display copy path (before) or null. No cost_usd, price, instructions, inputs or people.
-- 3. Storage: the signed-out server may sign (read) a renders object only when it is the 1600 px preview or 400 px
--    thumb of a gallery render of a live client send of that tenant and project, and a media object only when it is
--    the display copy (<tenant>/<project>/photo/<site_photo_id>.jpg) of such a render's site photo; only with the API
--    gate header (which only the server adds). A hidden render's files can no longer be signed. Writes stay with the
--    secret key and the members' own policies; anon gets no insert, update or delete policy.
--    The check is public.client_render_object_readable(bucket, name), anon only (in public because anon may execute
--    nothing in private but the request gate, rls.hook T10). It answers true or false about one path and only to a
--    request with the gate header.

create function private.client_gallery_renders(p_row public.sent_package)
returns setof public.render
language sql
stable
security definer
set search_path = ''
as $$
  select distinct on (best.id) best.*
  from jsonb_array_elements(
    case when jsonb_typeof(p_row.shared -> 'renders') = 'array' then p_row.shared -> 'renders' else '[]'::jsonb end
  ) e
  join public.render t
    on t.id::text = lower(e ->> 'renderId')
    and t.tenant_id = p_row.tenant_id and t.project_id = p_row.project_id
  cross join lateral (
    select r.* from public.render r
    where r.tenant_id = p_row.tenant_id and r.project_id = p_row.project_id
      and r.status = 'client_ready'
      and r.output_path is not null and r.preview_path is not null and r.thumb_path is not null
      and (r.id = t.id
        or (t.code is not null and r.code = t.code
          and r.design_option_id is not distinct from t.design_option_id
          and r.render_no > t.render_no))
    order by r.render_no desc
    limit 1
  ) best
  where jsonb_typeof(e) = 'object'
  order by best.id;
$$;

revoke all on function private.client_gallery_renders(public.sent_package) from public, anon, authenticated, service_role;

create function public.client_renders(p_token_hash text)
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
          else null end)
      order by g.code asc nulls last, g.render_no asc)
    from private.client_gallery_renders(v_row) g), '[]'::jsonb));
end
$$;

revoke all on function public.client_renders(text) from public, anon, authenticated, service_role;
grant execute on function public.client_renders(text) to anon;

comment on function public.client_renders(text) is
  'The signed-out client page''s render gallery for an active client link: the ticked renders that are still client-ready, or their newest client-ready version (EZD-1203). No cost data';

create function public.client_render_object_readable(p_bucket text, p_name text)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  -- Guards a direct API call (B9); inside a Storage request it passes, and the next line checks the header there.
  perform private.require_api_gate();
  if p_bucket is null or p_name is null or p_bucket not in ('renders', 'media') then
    return false;
  end if;
  return private.storage_request_from_server()
    and array_length(storage.foldername(p_name), 1) = 3
    and exists (
      select 1
      from public.sent_package s
      cross join lateral private.client_gallery_renders(s) g
      where s.tenant_id::text = (storage.foldername(p_name))[1]
        and s.project_id::text = (storage.foldername(p_name))[2]
        and s.kind = 'client'
        and s.revoked_at is null
        and s.expires_at > now()
        and private.billing_mode(s.tenant_id) <> 'locked'
        and case p_bucket
          when 'renders' then p_name in (g.preview_path, g.thumb_path)
          else g.site_photo_id is not null
            and p_name = g.tenant_id::text || '/' || g.project_id::text || '/photo/' || g.site_photo_id::text || '.jpg'
          end);
end
$$;

revoke all on function public.client_render_object_readable(text, text) from public, anon, authenticated, service_role;
grant execute on function public.client_render_object_readable(text, text) to anon;

comment on function public.client_render_object_readable(text, text) is
  'Storage policy check: the path is a gallery render file or its before photo behind a live client link and the request is the server''s (EZD-1203)';

create policy storage_renders_client_gallery_select on storage.objects
  for select to anon
  using (bucket_id = 'renders' and public.client_render_object_readable(bucket_id, name));

create policy storage_media_client_gallery_select on storage.objects
  for select to anon
  using (bucket_id = 'media' and public.client_render_object_readable(bucket_id, name));
