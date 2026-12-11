-- EZD-1414 (04 Header card "N to review" pill: "Opens a review list: ... field conflicts ..."; S17 Flag conflict to office
-- "Creates a conflict flag ... notifies office"; AC-EZD-1414-1 "A flagged conflict appears in the review pill and opens
-- its location"; vault/build/assumptions/EZD-1414.md Settled "The list", "How a conflict leaves the list").
--
-- 1. resolve_field_conflict: Mark resolved on one open conflict pin. Needs Edit model and the project in scope; no edit
--    lock (a field conflict is not a model edit; S22 Permissions precedent, Round 24 #16). Sets the pin's status
--    resolved and resolves its review item (opened by private.apply_field_measurement with the bare pin id), so the
--    pill's count drops (project.open_items_count is kept by the review_item trigger). A pin already resolved answers
--    { status: 'resolved' } and changes nothing.
-- 2. The field_conflict notification now opens the Field conflicts list (?review=field-conflicts) instead of the plan
--    alone (Settled "The list").

-- 1. Mark resolved. Answers { status: 'ok' } or { status: 'resolved' } (already resolved). Raises 42501 (no Edit model),
-- P0002 (project not in scope, or the pin is not one of the project's conflict pins).
create function public.resolve_field_conflict(p_project uuid, p_pin uuid)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_tenant uuid;
  v_row public.field_pin%rowtype;
begin
  perform private.require_api_gate();
  select c.tenant_id into v_tenant from private.markup_caller(p_project, 'edit_model') c;

  select * into v_row from public.field_pin f
    where f.id = p_pin and f.project_id = p_project and f.tenant_id = v_tenant and f.kind = 'conflict'
    for update;
  if v_row.id is null then
    raise exception 'conflict_not_found' using errcode = 'P0002';
  end if;
  if v_row.status = 'resolved' then
    return jsonb_build_object('status', 'resolved');
  end if;

  update public.field_pin f set status = 'resolved' where f.id = v_row.id;
  perform private.resolve_review_item(p_project, 'field_conflict', v_row.id::text);
  return jsonb_build_object('status', 'ok');
end
$$;

revoke all on function public.resolve_field_conflict(uuid, uuid) from public, anon;
grant execute on function public.resolve_field_conflict(uuid, uuid) to authenticated;

-- 2. As 20261210200000_field_measurement_review.sql section 4, with the conflict's notification opening the Field
-- conflicts list.
create or replace function private.apply_field_measurement()
returns trigger
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_uuid constant text := '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$';
  v_ops jsonb := new.ops;
  v_issue uuid;
  v_version uuid;
  v_room uuid;
  v_object uuid;
  v_measured numeric;
  v_drawing numeric;
  v_note text;
  v_id uuid;
  v_member record;
  v_measurement boolean := new.kind = 'measurement';
begin
  if coalesce(v_ops ->> 'issueId', '') !~ v_uuid
    or not private.field_point_ok(v_ops -> 'a') or not private.field_point_ok(v_ops -> 'b')
    or jsonb_typeof(v_ops -> 'measured') is distinct from 'number'
    or jsonb_typeof(v_ops -> 'drawing') is distinct from 'number'
    or (jsonb_typeof(v_ops -> 'roomId') = 'string') is not true and (v_ops -> 'roomId') is distinct from 'null'::jsonb
    or (jsonb_typeof(v_ops -> 'objectId') = 'string') is not true and (v_ops -> 'objectId') is distinct from 'null'::jsonb
    or (jsonb_typeof(v_ops -> 'note') = 'string') is not true and (v_ops -> 'note') is distinct from 'null'::jsonb
    or coalesce(v_ops ->> 'roomId', '00000000-0000-0000-0000-000000000000') !~ v_uuid
    or coalesce(v_ops ->> 'objectId', '00000000-0000-0000-0000-000000000000') !~ v_uuid
    or char_length(coalesce(v_ops ->> 'note', 'x')) not between 1 and 1000
    or (v_ops - array['issueId', 'roomId', 'objectId', 'a', 'b', 'measured', 'drawing', 'note']) <> '{}'::jsonb
  then
    raise exception 'invalid_input' using errcode = '22023';
  end if;
  v_measured := (v_ops ->> 'measured')::numeric;
  v_drawing := (v_ops ->> 'drawing')::numeric;
  if v_measured <= 0 or v_measured > 100000 or v_drawing < 0 or v_drawing > 100000 then
    raise exception 'invalid_input' using errcode = '22023';
  end if;

  select i.id, i.model_version_id into v_issue, v_version
  from public.field_pack_issue i
  where i.id = (v_ops ->> 'issueId')::uuid and i.project_id = new.project_id and i.tenant_id = new.tenant_id;
  if v_issue is null then
    raise exception 'invalid_input' using errcode = '22023';
  end if;
  v_version := coalesce(new.base_version_id, v_version);
  v_room := (v_ops ->> 'roomId')::uuid;
  v_object := (v_ops ->> 'objectId')::uuid;
  v_note := v_ops ->> 'note';

  if v_measurement then
    insert into public.field_measurement
      (tenant_id, project_id, object_id, room_id, point_a, point_b, measured_value, drawing_value, photo_path,
       note, submitted_by, submitted_at, base_version_id, field_pack_issue_id, change_id)
    values
      (new.tenant_id, new.project_id, v_object, v_room, v_ops -> 'a', v_ops -> 'b', v_measured, v_drawing,
       new.photo_path, v_note, new.app_user_id, new.queued_at, v_version, v_issue, new.id)
    returning id into v_id;
    perform private.add_review_item(new.project_id, 'field_measure', 'measurement:' || v_id::text);
  else
    insert into public.field_pin
      (tenant_id, project_id, xy, room_id, object_id, kind, photo_path, note, measured, drawing, delta,
       created_by, created_at, base_version_id, field_pack_issue_id, change_id)
    values
      (new.tenant_id, new.project_id,
       jsonb_build_object(
         'x', ((v_ops -> 'a' ->> 'x')::numeric + (v_ops -> 'b' ->> 'x')::numeric) / 2,
         'y', ((v_ops -> 'a' ->> 'y')::numeric + (v_ops -> 'b' ->> 'y')::numeric) / 2),
       v_room, v_object, 'conflict', new.photo_path, v_note, v_measured, v_drawing, v_measured - v_drawing,
       new.app_user_id, new.queued_at, v_version, v_issue, new.id)
    returning id into v_id;
    perform private.add_review_item(new.project_id, 'field_conflict', v_id::text);
  end if;

  for v_member in
    select distinct m.user_id
    from public.membership m
    join public.user_permission up
      on up.membership_id = m.id and up.tenant_id = m.tenant_id
     and up.permission_key = (case when v_measurement then 'approve_field_measurements' else 'edit_model' end)
     and up.granted
    where m.tenant_id = new.tenant_id and m.status = 'active' and m.user_id <> new.app_user_id
  loop
    perform private.create_notification(
      new.tenant_id, v_member.user_id,
      case when v_measurement then 'field_measurements_received' else 'field_conflict' end,
      new.project_id, '{}'::jsonb,
      case when v_measurement
        then '/projects/' || new.project_id::text || '?review=field-measurements'
        else '/projects/' || new.project_id::text || '?review=field-conflicts' end
    );
  end loop;

  return new;
end
$$;

revoke all on function private.apply_field_measurement() from public;
