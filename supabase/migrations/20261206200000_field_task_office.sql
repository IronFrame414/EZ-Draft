-- EZD-1420 (S22 Field tasks Controls "Add task / Delete / drag to reorder: Manual edits within a phase. Edit field
-- tasks"; "Task text (EN): Editable English text"; "Linked objects: Pick objects on the canvas to tie to the task";
-- "Publish selected / Publish all: Marks drafts as published tasks"; Permissions "Draft, edit, reorder, delete,
-- publish tasks ...: Edit field tasks. No edit lock needed"; Validation "a task needs text"; Q-0121 the office stays
-- English): the office's writes to field_task, five definer functions under the member's session.
--
-- field_task keeps its RLS (select by project scope, no member write policy, 20261121150000); these functions are
-- the only member write paths besides the phone's (20261126120000). Each one: the API gate; no claim or no Edit
-- field tasks 42501; project out of scope P0002 project_not_found; no such task in the project P0002 task_not_found;
-- bad input 22023. Every write is filtered by the caller's company and the project, so another company's ids change
-- nothing. A task the office adds is a draft with no job (assumptions EZD-1420), so a later AI draft replaces it like
-- the AI's own drafts. Positions count within a room's phase (field-task-draft-run.ts). No money fields.

-- The caller's company after the gate and the Edit field tasks check; raises as above. Called only from the
-- functions below (as their owner), so no member may call it directly.
create function public.field_task_office_check(p_project uuid)
returns uuid language plpgsql stable security definer set search_path = '' as $$
declare
  v_tenant uuid; v_membership uuid;
begin
  perform private.require_api_gate();
  v_tenant := private.tenant_id();
  v_membership := nullif(auth.jwt() ->> 'membership_id', '')::uuid;
  if v_tenant is null or private.app_user_id() is null or v_membership is null or not exists (
      select 1 from public.user_permission up
      where up.membership_id = v_membership and up.tenant_id = v_tenant
        and up.permission_key = 'edit_field_tasks' and up.granted) then
    raise exception 'permission_denied' using errcode = '42501';
  end if;
  if p_project is null or not private.can_see_project(p_project) then
    raise exception 'project_not_found' using errcode = 'P0002';
  end if;
  return v_tenant;
end $$;
revoke all on function public.field_task_office_check(uuid) from public, anon, authenticated, service_role;

-- add_field_task: Add task. A draft at the end of the room's phase. Returns the new task's id.
create function public.add_field_task(
  p_project uuid, p_room_id uuid, p_room text, p_phase text, p_phase_position integer, p_text text)
returns uuid language plpgsql volatile security definer set search_path = '' as $$
declare
  v_tenant uuid; v_text text; v_phase text; v_room text; v_position integer; v_id uuid;
begin
  perform private.require_api_gate();
  v_tenant := public.field_task_office_check(p_project);
  v_text := btrim(coalesce(p_text, ''));
  v_phase := btrim(coalesce(p_phase, ''));
  v_room := btrim(coalesce(p_room, ''));
  if length(v_text) = 0 or length(v_text) > 1000 or length(v_phase) = 0 or length(v_phase) > 60
      or length(v_room) > 120 or p_phase_position is null or p_phase_position < 0
      or p_phase_position > 100 then
    raise exception 'invalid_input' using errcode = '22023';
  end if;
  select coalesce(max(t.position) + 1, 0) into v_position from public.field_task t
  where t.tenant_id = v_tenant and t.project_id = p_project
    and t.room_id is not distinct from p_room_id and lower(t.phase) = lower(v_phase);
  insert into public.field_task (tenant_id, project_id, room_id, room, phase, phase_position, position, text_en)
  values (v_tenant, p_project, p_room_id, v_room, v_phase, p_phase_position, v_position, v_text)
  returning id into v_id;
  return v_id;
end $$;
revoke all on function public.add_field_task(uuid, uuid, text, text, integer, text) from public, anon, service_role;
grant execute on function public.add_field_task(uuid, uuid, text, text, integer, text) to authenticated;

-- update_field_task: the inspector's English text and linked objects (a null argument leaves that field as it is).
-- Linked objects are model object ids, at most 200.
create function public.update_field_task(p_project uuid, p_task uuid, p_text text, p_links jsonb)
returns void language plpgsql volatile security definer set search_path = '' as $$
declare
  v_tenant uuid; v_text text;
