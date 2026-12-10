-- EZD-1407 (S17 Send measurement, Flag conflict to office; AC-EZD-1407-1, AC-EZD-1407-2): the field actions that
-- write field_measurement (20261210100000) and field_pin (20261210100001). See the first file for the rules.

-- The new kind.
alter table public.offline_change
  drop constraint offline_change_kind_check,
  add constraint offline_change_kind_check check (
    kind in ('measurement', 'task_check', 'photo_pin', 'field_measure_send', 'task_photo', 'pdf_saved',
      'conflict_flag'));

-- As 20261208231100, with conflict_flag needing Flag conflict.
create or replace function private.field_action_permission(p_kind text)
returns text language sql immutable set search_path = '' as $$
  select case p_kind
    when 'task_check' then 'check_off_tasks'
    when 'photo_pin' then 'photo_notes'
    when 'task_photo' then 'photo_notes'
    when 'measurement' then 'send_field_measurement'
    when 'field_measure_send' then 'send_field_measurement'
    when 'pdf_saved' then 'view_projects'
    when 'conflict_flag' then 'flag_conflict'
  end;
$$;
revoke all on function private.field_action_permission(text) from public;

-- As 20261126120000, with conflict_flag among the kinds that carry a photo.
create or replace function private.field_photo_upload_allowed(p_name text)
returns boolean language plpgsql stable security definer set search_path = '' as $$
declare v_parts text[];
begin
  if p_name is null or p_name !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/field-photos/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(jpg|png)$' then
    return false;
  end if;
  v_parts := string_to_array(p_name, '/');
  if v_parts[1] is distinct from private.tenant_id()::text then return false; end if;
  if exists (select 1 from public.offline_change c where c.id = left(v_parts[4], 36)::uuid) then return false; end if;
  return private.field_action_refusal(v_parts[2]::uuid, 'photo_pin') is null
    or private.field_action_refusal(v_parts[2]::uuid, 'task_photo') is null
    or private.field_action_refusal(v_parts[2]::uuid, 'task_check') is null
    or private.field_action_refusal(v_parts[2]::uuid, 'measurement') is null
    or private.field_action_refusal(v_parts[2]::uuid, 'conflict_flag') is null;
end $$;
revoke all on function private.field_photo_upload_allowed(text) from public;
grant execute on function private.field_photo_upload_allowed(text) to authenticated;

-- Applies one recorded measurement (Send measurement) or conflict_flag (Flag conflict).
create function private.apply_field_measurement()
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

  -- The pack the phone was viewing: an issue of this project. Its version is the base when the phone names none.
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
    -- The prefix keeps it apart from a sent room set, whose item names its import job (EZD-1418).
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
      new.project_id, '{}'::jsonb, '/projects/' || new.project_id::text
    );
  end loop;

  return new;
end
$$;

revoke all on function private.apply_field_measurement() from public;

create trigger offline_change_apply_field_measurement
  after insert on public.offline_change
  for each row when (new.kind in ('measurement', 'conflict_flag'))
  execute function private.apply_field_measurement();
