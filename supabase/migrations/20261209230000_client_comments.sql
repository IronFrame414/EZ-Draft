-- EZD-1204 (S18 Render image tap (comment mode), Comment pin, Comment list item, Comment, Data shown "Comments with pin
-- positions and replies", Events "client.commented: pin location, text, render or sheet id", "Notifications to
-- contractor: client approval or comment"; S18 Decisions 7, 8; S08b Comment pin, Decision 4 "Client pins from the
-- share link show on the same render in a second color with the client's name. Internal pins are never shown to the
-- client"; Q-0212; Q-0783; 03b rule 11; 13b R14; AC-EZD-1204-1; vault/build/assumptions/EZD-1204.md Settled rows):
-- client comments and replies.
--
-- 1. public.render_comment gains parent_id (a reply, one level deep, FK to render_comment, cascade), sent_package_id
--    (the send the client commented from, FK, cascade) and sheet_number (a pin on a page of the send's shared sheets;
--    sheets have no model-object id, assumptions EZD-1204 Open). render_id becomes null-able: exactly one of render_id
--    and sheet_number is set, a sheet pin always names its send, and pin_xy is null exactly for a reply. The RLS
--    policies are unchanged (they read tenant and project only).
-- 2. client_link_attempt.action gains `comment`: one row per accepted client comment, the limiter's count (20 per
--    link per rolling hour, assumptions EZD-1204 Settled "Comment rate limit").
-- 3. public.add_client_comment(token hash, render, sheet number, parent, x, y, text), anon only: the live-link filters
--    of choose_selection; the send row is locked before counting. A top-level pin needs a render of the send's gallery
--    or a sheet number of the send's ready Plans images, and (x, y) in 0..1; a reply needs a top-level client pin of
--    the project as parent and no pin. Text is trimmed and 1 to 1,000 characters. The row is kind client, with the
--    project customer's name at that moment. It writes client.commented (ids and pin, no text), one client_response
--    `commented` notification per recipient (the sender plus active members with Send to client, assumptions EZD-1201
--    "Who gets client_response notifications") and, for a top-level pin, one client_comment review item.
-- 4. public.client_comments(token hash), anon only: the threads the client sees. Client pins on the send's gallery
--    renders and on this send's sheets, and every reply under them (staff replies under the member's first name).
--    Staff top-level pins and anything under them never leave here.
-- 5. public.reply_render_comment(parent, text), authenticated: View projects and the project in scope, no lock (S08b
--    Decision 8); the parent is a top-level client pin. Writes render.comment_created as a staff pin does.
-- 6. set_render_comment_resolved and delete_render_comment (newest bodies, 20261208210000_render_comment_write.sql)
--    also close the client pin's review item (reopening opens it again).

-- 1. The columns.
alter table public.render_comment
  add column parent_id uuid references public.render_comment (id) on delete cascade,
  add column sent_package_id uuid references public.sent_package (id) on delete cascade,
  add column sheet_number text check (sheet_number is null or char_length(sheet_number) between 1 and 40),
  alter column render_id drop not null,
  alter column pin_xy drop not null,
  add constraint render_comment_target check (
    (render_id is not null and sheet_number is null)
    or (render_id is null and sheet_number is not null and sent_package_id is not null)),
  add constraint render_comment_pin check ((parent_id is null) = (pin_xy is not null));

create index render_comment_parent_id_idx on public.render_comment (parent_id);
create index render_comment_sent_package_id_idx on public.render_comment (sent_package_id);

-- 2. The limiter's action.
alter table public.client_link_attempt
  drop constraint client_link_attempt_action_check,
  add constraint client_link_attempt_action_check check (action in ('verify', 'comment'));

-- The send's sheet numbers with ready Plans images (client_sheets' ready list), or none.
create function private.client_sheet_numbers(p_row public.sent_package)
returns setof text
language sql
stable
security definer
set search_path = ''
as $$
  select s ->> 'number'
  from (
    select j.result from public.job j
    where j.tenant_id = p_row.tenant_id and j.project_id = p_row.project_id
      and j.kind = 'client_sheet_images' and j.payload ->> 'sentPackageId' = p_row.id::text
      and j.status = 'done'
    order by j.updated_at desc
    limit 1
  ) newest
  cross join lateral jsonb_array_elements(
    case when jsonb_typeof(newest.result -> 'sheets') = 'array' then newest.result -> 'sheets' else '[]'::jsonb end
  ) s
  where p_row.sheet_set_kind is not null and jsonb_typeof(s -> 'number') = 'string'
$$;
revoke all on function private.client_sheet_numbers(public.sent_package) from public, anon, authenticated, service_role;

