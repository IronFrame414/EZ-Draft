-- EZD-3135b (2.5D build spec "Selections and materials": the client's selection fills the slot, and "what the client
-- approves matches what was modeled"; AC-EZD-3135b-1, AC-EZD-3135b-3; CLAUDE.md rule 4; vault/build/assumptions/
-- EZD-3135b.md): the signed-out client page's read of the surfaces a send froze (EZD-3135a,
-- 20261223170000_surface_approval.sql), and the storage check that lets the signed-out server sign their images.
--
-- 1. public.client_surfaces(token hash), anon only: behind a live client link (private.live_client_send, the same
--    filters as choose_selection and approve_surface), the send's frozen surfaces in their frozen order, each with
--    only { objectId, slotKey, room, label, name, kind, swatch, thumbPath } and this send's own approval time of it
--    (approvedAt, null while open); an image path outside the send's own company folder answers null. The
--    selection id, the approval's row id and any other send's approval stay here.
--    No price, cost or supplier field exists in a frozen surface (its key check), so none can leave. Null for an
--    unknown, malformed, revoked or expired link, a locked company's link, or a deleted project.
-- 2. public.client_surface_image_readable(name), anon only, and a media select policy for anon: the server (the
--    storage_request_from_server header) may sign a media object only when its path is exactly the thumbPath of a
--    frozen surface of a live client send of the path's own company. Any other path, another company's send, or a
--    revoked, expired or locked link is refused.

-- 1. The client page's read
create function public.client_surfaces(p_token_hash text)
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
        -- Only a path in the send's own company folder: the storage check signs a path any live link of that
        -- company names, so a send naming another company's path must not get its link.
        'thumbPath', case when jsonb_typeof(e.value -> 'thumbPath') = 'string'
          and starts_with(e.value ->> 'thumbPath', v_row.tenant_id::text || '/') then e.value -> 'thumbPath'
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

comment on function public.client_surfaces(text) is
  'The signed-out client page''s frozen surfaces of a live client link, with this send''s approval time (EZD-3135b). No price field';

-- 2. The surfaces' images
create function public.client_surface_image_readable(p_name text)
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
        and e ->> 'thumbPath' = p_name);
end
$$;

revoke all on function public.client_surface_image_readable(text) from public, anon, authenticated, service_role;
grant execute on function public.client_surface_image_readable(text) to anon;

comment on function public.client_surface_image_readable(text) is
  'Storage policy check: the path is a frozen surface image of a live client link and the request is the server''s (EZD-3135b)';

create policy storage_media_client_surface_select on storage.objects
  for select to anon
  using (bucket_id = 'media' and public.client_surface_image_readable(name));
