-- EZD-1410 (S17 Tab: Photo "Camera capture, then tap the plan to pin, then add a note"; Photo pin "Tap opens photo +
-- note"; AC-EZD-1410-1 "A pin placed offline syncs with its photo"; vault/build/assumptions/EZD-1410.md Settled
-- "Capture and pin"): a recorded photo_pin field action (EZD-1402; Photo notes) writes one field_pin of kind note
-- (20261210100001) in the same transaction as the record. sync_field_action already refuses a photo_pin without a
-- stored photo, so the pin always carries its photo.
-- Ops: { issueId: uuid | null, roomId: uuid | null, xy: { x, y }, note: string (1 to 1000) | null }, nothing else.
-- xy is model inches (y up), as a conflict pin's. issueId, when given, is the pack the phone was viewing and must be
-- an issue of this project; its version is the base when the phone names none. Bad ops are refused (22023) and
-- nothing is recorded. Nothing here writes model_object or model_version. No notification (the spec names none).
create function private.apply_photo_pin()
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
  v_version uuid := new.base_version_id;
begin
  if not private.field_point_ok(v_ops -> 'xy')
    or (jsonb_typeof(v_ops -> 'issueId') = 'string') is not true and (v_ops -> 'issueId') is distinct from 'null'::jsonb
    or (jsonb_typeof(v_ops -> 'roomId') = 'string') is not true and (v_ops -> 'roomId') is distinct from 'null'::jsonb
    or (jsonb_typeof(v_ops -> 'note') = 'string') is not true and (v_ops -> 'note') is distinct from 'null'::jsonb
    or coalesce(v_ops ->> 'issueId', '00000000-0000-0000-0000-000000000000') !~ v_uuid
    or coalesce(v_ops ->> 'roomId', '00000000-0000-0000-0000-000000000000') !~ v_uuid
    or char_length(coalesce(v_ops ->> 'note', 'x')) not between 1 and 1000
    or (v_ops - array['issueId', 'roomId', 'xy', 'note']) <> '{}'::jsonb
    or new.photo_path is null
  then
    raise exception 'invalid_input' using errcode = '22023';
  end if;

  if v_ops ->> 'issueId' is not null then
    select i.id, coalesce(v_version, i.model_version_id) into v_issue, v_version
    from public.field_pack_issue i
    where i.id = (v_ops ->> 'issueId')::uuid and i.project_id = new.project_id and i.tenant_id = new.tenant_id;
    if v_issue is null then
      raise exception 'invalid_input' using errcode = '22023';
    end if;
  end if;

  insert into public.field_pin
    (tenant_id, project_id, xy, room_id, object_id, kind, photo_path, note, created_by, created_at, base_version_id,
     field_pack_issue_id, change_id)
  values
    (new.tenant_id, new.project_id,
     jsonb_build_object('x', (v_ops -> 'xy' ->> 'x')::numeric, 'y', (v_ops -> 'xy' ->> 'y')::numeric),
     (v_ops ->> 'roomId')::uuid, null, 'note', new.photo_path, v_ops ->> 'note', new.app_user_id, new.queued_at,
     v_version, v_issue, new.id);

  return new;
end
$$;

revoke all on function private.apply_photo_pin() from public;

create trigger offline_change_apply_photo_pin
  after insert on public.offline_change
  for each row when (new.kind = 'photo_pin')
  execute function private.apply_photo_pin();