-- 3. The client's comment or reply.
create function public.add_client_comment(
  p_token_hash text,
  p_render uuid,
  p_sheet text,
  p_parent uuid,
  p_x double precision,
  p_y double precision,
  p_text text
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

  v_text := btrim(coalesce(p_text, ''));
  if char_length(v_text) < 1 or char_length(v_text) > 1000 then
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
    if (p_render is null) = (p_sheet is null)
      or p_x is null or p_y is null -- NaN sorts above 1 in Postgres, so the range test refuses it
      or p_x < 0 or p_x > 1 or p_y < 0 or p_y > 1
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
    v_pin := array[p_x, p_y];
  end if;

  select left(btrim(c.name), 120) into v_name
  from public.project p
  join public.customer c on c.id = p.customer_id and c.tenant_id = p.tenant_id
  where p.id = v_row.project_id and p.tenant_id = v_row.tenant_id;
  v_name := coalesce(nullif(v_name, ''), 'Client');

  insert into public.render_comment (tenant_id, project_id, render_id, sheet_number, sent_package_id, parent_id,
    pin_xy, kind, client_name, text)
  values (v_row.tenant_id, v_row.project_id, v_render, v_sheet,
    case when v_sheet is not null then coalesce(v_parent.sent_package_id, v_row.id) else v_row.id end,
    p_parent, v_pin, 'client', v_name, v_text)
  returning * into v_comment;

  insert into public.client_link_attempt (tenant_id, project_id, sent_package_id, action)
  values (v_row.tenant_id, v_row.project_id, v_row.id, 'comment');

  -- The actor is the client (no app user); the payload carries ids and the pin, never the text.
  perform private.write_event_log_as('client.commented', v_row.tenant_id, null, 'sent_package', v_row.id,
    jsonb_strip_nulls(jsonb_build_object('projectId', v_row.project_id, 'sentPackageId', v_row.id,
      'commentId', v_comment.id, 'parentId', p_parent, 'renderId', v_render, 'sheet', v_sheet,
      'pin', case when v_pin is null then null else jsonb_build_array(v_pin[1], v_pin[2]) end)),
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

revoke all on function public.add_client_comment(text, uuid, text, uuid, double precision, double precision, text)
  from public, anon, authenticated, service_role;
grant execute on function public.add_client_comment(text, uuid, text, uuid, double precision, double precision, text)
  to anon;

comment on function public.add_client_comment(text, uuid, text, uuid, double precision, double precision, text) is
  'A client pin or reply through a live client link (EZD-1204; 20 per link per hour)';

-- 4. The client's read.
create function public.client_comments(p_token_hash text)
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

revoke all on function public.client_comments(text) from public, anon, authenticated, service_role;
grant execute on function public.client_comments(text) to anon;

comment on function public.client_comments(text) is
  'The client pins and their replies a live client link shows (EZD-1204; never a staff pin)';

-- 5. A member's reply in a client pin's thread.
create function public.reply_render_comment(p_parent uuid, p_text text)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_parent public.render_comment;
  v_text text;
  v_row public.render_comment;
begin
  perform private.require_api_gate();
  perform private.render_comment_member();
  if p_parent is null then
    raise exception 'comment_not_found' using errcode = 'P0002';
  end if;
  select * into v_parent from public.render_comment c
  where c.id = p_parent and c.tenant_id = private.tenant_id();
  if not found or not private.can_see_project(v_parent.project_id) then
    raise exception 'comment_not_found' using errcode = 'P0002';
  end if;
  v_text := btrim(coalesce(p_text, ''));
  if v_parent.parent_id is not null or v_parent.kind <> 'client'
    or char_length(v_text) < 1 or char_length(v_text) > 4000
  then
    raise exception 'invalid_input' using errcode = '22023';
  end if;

  insert into public.render_comment (tenant_id, project_id, render_id, sheet_number, sent_package_id, parent_id,
    pin_xy, kind, author_user_id, text)
  values (v_parent.tenant_id, v_parent.project_id, v_parent.render_id, v_parent.sheet_number,
    v_parent.sent_package_id, v_parent.id, null, 'internal', private.app_user_id(), v_text)
  returning * into v_row;

  perform private.write_event_log('render.comment_created', 'project', v_parent.project_id,
    jsonb_strip_nulls(jsonb_build_object('renderId', v_parent.render_id, 'commentId', v_row.id,
      'parentId', v_parent.id)), null);

  return jsonb_build_object('id', v_row.id, 'created_at', v_row.created_at);
end
$$;
revoke all on function public.reply_render_comment(uuid, text) from public, anon, service_role;
grant execute on function public.reply_render_comment(uuid, text) to authenticated;

-- 6. Resolve and delete close a client pin's review item.
create or replace function public.set_render_comment_resolved(p_comment uuid, p_resolved boolean)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_row public.render_comment;
begin
  perform private.require_api_gate();
  v_row := private.render_comment_moderated(p_comment);
  if p_resolved is null then
    raise exception 'invalid_input' using errcode = '22023';
  end if;
  update public.render_comment set resolved = p_resolved where id = v_row.id;
  if v_row.kind = 'client' and v_row.parent_id is null then
    if p_resolved then
      perform private.resolve_review_item(v_row.project_id, 'client_comment', v_row.id::text);
    else
      perform private.add_review_item(v_row.project_id, 'client_comment', v_row.id::text);
    end if;
  end if;
  return jsonb_build_object('id', v_row.id, 'resolved', p_resolved);
end
$$;

create or replace function public.delete_render_comment(p_comment uuid)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_row public.render_comment;
begin
  perform private.require_api_gate();
  v_row := private.render_comment_moderated(p_comment);
  delete from public.render_comment where id = v_row.id;
  if v_row.kind = 'client' and v_row.parent_id is null then
    perform private.resolve_review_item(v_row.project_id, 'client_comment', v_row.id::text);
  end if;
  return jsonb_build_object('id', v_row.id);
end
$$;

-- 7. Storage: a member reads a client send's sheet images (exports <tenant>/<project>/client-sheets/<send>/<file>) when
--    a client pinned a sheet of that send they can see (render_comment RLS: their company, the project in scope), so
--    the Client comments list can show the page with the pin. Every other exports object stays closed.
create policy storage_exports_client_sheet_comment_select on storage.objects
  for select to authenticated
  using (
    bucket_id = 'exports'
    and (storage.foldername(name))[1] = (select private.tenant_id())::text
    and (storage.foldername(name))[3] = 'client-sheets'
    and exists (
      select 1 from public.render_comment c
      where c.kind = 'client' and c.sheet_number is not null
        and c.tenant_id::text = (storage.foldername(name))[1]
        and c.project_id::text = (storage.foldername(name))[2]
        and c.sent_package_id::text = (storage.foldername(name))[4])
  );
