-- EZD-1413 (S21 Field measurements review: Controls "Approve | Updates the model with the field value; then lists every
-- conflict the change creates", "Reject with note | Keeps the model value; note goes back to the Foreman's field pack |
-- Note required"; Permissions "Approve or reject: Approve field measurements, plus edit lock (approving changes the
-- model)"; Events field.measurement_approved, field.measurement_rejected; Decisions 1, 2; AC-EZD-1413-1, -2;
-- vault/build/assumptions/EZD-1413.md Settled "field_measurement_review columns", "Reject to the Foreman", "Where the
-- screen opens", "What Approve changes").
--
-- 1. field_measurement_review: the office's decision on one field_measurement (one row per measurement). Members read
--    the rows of projects in their scope (EZD-006 template); rows are written only by decide_field_measurement (no
--    insert, update or delete policy, so RLS refuses member writes). No money fields.
-- 2. A tenth notification kind, field_measurement_rejected, sent to the Foreman who took the measurement with the
--    office's note (payload { object, note }), linked to the project's field pack.
-- 3. decide_field_measurement: Approve or Reject of one pending measurement. Approve needs the caller to hold the edit
--    lock at the epoch sent (the route saves the model change through save_objects first, under the same lock);
--    Reject needs a note of 1 to 1000 characters. Both need Approve field measurements and the project in scope. The
--    measurement's status is set, the review row written and the measurement's review item resolved, in one
--    transaction. A measurement already decided answers { status: 'decided' } and changes nothing.
-- 4. The field_measurements_received notification now opens the review screen (?review=field-measurements) instead of
--    the plan alone (Settled "Where the screen opens").

-- 1. The decision table.
create table public.field_measurement_review (
  id uuid primary key default gen_random_uuid(),
  measurement_id uuid not null unique references public.field_measurement (id) on delete cascade,
  tenant_id uuid not null references public.tenant (id) on delete cascade,
  project_id uuid not null,
  decision text not null check (decision in ('approved', 'rejected')),
  note text check (char_length(note) between 1 and 1000),
  reviewer uuid references public.app_user (id) on delete set null,
  decided_at timestamptz not null default clock_timestamp(),
  check (decision <> 'rejected' or note is not null),
  foreign key (project_id, tenant_id) references public.project (id, tenant_id) on delete cascade
);

create index field_measurement_review_tenant_id_idx on public.field_measurement_review (tenant_id);
create index field_measurement_review_project_idx on public.field_measurement_review (project_id, tenant_id);
create index field_measurement_review_reviewer_idx on public.field_measurement_review (reviewer)
  where reviewer is not null;

alter table public.field_measurement_review enable row level security;

create policy field_measurement_review_select on public.field_measurement_review for select to authenticated
  using (
    tenant_id = (select private.tenant_id())
    and ((select private.all_projects()) or project_id = any ((select private.listed_project_ids())::uuid[]))
  );

create policy field_measurement_review_api_gate on public.field_measurement_review as restrictive for all
  to authenticated
  using ((select private.require_api_gate())) with check ((select private.require_api_gate()));

grant select, insert, update, delete on public.field_measurement_review to authenticated;
grant select, insert, update, delete on public.field_measurement_review to service_role;

comment on table public.field_measurement_review is 'Data model entity: field_measurement_review (03d; EZD-1413)';

-- 2. The tenth notification kind.
alter table public.notification
  drop constraint notification_kind_check,
  add constraint notification_kind_check check (kind in (
    'client_response', 'field_conflict', 'field_measurements_received', 'render_finished', 'edit_request',
    'sync_conflict', 'cleanup_due', 'render_allowance_refilled', 'field_pack_issued', 'field_measurement_rejected'
  ));

alter table public.notification_setting
  drop constraint notification_setting_kind_check,
  add constraint notification_setting_kind_check check (kind in (
    'client_response', 'field_conflict', 'field_measurements_received', 'render_finished', 'edit_request',
    'sync_conflict', 'cleanup_due', 'render_allowance_refilled', 'field_pack_issued', 'field_measurement_rejected'
  ));

-- As 20261104094232_create_save_my_notification_settings.sql, with all ten kinds.
create or replace function public.save_my_notification_settings(p_settings jsonb)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_tenant uuid;
  v_user uuid;
  v_item jsonb;
  v_seen text[] := '{}';
  v_kinds text[] := array[
    'client_response', 'field_conflict', 'field_measurements_received', 'render_finished', 'edit_request',
    'sync_conflict', 'cleanup_due', 'render_allowance_refilled', 'field_pack_issued', 'field_measurement_rejected'
  ];
begin
  perform private.require_api_gate();
  v_tenant := private.tenant_id();
  v_user := private.app_user_id();
  if v_tenant is null or v_user is null then
    raise exception 'not_authorized' using errcode = '42501';
  end if;

  if p_settings is null or jsonb_typeof(p_settings) <> 'array'
    or jsonb_array_length(p_settings) <> array_length(v_kinds, 1) then
    raise exception 'invalid_input' using errcode = '22023';
  end if;

  for v_item in select e from jsonb_array_elements(p_settings) as e loop
    if jsonb_typeof(v_item) <> 'object'
      or coalesce(jsonb_typeof(v_item -> 'kind'), '') <> 'string'
      or not ((v_item ->> 'kind') = any (v_kinds))
      or coalesce(jsonb_typeof(v_item -> 'in_app'), '') <> 'boolean'
      or coalesce(jsonb_typeof(v_item -> 'email'), '') <> 'boolean'
      or (v_item ->> 'kind') = any (v_seen)
    then
      raise exception 'invalid_input' using errcode = '22023';
    end if;
    v_seen := v_seen || (v_item ->> 'kind');
  end loop;

  insert into public.notification_setting as s (tenant_id, user_id, kind, in_app, email, updated_at)
  select v_tenant, v_user, e ->> 'kind', (e ->> 'in_app')::boolean, (e ->> 'email')::boolean, now()
  from jsonb_array_elements(p_settings) as e
  on conflict (tenant_id, user_id, kind) do update
    set in_app = excluded.in_app, email = excluded.email, updated_at = now()
    where (s.in_app, s.email) is distinct from (excluded.in_app, excluded.email);
end
$$;

revoke all on function public.save_my_notification_settings(jsonb) from public, anon, service_role;
grant execute on function public.save_my_notification_settings(jsonb) to authenticated;

-- 3. Approve or Reject. p_decision is 'approved' or 'rejected'; p_object names the measured object in the Foreman's
-- notification (1 to 100 characters, Reject only); p_note is the office's note (Reject: required, 1 to 1000
-- characters). Answers { status: 'ok', decision, submitted_by, tenant_id } or { status: 'stale_lock_epoch' } (Approve without the
-- lock at p_lock_epoch) or { status: 'decided', decision } (already approved or rejected). Raises 42501 (no Approve
-- field measurements), P0002 (project not in scope or measurement not the project's) or 22023 (bad input).
create function public.decide_field_measurement(
  p_project uuid,
  p_measurement uuid,
  p_decision text,
  p_object text,
  p_note text,
  p_lock_epoch bigint
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_tenant uuid;
  v_user uuid;
  v_row public.field_measurement%rowtype;
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
  v_object text := nullif(btrim(coalesce(p_object, '')), '');
begin
  perform private.require_api_gate();
  select c.tenant_id, c.app_user_id into v_tenant, v_user
    from private.markup_caller(p_project, 'approve_field_measurements') c;

  if p_decision is null or p_decision not in ('approved', 'rejected')
    or (v_note is not null and char_length(v_note) > 1000)
    or (p_decision = 'rejected' and (v_note is null or v_object is null or char_length(v_object) > 100))
  then
    raise exception 'invalid_input' using errcode = '22023';
  end if;

  select * into v_row from public.field_measurement m
    where m.id = p_measurement and m.project_id = p_project and m.tenant_id = v_tenant
    for update;
  if v_row.id is null then
    raise exception 'measurement_not_found' using errcode = 'P0002';
  end if;
  if v_row.status <> 'pending' then
    return jsonb_build_object('status', 'decided', 'decision', v_row.status);
  end if;

  if p_decision = 'approved' and not private.markup_holds_lock(p_project, v_tenant, v_user, p_lock_epoch) then
    return jsonb_build_object('status', 'stale_lock_epoch');
  end if;

  update public.field_measurement m set status = p_decision where m.id = v_row.id;
  insert into public.field_measurement_review (measurement_id, tenant_id, project_id, decision, note, reviewer)
    values (v_row.id, v_tenant, p_project, p_decision, v_note, v_user);
  perform private.resolve_review_item(p_project, 'field_measure', 'measurement:' || v_row.id::text);

  -- Decision 2: the Foreman who sent it hears of a Reject, with the note, on the field pack.
  if p_decision = 'rejected' and v_row.submitted_by is not null and v_row.submitted_by <> v_user then
    perform private.create_notification(
      v_tenant, v_row.submitted_by, 'field_measurement_rejected', p_project,
      jsonb_build_object('object', v_object, 'note', v_note),
      '/projects/' || p_project::text || '/field'
    );
  end if;

  return jsonb_build_object('status', 'ok', 'decision', p_decision, 'submitted_by', v_row.submitted_by,
    'tenant_id', v_tenant);
end
$$;

revoke all on function public.decide_field_measurement(uuid, uuid, text, text, text, bigint) from public, anon;
grant execute on function public.decide_field_measurement(uuid, uuid, text, text, text, bigint) to authenticated;

-- 4. As 20261210100002_field_measure_actions.sql, with the measurement's notification opening the review screen.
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
        else '/projects/' || new.project_id::text end
    );
  end loop;

  return new;
end
$$;

revoke all on function private.apply_field_measurement() from public;