begin
  perform private.require_api_gate();
  v_tenant := public.field_task_office_check(p_project);
  if p_text is not null then
    v_text := btrim(p_text);
    if length(v_text) = 0 or length(v_text) > 1000 then
      raise exception 'invalid_input' using errcode = '22023';
    end if;
  end if;
  if p_links is not null and (jsonb_typeof(p_links) <> 'array' or jsonb_array_length(p_links) > 200
      or exists (select 1 from jsonb_array_elements(p_links) e
                 where jsonb_typeof(e) <> 'string' or length(e #>> '{}') not between 1 and 64)) then
    raise exception 'invalid_input' using errcode = '22023';
  end if;
  update public.field_task t
    set text_en = coalesce(v_text, t.text_en),
        linked_objects = coalesce(p_links, t.linked_objects)
  where t.id = p_task and t.tenant_id = v_tenant and t.project_id = p_project;
  if not found then
    raise exception 'task_not_found' using errcode = 'P0002';
  end if;
end $$;
revoke all on function public.update_field_task(uuid, uuid, text, jsonb) from public, anon, service_role;
grant execute on function public.update_field_task(uuid, uuid, text, jsonb) to authenticated;

-- move_field_task: drag to reorder. Puts the task at p_position (clamped) among the tasks of its room's phase and
-- numbers them 0, 1, 2 … in the new order.
create function public.move_field_task(p_project uuid, p_task uuid, p_position integer)
returns void language plpgsql volatile security definer set search_path = '' as $$
declare
  v_tenant uuid; v_row public.field_task%rowtype; v_ids uuid[];
begin
  perform private.require_api_gate();
  v_tenant := public.field_task_office_check(p_project);
  if p_position is null or p_position < 0 then
    raise exception 'invalid_input' using errcode = '22023';
  end if;
  select * into v_row from public.field_task t
  where t.id = p_task and t.tenant_id = v_tenant and t.project_id = p_project
  for update;
  if not found then
    raise exception 'task_not_found' using errcode = 'P0002';
  end if;
  select coalesce(array_agg(t.id order by t.position, t.id), '{}') into v_ids from public.field_task t
  where t.tenant_id = v_tenant and t.project_id = p_project and t.id <> p_task
    and t.room_id is not distinct from v_row.room_id and lower(t.phase) = lower(v_row.phase);
  v_ids := v_ids[1:least(p_position, cardinality(v_ids))] || p_task
    || v_ids[least(p_position, cardinality(v_ids)) + 1:cardinality(v_ids)];
  update public.field_task t
    set position = o.ord - 1
  from unnest(v_ids) with ordinality as o(id, ord)
  where t.id = o.id and t.tenant_id = v_tenant and t.project_id = p_project and t.position <> o.ord - 1;
end $$;
revoke all on function public.move_field_task(uuid, uuid, integer) from public, anon, service_role;
grant execute on function public.move_field_task(uuid, uuid, integer) to authenticated;

-- delete_field_task: Delete.
create function public.delete_field_task(p_project uuid, p_task uuid)
returns void language plpgsql volatile security definer set search_path = '' as $$
declare
  v_tenant uuid;
begin
  perform private.require_api_gate();
  v_tenant := public.field_task_office_check(p_project);
  delete from public.field_task t where t.id = p_task and t.tenant_id = v_tenant and t.project_id = p_project;
  if not found then
    raise exception 'task_not_found' using errcode = 'P0002';
  end if;
end $$;
revoke all on function public.delete_field_task(uuid, uuid) from public, anon, service_role;
grant execute on function public.delete_field_task(uuid, uuid) to authenticated;

-- publish_field_tasks: Publish selected (p_ids) or Publish all drafts (p_ids null). Only drafts change; returns how
-- many were published.
create function public.publish_field_tasks(p_project uuid, p_ids uuid[])
returns integer language plpgsql volatile security definer set search_path = '' as $$
declare
  v_tenant uuid; v_count integer;
begin
  perform private.require_api_gate();
  v_tenant := public.field_task_office_check(p_project);
  if p_ids is not null and cardinality(p_ids) > 2000 then
    raise exception 'invalid_input' using errcode = '22023';
  end if;
  update public.field_task t set status = 'published'
  where t.tenant_id = v_tenant and t.project_id = p_project and t.status = 'draft'
    and (p_ids is null or t.id = any (p_ids));
  get diagnostics v_count = row_count;
  return v_count;
end $$;
revoke all on function public.publish_field_tasks(uuid, uuid[]) from public, anon, service_role;
grant execute on function public.publish_field_tasks(uuid, uuid[]) to authenticated;
