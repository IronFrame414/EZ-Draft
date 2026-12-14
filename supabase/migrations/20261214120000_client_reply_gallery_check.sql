-- EZD-2102 (security audit 2026-12-11 N3, hardening; S18 client comments; AC-EZD-2102-1): a client's reply under a pin
-- on a render is accepted only when that render is in this send's gallery.
--
-- public.add_client_comment is redefined with one change, in the reply branch: the parent must be a top-level client
-- pin of the same company and project AND either its render is in private.client_gallery_renders for this link's
-- send (the test the new-pin branch and public.client_comments already use) or the parent belongs to this send.
-- Before, any client pin on any render of the project passed, so the holder of one client link who knew the random
-- id of a pin on a render shared only in another send could reply under it. The refusal is the one an unknown parent
-- gets (status invalid). Every other line is as 20261210010000_client_pen_markup.sql left it.

create or replace function public.add_client_comment(
  p_token_hash text,
  p_render uuid,
  p_sheet text,
  p_parent uuid,
  p_x double precision,
  p_y double precision,
  p_text text,
  p_strokes jsonb default null
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_row public.sent_package;
  v_parent public.render_comment;
  v_comment public.render_comment;
  v_text text;
  v_name text;
  v_render uuid;
  v_sheet text;
  v_pin double precision[];
  v_x double precision := p_x;
  v_y double precision := p_y;
  v_version_no integer;
  v_rev integer;
  v_version text;
  v_user uuid;
  v_link text;
begin
  perform private.require_api_gate();

  v_row := private.live_client_send(p_token_hash);
  if v_row.id is null then
    return jsonb_build_object('status', 'not_found');
  end if;
  if not exists (select 1 from public.project p where p.id = v_row.project_id and p.tenant_id = v_row.tenant_id) then
    return jsonb_build_object('status', 'not_found');
  end if;

  -- Lock the send's row first, so parallel posts cannot all read 19 and pass the limit (EZD-321: lock before
  -- counting).
  perform 1 from public.sent_package s where s.id = v_row.id for update;

  if (
    select count(*) from public.client_link_attempt a
    where a.sent_package_id = v_row.id and a.action = 'comment' and a.at > now() - interval '1 hour'
  ) >= 20 then
    return jsonb_build_object('status', 'throttled');
  end if;

  -- Strokes: only on a top-level comment, within the limits (EZD-1216: 50 strokes of 2,000 points, 0 to 1).
  if p_strokes is not null and (p_parent is not null or not private.client_strokes_valid(p_strokes)) then
    return jsonb_build_object('status', 'invalid');
  end if;

  v_text := btrim(coalesce(p_text, ''));
  if char_length(v_text) > 1000 or (char_length(v_text) < 1 and p_strokes is null) then
    return jsonb_build_object('status', 'invalid');
  end if;

  if p_parent is not null then
    -- A reply: no pin and no target of its own; the parent is a top-level client pin the client can see.
    if p_render is not null or p_sheet is not null or p_x is not null or p_y is not null then
      return jsonb_build_object('status', 'invalid');
    end if;
    select * into v_parent from public.render_comment c
    where c.id = p_parent and c.tenant_id = v_row.tenant_id and c.project_id = v_row.project_id
      and c.parent_id is null and c.kind = 'client'
      and (
        (c.render_id is not null
          and c.render_id in (select g.id from private.client_gallery_renders(v_row) g))
        or c.sent_package_id = v_row.id
      );
    if not found then
      return jsonb_build_object('status', 'invalid');
    end if;
    v_render := v_parent.render_id;
    v_sheet := v_parent.sheet_number;
    v_pin := null;
  else
    -- A markup with no pin of its own is pinned at the first point of its first stroke.
    if p_strokes is not null and v_x is null and v_y is null then
      v_x := (p_strokes -> 0 -> 0 ->> 0)::double precision;
      v_y := (p_strokes -> 0 -> 0 ->> 1)::double precision;
    end if;
    if (p_render is null) = (p_sheet is null)
      or v_x is null or v_y is null -- NaN sorts above 1 in Postgres, so the range test refuses it
      or v_x < 0 or v_x > 1 or v_y < 0 or v_y > 1
    then
      return jsonb_build_object('status', 'invalid');
    end if;
    if p_render is not null and not exists (
      select 1 from private.client_gallery_renders(v_row) g where g.id = p_render
    ) then
      return jsonb_build_object('status', 'invalid');
    end if;
    if p_sheet is not null and not exists (
      select 1 from private.client_sheet_numbers(v_row) n where n = p_sheet
    ) then
      return jsonb_build_object('status', 'invalid');
    end if;
    v_render := p_render;
    v_sheet := p_sheet;
    v_pin := array[v_x, v_y];
  end if;

  select left(btrim(c.name), 120) into v_name
  from public.project p
  join public.customer c on c.id = p.customer_id and c.tenant_id = p.tenant_id
  where p.id = v_row.project_id and p.tenant_id = v_row.tenant_id;
  v_name := coalesce(nullif(v_name, ''), 'Client');

  insert into public.render_comment (tenant_id, project_id, render_id, sheet_number, sent_package_id, parent_id,
    pin_xy, kind, client_name, text, strokes)
  values (v_row.tenant_id, v_row.project_id, v_render, v_sheet,
    case when v_sheet is not null then coalesce(v_parent.sent_package_id, v_row.id) else v_row.id end,
    p_parent, v_pin, 'client', v_name, v_text, p_strokes)
  returning * into v_comment;

  insert into public.client_link_attempt (tenant_id, project_id, sent_package_id, action)
  values (v_row.tenant_id, v_row.project_id, v_row.id, 'comment');

  -- The actor is the client (no app user); the payload carries ids, the pin and the stroke count, never the text.
  perform private.write_event_log_as('client.commented', v_row.tenant_id, null, 'sent_package', v_row.id,
    jsonb_strip_nulls(jsonb_build_object('projectId', v_row.project_id, 'sentPackageId', v_row.id,
      'commentId', v_comment.id, 'parentId', p_parent, 'renderId', v_render, 'sheet', v_sheet,
      'pin', case when v_pin is null then null else jsonb_build_array(v_pin[1], v_pin[2]) end,
      'strokes', case when p_strokes is null then null else jsonb_array_length(p_strokes) end)),
    null);

  if p_parent is null then
    perform private.add_review_item(v_row.project_id, 'client_comment', v_comment.id::text);
  end if;

  select m.version_no into v_version_no from public.model_version m
  where m.id = v_row.model_version_id and m.tenant_id = v_row.tenant_id;
  select max(r.rev_no) into v_rev from public.permit_revision r
  where r.model_version_id = v_row.model_version_id and r.project_id = v_row.project_id and r.sent_to = 'client';
  v_version := case when v_rev is not null then 'Rev ' || v_rev::text
    else 'Version ' || coalesce(v_version_no, 0)::text end;
  v_link := case when v_render is not null
    then '/projects/' || v_row.project_id::text || '/renders/' || v_render::text
    else '/projects/' || v_row.project_id::text end;

  for v_user in
    select v_row.created_by where v_row.created_by is not null
    union
    select m.user_id from public.membership m
    join public.user_permission up
      on up.membership_id = m.id and up.tenant_id = m.tenant_id
      and up.permission_key = 'send_to_client' and up.granted
    where m.tenant_id = v_row.tenant_id and m.status = 'active'
  loop
    perform private.create_notification(v_row.tenant_id, v_user, 'client_response', v_row.project_id,
      jsonb_build_object('action', 'commented', 'version', v_version), v_link);
  end loop;

  return jsonb_build_object('status', 'created', 'id', v_comment.id, 'createdAt', v_comment.created_at);
end
$$;

revoke all on function public.add_client_comment(text, uuid, text, uuid, double precision, double precision, text, jsonb)
  from public, anon, authenticated, service_role;
grant execute on function public.add_client_comment(text, uuid, text, uuid, double precision, double precision, text, jsonb)
  to anon;

comment on function public.add_client_comment(text, uuid, text, uuid, double precision, double precision, text, jsonb) is
  'A client pin, pen markup or reply through a live client link (EZD-1204, EZD-1216; 20 per link per hour)';
