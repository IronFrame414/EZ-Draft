-- EZD-1216 (Q-0782 "allow client to mark up and add notes. simple pen is all they need"; S18 Comment; S08b Comment pin,
-- Decision 4; AC-EZD-1216-1 to -4; vault/build/assumptions/EZD-1216.md Settled "Client pen markup: where it is stored";
-- 03b rule 11; 13b R14; CLAUDE.md rule 4): the client's pen strokes.
--
-- 1. public.render_comment gains `strokes` (jsonb, null-able): an array of 1 to 50 strokes, each an array of 1 to
--    2,000 points [x, y], fractions 0 to 1 of the shown image (render preview or sheet page image). Only a client's
--    top-level comment carries strokes. The text check now lets a comment with strokes have no text (1 to 4,000
--    characters otherwise, as before). The RLS policies are unchanged (they read tenant and project only), so the
--    column is read with the row's company and project scope.
-- 2. public.add_client_comment gains p_strokes (default null, so the EZD-1204 calls stand): a top-level comment may
--    carry strokes, text or both; with strokes and no pin, pin_xy is the first point of the first stroke. A payload
--    past the limits (or a stroke on a reply) answers invalid. Same live-link filters, lock and rate limit (20 per
--    link per hour) as EZD-1204.
-- 3. public.client_comments returns each comment's strokes.

-- 1. The column and its checks.
create function private.client_strokes_valid(p_strokes jsonb)
returns boolean
language plpgsql
immutable
set search_path = ''
as $$
declare
  v_stroke jsonb;
  v_point jsonb;
begin
  if p_strokes is null then
    return true;
  end if;
  if jsonb_typeof(p_strokes) <> 'array' or jsonb_array_length(p_strokes) not between 1 and 50 then
    return false;
  end if;
  for v_stroke in select value from jsonb_array_elements(p_strokes) loop
    if jsonb_typeof(v_stroke) <> 'array' or jsonb_array_length(v_stroke) not between 1 and 2000 then
      return false;
    end if;
    for v_point in select value from jsonb_array_elements(v_stroke) loop
      if jsonb_typeof(v_point) <> 'array' or jsonb_array_length(v_point) <> 2
        or jsonb_typeof(v_point -> 0) <> 'number' or jsonb_typeof(v_point -> 1) <> 'number'
      then
        return false;
      end if;
      if (v_point ->> 0)::numeric not between 0 and 1 or (v_point ->> 1)::numeric not between 0 and 1 then
        return false;
      end if;
    end loop;
  end loop;
  return true;
end
$$;
revoke all on function private.client_strokes_valid(jsonb) from public, anon, authenticated, service_role;

-- The shape is checked by a trigger: a check constraint would run private.client_strokes_valid as the writing role,
-- which no API role may execute; a trigger function runs without that grant (definer, so its call is the owner's).
create function private.render_comment_strokes_check()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.strokes is not null and not private.client_strokes_valid(new.strokes) then
    raise exception 'render_comment_strokes: strokes past the limits' using errcode = '23514',
      constraint = 'render_comment_strokes';
  end if;
  return new;
end
$$;
revoke all on function private.render_comment_strokes_check() from public, anon, authenticated, service_role;

alter table public.render_comment
  add column strokes jsonb,
  add constraint render_comment_strokes_owner check (strokes is null or (kind = 'client' and parent_id is null)),
  drop constraint render_comment_text_check,
  add constraint render_comment_text_check check (
    char_length(text) <= 4000 and (char_length(text) >= 1 or strokes is not null));

create trigger render_comment_strokes_check
  before insert or update of strokes on public.render_comment
  for each row execute function private.render_comment_strokes_check();

-- 2. The client's comment, reply or markup.
drop function public.add_client_comment(text, uuid, text, uuid, double precision, double precision, text);

create function public.add_client_comment(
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
      and (c.render_id is not null or c.sent_package_id = v_row.id);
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

-- 3. The client's read, now with strokes.
create or replace function public.client_comments(p_token_hash text)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_row public.sent_package;
  v_company text;
begin
  perform private.require_api_gate();

  v_row := private.live_client_send(p_token_hash);
  if v_row.id is null then
    return null;
  end if;
  if not exists (select 1 from public.project p where p.id = v_row.project_id and p.tenant_id = v_row.tenant_id) then
    return null;
  end if;
  select t.name into v_company from public.tenant t where t.id = v_row.tenant_id;

  return jsonb_build_object('comments', coalesce((
    select jsonb_agg(jsonb_build_object(
        'id', c.id,
        'parentId', c.parent_id,
        'renderId', c.render_id,
        'sheet', c.sheet_number,
        'x', c.pin_xy[1],
        'y', c.pin_xy[2],
        'text', c.text,
        'strokes', c.strokes,
        'byClient', c.kind = 'client',
        'name', case when c.kind = 'client' then c.client_name
          else coalesce(nullif(split_part(btrim(coalesce(u.name, '')), ' ', 1), ''), v_company) end,
        'resolved', c.resolved,
        'createdAt', c.created_at
      ) order by c.created_at, c.id)
    from public.render_comment c
    join public.render_comment top on top.id = coalesce(c.parent_id, c.id)
    left join public.app_user u on u.id = c.author_user_id
    where top.tenant_id = v_row.tenant_id and top.project_id = v_row.project_id
      and top.parent_id is null and top.kind = 'client'
      and (
        (top.render_id is not null
          and top.render_id in (select g.id from private.client_gallery_renders(v_row) g))
        or (top.sheet_number is not null and top.sent_package_id = v_row.id)
      )
  ), '[]'::jsonb));
end
$$;
