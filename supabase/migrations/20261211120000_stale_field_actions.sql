-- EZD-1412 (S17 States "Revision conflict on reconnect: queued actions made against an older revision are flagged; a
-- sheet lists them with 'Resend against Rev N' or 'Discard' per item, and the office sees them as conflicts"; S17
-- Decision 7; S17 Events offline_change.conflicted; AC-EZD-1412-1 "An action queued on Rev 1 after Rev 2 issues is
-- flagged on reconnect"; vault/build/assumptions/EZD-1412.md Settled "What 'older revision' means", "Resend and
-- Discard").
--
-- 1. offline_change.status: applied (as before), conflicted (made on an older version: recorded, not applied),
--    discarded (the phone's Discard), resent (the phone's Resend recorded a new action in its place) or resolved (the
--    office's Mark resolved). current_version_id: the newest sent version when it was flagged.
-- 2. The four apply triggers fire only for an applied row.
-- 3. private.version_label: { kind: 'rev' | 'version', no } of a model_version (Rev N when it was issued as a permit
--    revision, else Version N), null when it has neither.
-- 4. sync_field_action gains p_replaces (the conflicted action a Resend replaces). The base is the version the phone
--    names, else the version of the pack issue its ops name (a pack stored before EZD-1412 names no version). An action
--    whose base was made before the project's newest sent version (is_sent) is recorded as conflicted: not
--    applied, a field_conflict review item 'change:<id>' opened, answered { status: 'conflicted', made, current,
--    currentVersionId }. A newer field_pack_issue on the same version is not older. pdf_saved (applies nothing) and
--    field_measure_send (S17b rooms, not made on a pack) are never flagged. A resend of a conflicted id answers
--    conflicted again (with duplicate: true, so the event is emitted once); once discarded, resent or resolved it answers duplicate, so the phone lets it go.
-- 5. discard_field_action: the phone's Discard of the caller's own conflicted action.
-- 6. resolve_field_conflict also takes a conflicted action's id (the office's Mark resolved).

-- 1.
alter table public.offline_change
  add column status text not null default 'applied'
    constraint offline_change_status_check
    check (status in ('applied', 'conflicted', 'discarded', 'resent', 'resolved')),
  add column current_version_id uuid references public.model_version (id) on delete set null;

create index offline_change_conflicted_idx on public.offline_change (project_id, queued_at)
  where status = 'conflicted';
create index offline_change_current_version_idx on public.offline_change (current_version_id)
  where current_version_id is not null;

-- 2.
drop trigger offline_change_apply_field_measure_send on public.offline_change;
create trigger offline_change_apply_field_measure_send
  after insert on public.offline_change
  for each row when (new.kind = 'field_measure_send' and new.status = 'applied')
  execute function private.apply_field_measure_send();

drop trigger offline_change_apply_field_task_action on public.offline_change;
create trigger offline_change_apply_field_task_action
  after insert on public.offline_change
  for each row when (new.kind in ('task_check', 'task_photo') and new.status = 'applied')
  execute function private.apply_field_task_action();

drop trigger offline_change_apply_field_measurement on public.offline_change;
create trigger offline_change_apply_field_measurement
  after insert on public.offline_change
  for each row when (new.kind in ('measurement', 'conflict_flag') and new.status = 'applied')
  execute function private.apply_field_measurement();

drop trigger offline_change_apply_photo_pin on public.offline_change;
create trigger offline_change_apply_photo_pin
  after insert on public.offline_change
  for each row when (new.kind = 'photo_pin' and new.status = 'applied')
  execute function private.apply_photo_pin();

-- 3.
create function private.version_label(p_version uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select case
    when r.rev_no is not null then jsonb_build_object('kind', 'rev', 'no', r.rev_no)
    when v.version_no is not null then jsonb_build_object('kind', 'version', 'no', v.version_no)
  end
  from public.model_version v
  left join public.permit_revision r on r.model_version_id = v.id
  where v.id = p_version;
$$;
revoke all on function private.version_label(uuid) from public;

-- 4.
drop function public.sync_field_action(uuid, uuid, text, text, jsonb, uuid, timestamptz, text);

create function public.sync_field_action(
  p_id uuid, p_project uuid, p_device text, p_kind text, p_ops jsonb, p_base_version uuid,
  p_queued_at timestamptz, p_photo text, p_replaces uuid default null)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare
  v_uuid constant text := '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$';
  v_refusal text; v_tenant uuid; v_user uuid; v_path text; v_meta jsonb; v_owner text; v_size text;
  v_old public.offline_change%rowtype; v_replaced public.offline_change%rowtype; v_synced timestamptz;
  v_base uuid := p_base_version; v_current uuid; v_status text := 'applied';
begin
  perform private.require_api_gate();
  v_refusal := private.field_action_refusal(p_project, p_kind);
  if v_refusal = 'permission_denied' then raise exception 'permission_denied' using errcode = '42501'; end if;
  if v_refusal = 'project_not_found' then raise exception 'project_not_found' using errcode = 'P0002'; end if;
  if v_refusal is not null or p_id is null or p_queued_at is null
    or p_ops is null or jsonb_typeof(p_ops) <> 'object' or octet_length(p_ops::text) > 65536
    or p_device is null or p_device !~ v_uuid
    or (p_photo is not null and p_photo not in ('jpg', 'png'))
    or (p_kind = 'photo_pin' and p_photo is null)
    or p_replaces = p_id then
    raise exception 'invalid_input' using errcode = '22023';
  end if;
  v_tenant := private.tenant_id();
  v_user := private.app_user_id();

  select * into v_old from public.offline_change c where c.id = p_id;
  if found then
    if v_old.tenant_id = v_tenant and v_old.app_user_id = v_user and v_old.project_id = p_project
      and v_old.kind = p_kind then
      if v_old.status = 'conflicted' then
        return jsonb_build_object('status', 'conflicted', 'syncedAt', v_old.synced_at, 'tenantId', v_tenant,
          'made', private.version_label(v_old.base_version_id),
          'current', private.version_label(v_old.current_version_id),
          'currentVersionId', v_old.current_version_id, 'duplicate', true);
      end if;
      return jsonb_build_object('status', 'duplicate', 'syncedAt', v_old.synced_at, 'tenantId', v_tenant);
    end if;
    raise exception 'invalid_input' using errcode = '22023';
  end if;

  if p_base_version is not null and not exists (
      select 1 from public.model_version v
      where v.id = p_base_version and v.project_id = p_project and v.tenant_id = v_tenant) then
    raise exception 'invalid_input' using errcode = '22023';
  end if;

  -- The conflicted action a Resend replaces: the caller's own, of this project and kind.
  if p_replaces is not null then
    select * into v_replaced from public.offline_change c where c.id = p_replaces for update;
    if not found or v_replaced.tenant_id <> v_tenant or v_replaced.app_user_id <> v_user
      or v_replaced.project_id <> p_project or v_replaced.kind <> p_kind then
      raise exception 'invalid_input' using errcode = '22023';
    end if;
  end if;

  if p_photo is not null then
    v_path := v_tenant::text || '/' || p_project::text || '/field-photos/' || p_id::text || '.' || p_photo;
    begin
      select o.metadata, o.owner_id into strict v_meta, v_owner
      from storage.objects o where o.bucket_id = 'media' and o.name = v_path;
    exception when no_data_found or too_many_rows then
      raise exception 'photo_missing' using errcode = 'P0001';
    end;
    v_size := v_meta ->> 'size';
    if coalesce(v_meta ->> 'mimetype', '') <> (case p_photo when 'jpg' then 'image/jpeg' else 'image/png' end)
      or v_size is null or v_size !~ '^[0-9]{1,10}$'
      or v_size::bigint < 1 or v_size::bigint > 5000000
      or v_owner is distinct from auth.uid()::text then
      raise exception 'photo_missing' using errcode = 'P0001';
    end if;
  end if;

  if p_kind not in ('pdf_saved', 'field_measure_send') then
    -- A pack stored before EZD-1412 names no version: the version of the issue its ops name.
    if v_base is null and coalesce(p_ops ->> 'issueId', '') ~ v_uuid then
      select i.model_version_id into v_base from public.field_pack_issue i
      where i.id = (p_ops ->> 'issueId')::uuid and i.project_id = p_project and i.tenant_id = v_tenant;
    end if;
    if v_base is not null then
      -- Versions are checkpoints in time: the base is older when the newest sent version was made after it. A pack
      -- issued on a checkpoint made after that send (issue_field_pack takes the newest version) is not older.
      select v.id into v_current from public.model_version v
      where v.project_id = p_project and v.tenant_id = v_tenant and v.is_sent
      order by v.created_at desc, v.id desc
      limit 1;
      if v_current is not null and v_current <> v_base and exists (
          select 1 from public.model_version b, public.model_version c
          where b.id = v_base and c.id = v_current and b.created_at < c.created_at) then
        v_status := 'conflicted';
      end if;
    end if;
  end if;

  insert into public.offline_change
    (id, tenant_id, project_id, app_user_id, device_id, kind, base_version_id, ops, photo_path, queued_at, status,
     current_version_id)
  values
    (p_id, v_tenant, p_project, v_user, p_device, p_kind, v_base, p_ops, v_path,
     least(p_queued_at, now()), v_status, case when v_status = 'conflicted' then v_current end)
  returning synced_at into v_synced;

  if p_replaces is not null and v_replaced.status = 'conflicted' then
    update public.offline_change c set status = 'resent' where c.id = p_replaces;
    perform private.resolve_review_item(p_project, 'field_conflict', 'change:' || p_replaces::text);
  end if;

  if v_status = 'conflicted' then
    perform private.add_review_item(p_project, 'field_conflict', 'change:' || p_id::text);
    return jsonb_build_object('status', 'conflicted', 'syncedAt', v_synced, 'tenantId', v_tenant,
      'made', private.version_label(v_base), 'current', private.version_label(v_current),
      'currentVersionId', v_current);
  end if;
  return jsonb_build_object('status', 'synced', 'syncedAt', v_synced, 'tenantId', v_tenant);
end $$;
revoke all on function public.sync_field_action(uuid, uuid, text, text, jsonb, uuid, timestamptz, text, uuid)
  from public, anon, service_role;
grant execute on function public.sync_field_action(uuid, uuid, text, text, jsonb, uuid, timestamptz, text, uuid)
  to authenticated;

-- 5. Discard: the caller's own conflicted action of this project and kind (the kind's switch, as the send). Answers
-- { status: 'discarded' }, or { status: <its status> } when it was already discarded, resent or resolved (the office
-- resolved it first): either way the phone lets it go. Gate; no switch 42501; project out of scope, or no such action
-- of the caller's, P0002.
create function public.discard_field_action(p_project uuid, p_id uuid, p_kind text)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_refusal text; v_row public.offline_change%rowtype;
begin
  perform private.require_api_gate();
  v_refusal := private.field_action_refusal(p_project, p_kind);
  if v_refusal = 'permission_denied' then raise exception 'permission_denied' using errcode = '42501'; end if;
  if v_refusal is not null then raise exception 'project_not_found' using errcode = 'P0002'; end if;
  select * into v_row from public.offline_change c
    where c.id = p_id and c.project_id = p_project and c.tenant_id = private.tenant_id()
      and c.app_user_id = private.app_user_id() and c.kind = p_kind
    for update;
  if v_row.id is null then
    raise exception 'action_not_found' using errcode = 'P0002';
  end if;
  if v_row.status <> 'conflicted' then
    return jsonb_build_object('status', v_row.status);
  end if;
  update public.offline_change c set status = 'discarded' where c.id = v_row.id;
  perform private.resolve_review_item(p_project, 'field_conflict', 'change:' || v_row.id::text);
  return jsonb_build_object('status', 'discarded');
end $$;
revoke all on function public.discard_field_action(uuid, uuid, text) from public, anon, service_role;
grant execute on function public.discard_field_action(uuid, uuid, text) to authenticated;

-- 6. As 20261211090000_field_conflicts_list.sql section 1; an id that is not a conflict pin may be a conflicted action
-- of the project, which Mark resolved sets resolved (its review item closes). One already discarded, resent or
-- resolved answers { status: 'resolved' }.
create or replace function public.resolve_field_conflict(p_project uuid, p_pin uuid)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_tenant uuid;
  v_row public.field_pin%rowtype;
  v_change public.offline_change%rowtype;
begin
  perform private.require_api_gate();
  select c.tenant_id into v_tenant from private.markup_caller(p_project, 'edit_model') c;

  select * into v_row from public.field_pin f
    where f.id = p_pin and f.project_id = p_project and f.tenant_id = v_tenant and f.kind = 'conflict'
    for update;
  if v_row.id is null then
    select * into v_change from public.offline_change c
      where c.id = p_pin and c.project_id = p_project and c.tenant_id = v_tenant and c.status <> 'applied'
      for update;
    if v_change.id is null then
      raise exception 'conflict_not_found' using errcode = 'P0002';
    end if;
    if v_change.status <> 'conflicted' then
      return jsonb_build_object('status', 'resolved');
    end if;
    update public.offline_change c set status = 'resolved' where c.id = v_change.id;
    perform private.resolve_review_item(p_project, 'field_conflict', 'change:' || v_change.id::text);
    return jsonb_build_object('status', 'ok');
  end if;
  if v_row.status = 'resolved' then
    return jsonb_build_object('status', 'resolved');
  end if;

  update public.field_pin f set status = 'resolved' where f.id = v_row.id;
  perform private.resolve_review_item(p_project, 'field_conflict', v_row.id::text);
  return jsonb_build_object('status', 'ok');
end
$$;
