-- EZD-3135a (2.5D build spec "Selections and materials": the client's selection fills the slot, and "what the client
-- approves matches what was modeled"; AC-EZD-3135a-1..3; CLAUDE.md rule 4; vault/build/assumptions/EZD-3135a.md).
-- Approval by surface, next to the approval by offer (20261129120000_selection.sql), which is unchanged.
--
-- 1. sent_package.shared may hold `surfaces`: the surfaces of the send's frozen version that hold a selection, frozen
--    once per client send, each { objectId, slotKey, room, label, selectionId, name, kind, swatch, thumbPath }:
--      objectId, slotKey  the model object and its slot key, as the office Material section keys them (EZD-3125
--                         object-slots.ts: the slot key, or faces.<face>.<band id> / faceAreas.<face>.<area id>)
--      room, label        the plain surface label the server built (the room's name or null, and the part)
--      selectionId        the selection the frozen version's slot holds
--      name, kind         the selection's name and kind (material_selection)
--      swatch, thumbPath  a color's hex, or the image path of the other kinds (either may be null)
--    The exact key list is checked here, so no cost, price, supplier or link field can ride in a surface.
-- 2. public.surface_approval: one row per (send, object, slot), naming the selection approved. Table access as
--    public.selection: default grants, one deny-all policy plus the API gate. The client writes only through
--    approve_surface; members read only through project_surface_approvals. No foreign key on selection_id: the frozen
--    send outlives edits and deletes of the selection.
-- 3. public.freeze_send_surfaces(send, surfaces), authenticated: sendToClient calls it right after send_to_client,
--    before the email, as mark_send_allowance_summary (20261211170003) does (send_to_client is not restated). Only a
--    member with Send to client, on a client send they made in the last 15 minutes that has no surfaces yet. Each
--    entry names an object and a slot, with the server's room and label; the function reads the selection from the
--    send's own frozen version (model_version.model_json) and the project's material_selection row, so the list is
--    what was modeled at send. An entry whose slot is empty there, whose object is gone or demo, or whose selection
--    is not a row of the project, is left out; a slot named twice is kept once.
-- 4. public.approve_surface(token hash, object, slot), anon only: the same live-link filters as choose_selection
--    (private.live_client_send); the object and slot must be in the send's frozen surfaces; the row names the frozen
--    selection id, never one the caller sends. A second approval of the same surface keeps the first row.
-- 5. public.project_surface_approvals(project), authenticated only: for each (object, slot), the newest approval across
--    the project's client sends (tenant and project scope). The office compares its selectionId with the slot's
--    selection, so a slot whose selection changed after the approval reads as not approved. No price field.

-- 1. The shared keys
alter table public.sent_package drop constraint sent_package_shared_keys_check,
  add constraint sent_package_shared_keys_check check (
    shared is null
    or ((shared - array['offers', 'renders', 'sheets', 'optionGroups', 'allowanceSummary', 'surfaces']) = '{}'::jsonb
      and (not shared ? 'allowanceSummary' or shared -> 'allowanceSummary' = 'true'::jsonb)
      and (not shared ? 'surfaces' or jsonb_typeof(shared -> 'surfaces') = 'array')));

-- The frozen list: at most 500 surfaces, each exactly its keys, each of its type. A check cannot hold a subquery and
-- no API role may run a private function, so the built-in jsonpath tests do it (silent: a wrong type is no match).
alter table public.sent_package add constraint sent_package_surfaces_check check (
  shared is null or not shared ? 'surfaces' or (
    jsonb_typeof(shared -> 'surfaces') = 'array' and jsonb_array_length(shared -> 'surfaces') <= 500
    and not jsonb_path_exists(shared, '$.surfaces[*] ? (@.type() != "object")', '{}', true)
    and not jsonb_path_exists(shared, '$.surfaces[*].keyvalue() ? (!(@.key == "objectId" || @.key == "slotKey"
      || @.key == "room" || @.key == "label" || @.key == "selectionId" || @.key == "name" || @.key == "kind"
      || @.key == "swatch" || @.key == "thumbPath"))', '{}', true)
    and not jsonb_path_exists(shared, '$.surfaces[*] ? (!exists(@.objectId) || !exists(@.slotKey) || !exists(@.room)
      || !exists(@.label) || !exists(@.selectionId) || !exists(@.name) || !exists(@.kind) || !exists(@.swatch)
      || !exists(@.thumbPath))', '{}', true)
    and not jsonb_path_exists(shared, '$.surfaces[*] ? (@.objectId.type() != "string" || @.slotKey.type() != "string"
      || @.label.type() != "string" || @.selectionId.type() != "string" || @.name.type() != "string"
      || @.kind.type() != "string" || (@.room.type() != "string" && @.room.type() != "null")
      || (@.swatch.type() != "string" && @.swatch.type() != "null")
      || (@.thumbPath.type() != "string" && @.thumbPath.type() != "null"))', '{}', true)));

-- 2. The table
create table public.surface_approval (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenant (id) on delete cascade,
  project_id uuid not null,
  sent_package_id uuid not null references public.sent_package (id) on delete cascade,
  object_id uuid not null,
  slot_key text not null check (char_length(slot_key) between 1 and 200),
  selection_id uuid not null,
  approved_at timestamptz not null default clock_timestamp(),
  foreign key (project_id, tenant_id) references public.project (id, tenant_id) on delete cascade,
  unique (sent_package_id, object_id, slot_key)
);

create index surface_approval_tenant_id_idx on public.surface_approval (tenant_id);
create index surface_approval_project_idx on public.surface_approval (project_id, approved_at desc);

alter table public.surface_approval enable row level security;

create policy surface_approval_none on public.surface_approval
  for all to authenticated
  using (tenant_id = (select private.tenant_id()) and private.can_see_project(project_id) and false)
  with check (tenant_id = (select private.tenant_id()) and private.can_see_project(project_id) and false);

create policy surface_approval_api_gate on public.surface_approval as restrictive for all to authenticated
  using ((select private.require_api_gate())) with check ((select private.require_api_gate()));

revoke all on public.surface_approval from public, anon, authenticated;
grant select, insert, update, delete on public.surface_approval to authenticated;
grant select, insert, update, delete on public.surface_approval to service_role;

comment on table public.surface_approval is
  'Data model entity: surface_approval (EZD-3135a). The client''s approval of one frozen surface of a send';

-- 3. Freeze the send's surfaces
create function public.freeze_send_surfaces(p_sent_package uuid, p_surfaces jsonb)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_tenant uuid := private.tenant_id();
  v_user uuid := private.app_user_id();
  v_membership uuid := nullif(auth.jwt() ->> 'membership_id', '')::uuid;
  v_row public.sent_package;
  v_objects jsonb;
  v_entry jsonb;
  v_object jsonb;
  v_key text;
  v_parts text[];
  v_selection_id text;
  v_sel public.material_selection;
  v_out jsonb := '[]'::jsonb;
begin
  perform private.require_api_gate();
  if v_tenant is null or v_user is null or v_membership is null
    or not exists (
      select 1 from public.membership m
      where m.id = v_membership and m.tenant_id = v_tenant and m.status = 'active'
        and exists (select 1 from public.user_permission up where up.membership_id = m.id
          and up.tenant_id = m.tenant_id and up.permission_key = 'send_to_client' and up.granted)
    ) then
    raise exception 'permission_denied' using errcode = '42501';
  end if;

  if p_surfaces is null or jsonb_typeof(p_surfaces) <> 'array' or jsonb_array_length(p_surfaces) > 500
    or exists (
      select 1 from jsonb_array_elements(p_surfaces) e
      where jsonb_typeof(e) <> 'object'
        or (e - array['objectId', 'slotKey', 'room', 'label']) <> '{}'::jsonb
        or coalesce(e ->> 'objectId', '') !~ '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$'
        or jsonb_typeof(e -> 'slotKey') is distinct from 'string'
        or char_length(e ->> 'slotKey') not between 1 and 200
        or jsonb_typeof(e -> 'label') is distinct from 'string'
        or char_length(e ->> 'label') not between 1 and 200
        or jsonb_typeof(e -> 'room') not in ('string', 'null')
        or (jsonb_typeof(e -> 'room') = 'string' and char_length(e ->> 'room') not between 1 and 200)) then
    raise exception 'invalid_input' using errcode = '22023';
  end if;

  select * into v_row from public.sent_package sp
  where sp.id = p_sent_package and sp.tenant_id = v_tenant and sp.kind = 'client' and sp.created_by = v_user
    and sp.created_at > clock_timestamp() - interval '15 minutes'
    and private.can_see_project(sp.project_id)
    and not coalesce(sp.shared ? 'surfaces', false)
  for update;
  if not found then
    raise exception 'send_not_found' using errcode = 'P0002';
  end if;

  select case when jsonb_typeof(m.model_json -> 'objects') = 'array' then m.model_json -> 'objects'
    else '[]'::jsonb end
  into v_objects
  from public.model_version m where m.id = v_row.model_version_id and m.tenant_id = v_tenant;
  v_objects := coalesce(v_objects, '[]'::jsonb);

  for v_entry in select e from jsonb_array_elements(p_surfaces) e loop
    v_key := v_entry ->> 'slotKey';
    if exists (select 1 from jsonb_array_elements(v_out) o
        where lower(o ->> 'objectId') = lower(v_entry ->> 'objectId') and o ->> 'slotKey' = v_key) then
      continue;
    end if;
    select o into v_object from jsonb_array_elements(v_objects) o
    where lower(o ->> 'id') = lower(v_entry ->> 'objectId') limit 1;
    if v_object is null or v_object -> 'data' ->> 'status' = 'demo' then
      continue;
    end if;
    v_selection_id := null;
    if v_key ~ '^(faces|faceAreas)\.(left|right)\.[^.]+$' then
      -- A wall zone (EZD-3122 band, EZD-3123 area): the zone's own selectionId.
      v_parts := string_to_array(v_key, '.');
      if v_object ->> 'type' = 'wall'
        and jsonb_typeof(v_object -> 'data' -> 'attributes' -> v_parts[1] -> v_parts[2]) = 'array' then
        select z ->> 'selectionId' into v_selection_id
        from jsonb_array_elements(v_object -> 'data' -> 'attributes' -> v_parts[1] -> v_parts[2]) z
        where z ->> 'id' = v_parts[3] and jsonb_typeof(z -> 'selectionId') = 'string'
        limit 1;
      end if;
    elsif jsonb_typeof(v_object -> 'data' -> 'attributes' -> 'materials' -> v_key -> 'selectionId') = 'string' then
      -- An object slot (EZD-3121): attributes.materials.<slot>.selectionId.
      v_selection_id := v_object -> 'data' -> 'attributes' -> 'materials' -> v_key ->> 'selectionId';
    end if;
    if v_selection_id is null
      or v_selection_id !~ '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$' then
      continue;
    end if;
    select * into v_sel from public.material_selection ms
    where ms.id = v_selection_id::uuid and ms.tenant_id = v_tenant and ms.project_id = v_row.project_id;
    if not found then
      continue;
    end if;
    v_out := v_out || jsonb_build_array(jsonb_build_object(
      'objectId', v_object ->> 'id',
      'slotKey', v_key,
      'room', v_entry -> 'room',
      'label', v_entry ->> 'label',
      'selectionId', v_sel.id,
      'name', v_sel.name,
      'kind', v_sel.kind,
      'swatch', case when v_sel.kind = 'color' then v_sel.data -> 'hex' else 'null'::jsonb end,
      'thumbPath', case when v_sel.kind = 'color' then 'null'::jsonb
        else coalesce(v_sel.data -> 'imagePath', 'null'::jsonb) end));
  end loop;

  update public.sent_package sp
  set shared = coalesce(sp.shared, '{}'::jsonb) || jsonb_build_object('surfaces', v_out)
  where sp.id = v_row.id;

  return v_out;
end
$$;

revoke all on function public.freeze_send_surfaces(uuid, jsonb) from public, anon, authenticated, service_role;
grant execute on function public.freeze_send_surfaces(uuid, jsonb) to authenticated;

comment on function public.freeze_send_surfaces(uuid, jsonb) is
  'Freezes the surfaces holding a selection into a client send the caller just made (EZD-3135a). No price field';

-- 4. The client's approval of one surface
create function public.approve_surface(p_token_hash text, p_object uuid, p_slot text)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_row public.sent_package;
  v_entry jsonb;
  v_appr public.surface_approval;
begin
  perform private.require_api_gate();

  v_row := private.live_client_send(p_token_hash);
  if v_row.id is null then
    return jsonb_build_object('status', 'not_found');
  end if;
  if not exists (select 1 from public.project p where p.id = v_row.project_id and p.tenant_id = v_row.tenant_id) then
    return jsonb_build_object('status', 'not_found');
  end if;

  if p_object is null or p_slot is null then
    return jsonb_build_object('status', 'invalid');
  end if;
  select e into v_entry
  from jsonb_array_elements(case when jsonb_typeof(v_row.shared -> 'surfaces') = 'array'
    then v_row.shared -> 'surfaces' else '[]'::jsonb end) e
  where lower(e ->> 'objectId') = p_object::text and e ->> 'slotKey' = p_slot
  limit 1;
  if v_entry is null then
    return jsonb_build_object('status', 'invalid');
  end if;

  insert into public.surface_approval (tenant_id, project_id, sent_package_id, object_id, slot_key, selection_id)
  values (v_row.tenant_id, v_row.project_id, v_row.id, p_object, p_slot, (v_entry ->> 'selectionId')::uuid)
  on conflict (sent_package_id, object_id, slot_key) do nothing;

  select * into v_appr from public.surface_approval a
  where a.sent_package_id = v_row.id and a.object_id = p_object and a.slot_key = p_slot;

  return jsonb_build_object('status', 'approved', 'objectId', v_appr.object_id, 'slotKey', v_appr.slot_key,
    'selectionId', v_appr.selection_id, 'approvedAt', v_appr.approved_at);
end
$$;

revoke all on function public.approve_surface(text, uuid, text) from public, anon, authenticated, service_role;
grant execute on function public.approve_surface(text, uuid, text) to anon;

comment on function public.approve_surface(text, uuid, text) is
  'The client''s approval of one frozen surface of a live client link (EZD-3135a); names the frozen selection';

-- 5. The members' read
create function public.project_surface_approvals(p_project uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_tenant uuid := private.tenant_id();
begin
  perform private.require_api_gate();
  if v_tenant is null or p_project is null then
    return null;
  end if;
  if not exists (select 1 from public.project p where p.id = p_project and p.tenant_id = v_tenant)
    or not private.can_see_project(p_project) then
    return null;
  end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object('objectId', x.object_id, 'slotKey', x.slot_key,
      'selectionId', x.selection_id, 'approvedAt', x.approved_at, 'sentPackageId', x.sent_package_id)
      order by x.approved_at desc)
    from (
      select distinct on (a.object_id, a.slot_key) a.object_id, a.slot_key, a.selection_id, a.approved_at,
        a.sent_package_id
      from public.surface_approval a
      where a.tenant_id = v_tenant and a.project_id = p_project
      order by a.object_id, a.slot_key, a.approved_at desc
    ) x), '[]'::jsonb);
end
$$;

revoke all on function public.project_surface_approvals(uuid) from public, anon, authenticated, service_role;
grant execute on function public.project_surface_approvals(uuid) to authenticated;

comment on function public.project_surface_approvals(uuid) is
  'For each object slot, the newest client surface approval across the project''s client sends (EZD-3135a)';
