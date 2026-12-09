-- EZD-1112 (S08b Controls "Add comment pin: Next click on the image drops a numbered pin and opens a comment box. Pins
-- numbered in order. Internal pins are never shown to the client", "Comment pin: Click opens popover: author, time,
-- text", "Resolve / delete comment: Mark resolved or delete. Author or Edit model"; S08b Permissions "Add comment pin:
-- View projects. No edit lock needed"; S08b Decision 8; AC-EZD-1112-1 "A pin added by a view-only user saves";
-- vault/build/assumptions/EZD-1112.md Settled "Pins": "pin_xy as fractions 0-1 of the image, numbered by creation order
-- per render. Insert needs View projects and no lock; resolve or delete: the author, or Edit model; delete is a hard
-- delete. ... render.comment_created goes to the event log only"; CLAUDE.md rule 4).
--
-- The write path of public.render_comment (20261206220001_render_comment.sql). RLS keeps no member write policy on the
-- table; these definer functions are the only member path, as public.update_render_label is for render:
-- 1. public.create_render_comment: a member with View projects and the render's project in scope adds an internal pin
--    at (x, y), fractions 0-1 of the image, authored by the caller. The company and project come from the render row.
--    No edit lock is read. The row render.comment_created is written to the event log in the same transaction.
-- 2. public.set_render_comment_resolved: the author, or a member with Edit model, marks a pin resolved or open.
-- 3. public.delete_render_comment: the same people delete a pin (a hard delete).
-- Pin numbers are not stored: the read numbers a render's pins by (created_at, id), server/renders/comments.ts.

-- The calling member: gate, company, user, membership, live session and View projects; refused with 42501.
create function private.render_comment_member()
returns uuid
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_tenant uuid;
  v_membership uuid;
begin
  perform private.require_api_gate();
  v_tenant := private.tenant_id();
  v_membership := nullif(auth.jwt() ->> 'membership_id', '')::uuid;
  if v_tenant is null or private.app_user_id() is null or v_membership is null
    or not private.session_is_live()
    or not exists (
      select 1 from public.user_permission up
      where up.membership_id = v_membership
        and up.tenant_id = v_tenant
        and up.permission_key = 'view_projects'
        and up.granted
    )
  then
    raise exception 'permission_denied' using errcode = '42501';
  end if;
  return v_membership;
end
$$;
revoke all on function private.render_comment_member() from public;

-- The pin, locked, when the caller may resolve or delete it: its company, its project in scope, and the caller is its
-- author or holds Edit model. Not found (P0002) when it is not the caller's to see; 42501 when seen but not theirs.
create function private.render_comment_moderated(p_comment uuid)
returns public.render_comment
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_membership uuid;
  v_row public.render_comment;
begin
  v_membership := private.render_comment_member();
  if p_comment is null then
    raise exception 'comment_not_found' using errcode = 'P0002';
  end if;
  select * into v_row from public.render_comment c
  where c.id = p_comment and c.tenant_id = private.tenant_id()
  for update;
  if not found or not private.can_see_project(v_row.project_id) then
    raise exception 'comment_not_found' using errcode = 'P0002';
  end if;
  if v_row.author_user_id is distinct from private.app_user_id() and not exists (
    select 1 from public.user_permission up
    where up.membership_id = v_membership
      and up.tenant_id = v_row.tenant_id
      and up.permission_key = 'edit_model'
      and up.granted
  ) then
    raise exception 'permission_denied' using errcode = '42501';
  end if;
  return v_row;
end
$$;
revoke all on function private.render_comment_moderated(uuid) from public;

create function public.create_render_comment(
  p_render uuid,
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
  v_render public.render;
  v_text text;
  v_row public.render_comment;
begin
  perform private.require_api_gate();
  perform private.render_comment_member();
  if p_render is null then
    raise exception 'render_not_found' using errcode = 'P0002';
  end if;
  select * into v_render from public.render r where r.id = p_render and r.tenant_id = private.tenant_id();
  if not found or not private.can_see_project(v_render.project_id) then
    raise exception 'render_not_found' using errcode = 'P0002';
  end if;
  v_text := btrim(coalesce(p_text, ''));
  if char_length(v_text) < 1 or char_length(v_text) > 4000
    or p_x is null or p_y is null -- NaN sorts above 1 in Postgres, so the range test refuses it
    or p_x < 0 or p_x > 1 or p_y < 0 or p_y > 1
  then
    raise exception 'invalid_input' using errcode = '22023';
  end if;

  insert into public.render_comment (tenant_id, project_id, render_id, pin_xy, kind, author_user_id, text)
  values (v_render.tenant_id, v_render.project_id, v_render.id, array[p_x, p_y], 'internal', private.app_user_id(),
    v_text)
  returning * into v_row;

  perform private.write_event_log('render.comment_created', 'project', v_render.project_id,
    jsonb_build_object('renderId', v_render.id, 'commentId', v_row.id), null);

  return jsonb_build_object('id', v_row.id, 'created_at', v_row.created_at);
end
$$;
revoke all on function public.create_render_comment(uuid, double precision, double precision, text)
  from public, anon, service_role;
grant execute on function public.create_render_comment(uuid, double precision, double precision, text)
  to authenticated;

create function public.set_render_comment_resolved(p_comment uuid, p_resolved boolean)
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
  return jsonb_build_object('id', v_row.id, 'resolved', p_resolved);
end
$$;
revoke all on function public.set_render_comment_resolved(uuid, boolean) from public, anon, service_role;
grant execute on function public.set_render_comment_resolved(uuid, boolean) to authenticated;

create function public.delete_render_comment(p_comment uuid)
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
  return jsonb_build_object('id', v_row.id);
end
$$;
revoke all on function public.delete_render_comment(uuid) from public, anon, service_role;
grant execute on function public.delete_render_comment(uuid) to authenticated;
