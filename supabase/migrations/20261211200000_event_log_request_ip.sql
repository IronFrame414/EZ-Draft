-- EZD-1706 (11 Security "Event log for approvals, issues, lock changes, permission changes, deletes: actor, action,
-- object, time, IP"; assumptions EZD-1706 Settled rows): every logged action a person takes carries the request IP.
-- Five writers wrote a null IP for a person's action and now take p_ip inet default null, which the app passes from
-- the request (requestIp()): set_render_approval (render.approved and its other moves), delete_project
-- (project.deleted), save_cleanup_choices (cleanup.deleted from the cleanup sheet), and create_project with
-- create_project_with_objects (user.scope_changed when a Foreman is picked). Each old signature is dropped first,
-- so PostgREST sees one function. The client's approval (approve_selection_set, selection.approved) now writes
-- through private.write_event_log_client: no app user, the printed name as the actor name, and the request IP.
-- System actions (lock.auto_released, cleanup.deleted by the daily run) keep actor and IP null.

-- A client actor (signed-out link user): actor id null, a name, and the IP. The event_log_actor_name check allows a
-- name with no user; write_event_log_as stays the only writer of a system row (actor and IP null).
create function private.write_event_log_client(
  p_action text,
  p_tenant_id uuid,
  p_actor_name text,
  p_object_type text,
  p_object_id uuid,
  p_details jsonb,
  p_ip inet
)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
begin
  if nullif(btrim(coalesce(p_actor_name, '')), '') is null then
    raise exception 'event_log_client_name' using errcode = '22023';
  end if;
  insert into public.event_log (
    tenant_id, actor_app_user_id, actor_name, action, object_type, object_id, details, ip
  ) values (
    p_tenant_id, null, btrim(p_actor_name), p_action, p_object_type, p_object_id,
    coalesce(p_details, '{}'::jsonb), p_ip
  );
end
$$;

revoke all on function private.write_event_log_client(text, uuid, text, text, uuid, jsonb, inet) from public;

drop function public.set_render_approval(uuid, text);
create function public.set_render_approval(p_render uuid, p_action text, p_ip inet DEFAULT NULL::inet)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_tenant uuid;
  v_membership uuid;
  v_user uuid;
  v_row public.render;
  v_key text;
  v_payload jsonb;
begin
  perform private.require_api_gate();
  v_tenant := private.tenant_id();
  v_user := private.app_user_id();
  v_membership := nullif(auth.jwt() ->> 'membership_id', '')::uuid;
  if v_tenant is null or v_user is null or v_membership is null then
    raise exception 'permission_denied' using errcode = '42501';
  end if;
  if p_action is null or p_action not in ('approve', 'reject', 'client_ready', 'hide') then
    raise exception 'invalid_input' using errcode = '22023';
  end if;
  if p_render is null then
    raise exception 'render_not_found' using errcode = 'P0002';
  end if;
  select * into v_row from public.render r where r.id = p_render and r.tenant_id = v_tenant for update;
  if not found or not private.can_see_project(v_row.project_id) then
    raise exception 'render_not_found' using errcode = 'P0002';
  end if;
  v_key := case when p_action in ('approve', 'reject') then 'approve_renders' else 'mark_client_ready' end;
  if not exists (
    select 1 from public.user_permission up
    where up.membership_id = v_membership
      and up.tenant_id = v_tenant
      and up.permission_key = v_key
      and up.granted
  ) then
    raise exception 'permission_denied' using errcode = '42501';
  end if;

  v_payload := jsonb_build_object('renderId', v_row.id, 'renderNo', v_row.render_no, 'from', v_row.status);

  if p_action = 'approve' then
    if v_row.status <> 'needs_review' then
      raise exception 'render_status_move' using errcode = '22023';
    end if;
    update public.render set status = 'approved', approved_by = v_user, approved_at = now() where id = p_render;
    perform private.resolve_review_item(v_row.project_id, 'render_approval', v_row.id::text);
    perform private.write_event_log('render.approved', 'project', v_row.project_id, v_payload, p_ip);
  elsif p_action = 'reject' then
    if v_row.status <> 'needs_review' then
      raise exception 'render_status_move' using errcode = '22023';
    end if;
    update public.render set status = 'rejected' where id = p_render;
    perform private.resolve_review_item(v_row.project_id, 'render_approval', v_row.id::text);
    perform private.write_event_log('render.rejected', 'project', v_row.project_id, v_payload, p_ip);
  elsif p_action = 'client_ready' then
    if v_row.status not in ('approved', 'hidden') then
      raise exception 'render_status_move' using errcode = '22023';
    end if;
    if v_row.model_changed then
      raise exception 'render_model_changed' using errcode = '22023';
    end if;
    update public.render set status = 'client_ready', client_ready_by = v_user, client_ready_at = now()
    where id = p_render;
    perform private.write_event_log('render.client_ready', 'project', v_row.project_id, v_payload, p_ip);
  else
    if v_row.status <> 'client_ready' then
      raise exception 'render_status_move' using errcode = '22023';
    end if;
    update public.render set status = 'hidden' where id = p_render;
    perform private.write_event_log('render.hidden_from_client', 'project', v_row.project_id, v_payload, p_ip);
  end if;

  select * into v_row from public.render r where r.id = p_render;
  return jsonb_build_object('render_id', v_row.id, 'status', v_row.status,
    'approved_at', v_row.approved_at,
    'approved_by_name', (select u.name from public.app_user u where u.id = v_row.approved_by),
    'client_ready_at', v_row.client_ready_at,
    'client_ready_by_name', (select u.name from public.app_user u where u.id = v_row.client_ready_by));
end
$function$;
revoke all on function public.set_render_approval(uuid, text, inet) from public, anon, service_role;
grant execute on function public.set_render_approval(uuid, text, inet) to authenticated;

drop function public.delete_project(uuid, text);
create function public.delete_project(p_project uuid, p_confirm_name text, p_ip inet DEFAULT NULL::inet)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_tenant uuid;
  v_name text;
  v_job uuid;
begin
  perform private.require_api_gate();
  v_tenant := private.project_card_tenant(p_project, 'delete_projects');
  if p_confirm_name is null then
    raise exception 'invalid_input' using errcode = '22023';
  end if;
  perform private.lock_edit_row(p_project, v_tenant);
  select p.name into v_name from public.project p
  where p.id = p_project and p.tenant_id = v_tenant for update;
  if not found then
    raise exception 'project_not_found' using errcode = 'P0002';
  end if;
  if p_confirm_name <> v_name then
    raise exception 'name_mismatch' using errcode = '22023';
  end if;

  update public.notification n set project_id = null
  where n.tenant_id = v_tenant and n.project_id = p_project;
  delete from public.project p where p.id = p_project and p.tenant_id = v_tenant;
  perform private.write_event_log('project.deleted', 'project', p_project,
    jsonb_build_object('projectId', p_project, 'name', v_name), p_ip);
  insert into public.job (tenant_id, project_id, kind, payload, status, max_attempts, created_by)
  values (v_tenant, null, 'project_purge', jsonb_build_object('projectId', p_project), 'queued', 5,
    private.app_user_id())
  returning id into v_job;
  return jsonb_build_object('tenant_id', v_tenant, 'job_id', v_job);
end
$function$;
revoke all on function public.delete_project(uuid, text, inet) from public, anon, service_role;
grant execute on function public.delete_project(uuid, text, inet) to authenticated;

drop function public.save_cleanup_choices(uuid, bigint, jsonb, uuid[]);
create function public.save_cleanup_choices(p_project uuid, p_lock_epoch bigint, p_keep jsonb, p_delete uuid[], p_ip inet DEFAULT NULL::inet)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_tenant uuid;
  v_user uuid;
  v_item jsonb;
  v_id uuid;
  v_name text;
  v_keep_ids uuid[] := '{}';
  v_kept uuid[] := '{}';
  v_deleted uuid[];
  v_epoch bigint;
  v_holder uuid;
begin
  perform private.require_api_gate();
  v_tenant := private.version_edit_caller(p_project);
  v_user := private.app_user_id();

  if p_lock_epoch is null or p_lock_epoch < 0 or p_keep is null or jsonb_typeof(p_keep) <> 'array'
    or p_delete is null or array_position(p_delete, null) is not null
    or cardinality(p_delete) <> cardinality(array(select distinct d from unnest(p_delete) d))
  then
    raise exception 'invalid_input' using errcode = '22023';
  end if;
  for v_item in select e from jsonb_array_elements(p_keep) e loop
    if jsonb_typeof(v_item) <> 'object'
      or coalesce(jsonb_typeof(v_item -> 'id'), '') <> 'string'
      or coalesce(jsonb_typeof(v_item -> 'name'), '') <> 'string'
      or (v_item ->> 'id') !~ '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$'
      or btrim(v_item ->> 'name') = ''
    then
      raise exception 'invalid_input' using errcode = '22023';
    end if;
    v_id := (v_item ->> 'id')::uuid;
    if v_id = any (v_keep_ids) or v_id = any (p_delete) then
      raise exception 'invalid_input' using errcode = '22023';
    end if;
    v_keep_ids := v_keep_ids || v_id;
  end loop;

  -- revert_to_version step 6: one writer at a time; an expired request is applied first.
  select l.lock_epoch into v_epoch from public.edit_lock l where l.project_id = p_project for update;
  if not found then
    if p_lock_epoch <> 0 then
      return jsonb_build_object('status', 'stale_lock_epoch');
    end if;
    insert into public.edit_lock (project_id, tenant_id) values (p_project, v_tenant)
      on conflict (project_id) do nothing;
    select l.lock_epoch into v_epoch from public.edit_lock l where l.project_id = p_project for update;
  end if;
  if private.apply_edit_lock_deadline(p_project) then
    return jsonb_build_object('status', 'stale_lock_epoch');
  end if;
  select l.lock_epoch, l.holder_app_user_id into v_epoch, v_holder
  from public.edit_lock l where l.project_id = p_project;

  -- revert_to_version step 7: the generation and the holder.
  if v_epoch <> p_lock_epoch
    or (v_holder is not null and v_holder <> v_user)
    or (v_holder is null and v_epoch <> 0)
  then
    return jsonb_build_object('status', 'stale_lock_epoch');
  end if;

  -- Kept rows: working rows of this project become named snapshots.
  for v_item in select e from jsonb_array_elements(p_keep) e loop
    v_id := (v_item ->> 'id')::uuid;
    v_name := btrim(v_item ->> 'name');
    update public.model_version v set is_snapshot = true, label = v_name
    where v.id = v_id and v.project_id = p_project and v.tenant_id = v_tenant
      and not v.is_sent and not v.is_snapshot;
    if found then
      v_kept := v_kept || v_id;
    end if;
  end loop;

  -- Unticked rows: only shown rows of this project that are neither snapshot nor sent.
  with gone as (
    delete from public.model_version v
    where v.id = any (p_delete) and v.project_id = p_project and v.tenant_id = v_tenant
      and not v.is_sent and not v.is_snapshot and v.cleanup_shown_at is not null
      and not exists (select 1 from public.sent_package s where s.model_version_id = v.id)
      and not exists (select 1 from public.render r where r.model_version_id = v.id)
    returning v.id
  )
  select coalesce(array_agg(g.id order by g.id), '{}') into v_deleted from gone g;

  if cardinality(v_deleted) > 0 then
    perform private.write_event_log('cleanup.deleted', 'project', p_project,
      jsonb_build_object('versionIds', to_jsonb(v_deleted[1:100]), 'count', cardinality(v_deleted), 'by', 'sheet'),
      p_ip);
  end if;

  return jsonb_build_object('status', 'saved', 'tenant_id', v_tenant,
    'kept', to_jsonb(v_kept), 'deleted', to_jsonb(v_deleted));
end
$function$;
revoke all on function public.save_cleanup_choices(uuid, bigint, jsonb, uuid[], inet) from public, anon, service_role;
grant execute on function public.save_cleanup_choices(uuid, bigint, jsonb, uuid[], inet) to authenticated;

drop function public.create_project_with_objects(text, text, text, uuid, text, jsonb, uuid, jsonb, text[], date);
drop function public.create_project(text, text, text, uuid, text, uuid, jsonb, text[], date);
create function public.create_project(p_name text, p_address text, p_type text, p_customer_id uuid, p_scope_of_work text, p_foreman_membership_id uuid DEFAULT NULL::uuid, p_defaults jsonb DEFAULT NULL::jsonb, p_scope_trades text[] DEFAULT NULL::text[], p_permit_application_date date DEFAULT NULL::date, p_ip inet DEFAULT NULL::inet)
 RETURNS TABLE(project_id uuid, tenant_id uuid)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
#variable_conflict use_column
declare
  v_tenant uuid; v_membership uuid := nullif(auth.jwt() ->> 'membership_id', '')::uuid; v_scope text; v_id uuid;
  v_foreman_scope text; v_foreman_user uuid; v_added integer; v_trades text[];
begin
  perform private.require_api_gate();
  v_tenant := private.tenant_id();
  if v_tenant is null or v_membership is null then raise exception 'permission_denied' using errcode = '42501'; end if;
  select m.scope into v_scope from public.membership m
    where m.id = v_membership and m.tenant_id = v_tenant and m.status = 'active';
  if v_scope is null then raise exception 'permission_denied' using errcode = '42501'; end if;
  if not exists (select 1 from public.user_permission up where up.membership_id = v_membership
      and up.tenant_id = v_tenant and up.permission_key = 'create_projects' and up.granted) then
    raise exception 'permission_denied' using errcode = '42501'; end if;
  if p_name is null or length(btrim(p_name)) = 0 or p_address is null or length(btrim(p_address)) = 0
     or p_type is null or p_type not in ('kitchen', 'bath', 'whole_home_interior') then
    raise exception 'invalid_input' using errcode = '22023'; end if;
  perform private.check_project_defaults(p_defaults);
  v_trades := private.scope_trades_of(to_jsonb(coalesce(p_scope_trades, array[]::text[])));
  if v_trades is null then raise exception 'invalid_input' using errcode = '22023'; end if;
  if p_customer_id is not null and not exists (select 1 from public.customer c
      where c.id = p_customer_id and c.tenant_id = v_tenant and c.archived_at is null) then
    raise exception 'customer_unavailable' using errcode = '22023'; end if;
  if p_foreman_membership_id is not null then
    select m.scope, m.user_id into v_foreman_scope, v_foreman_user from public.membership m
      where m.id = p_foreman_membership_id and m.tenant_id = v_tenant and m.status = 'active'
      for share;
    if v_foreman_scope is null then raise exception 'foreman_unavailable' using errcode = '22023'; end if;
  end if;
  insert into public.project (tenant_id, name, address, type, customer_id, scope_of_work, settings, scope_trades,
      permit_application_date)
    values (v_tenant, p_name, p_address, p_type, p_customer_id, p_scope_of_work,
      case when p_defaults is null then '{}'::jsonb else jsonb_build_object('defaults', p_defaults) end,
      v_trades, p_permit_application_date)
    returning id into v_id;
  if v_scope = 'listed' then
    insert into public.membership_project (tenant_id, membership_id, project_id) values (v_tenant, v_membership, v_id);
  end if;
  if v_foreman_scope = 'listed' then
    insert into public.membership_project (tenant_id, membership_id, project_id)
      values (v_tenant, p_foreman_membership_id, v_id)
      on conflict (membership_id, project_id) do nothing;
    get diagnostics v_added = row_count;
    if v_added > 0 then
      perform private.write_event_log_as('user.scope_changed', v_tenant, private.event_log_actor(),
        'membership', p_foreman_membership_id, jsonb_build_object('membershipId', p_foreman_membership_id,
          'appUserId', v_foreman_user, 'oldScope', 'listed', 'scope', 'listed',
          'added', jsonb_build_array(v_id), 'removed', '[]'::jsonb), p_ip);
    end if;
  end if;
  return query select v_id, v_tenant;
end $function$;
revoke all on function public.create_project(text, text, text, uuid, text, uuid, jsonb, text[], date, inet) from public, anon, service_role;
grant execute on function public.create_project(text, text, text, uuid, text, uuid, jsonb, text[], date, inet) to authenticated;

create function public.create_project_with_objects(p_name text, p_address text, p_type text, p_customer_id uuid, p_scope_of_work text, p_objects jsonb, p_foreman_membership_id uuid DEFAULT NULL::uuid, p_defaults jsonb DEFAULT NULL::jsonb, p_scope_trades text[] DEFAULT NULL::text[], p_permit_application_date date DEFAULT NULL::date, p_ip inet DEFAULT NULL::inet)
 RETURNS TABLE(project_id uuid, tenant_id uuid)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
#variable_conflict use_column
declare
  v_project uuid; v_tenant uuid; v_floor uuid; v_item jsonb; v_keys text array; v_id uuid; v_seen uuid array := '{}';
begin
  perform private.require_api_gate();
  select c.project_id, c.tenant_id into v_project, v_tenant
    from public.create_project(p_name, p_address, p_type, p_customer_id, p_scope_of_work,
      p_foreman_membership_id, p_defaults, p_scope_trades, p_permit_application_date, p_ip) c;
  if p_objects is null or jsonb_typeof(p_objects) <> 'array'
     or jsonb_array_length(p_objects) < 1 or jsonb_array_length(p_objects) > 5 then
    raise exception 'invalid_input' using errcode = '22023';
  end if;
  for v_item in select e from jsonb_array_elements(p_objects) as e loop
    if jsonb_typeof(v_item) <> 'object' then
      raise exception 'invalid_input' using errcode = '22023';
    end if;
    select array_agg(k order by k) into v_keys from jsonb_object_keys(v_item) as k;
    if v_keys is distinct from string_to_array('data,id,schema_version,type', ',')
      or coalesce(jsonb_typeof(v_item -> 'id'), '') <> 'string'
      or coalesce((v_item ->> 'id') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$', true)
      or coalesce(jsonb_typeof(v_item -> 'type'), '') <> 'string'
      or coalesce((v_item ->> 'type') not in ('wall', 'room'), true)
      or coalesce(jsonb_typeof(v_item -> 'schema_version'), '') <> 'number'
      or coalesce((v_item ->> 'schema_version') !~ '^[1-9][0-9]{0,8}$', true)
      or coalesce(jsonb_typeof(v_item -> 'data'), '') <> 'object'
    then
      raise exception 'invalid_input' using errcode = '22023';
    end if;
    v_id := (v_item ->> 'id')::uuid;
    if v_id = any (v_seen) then
      raise exception 'invalid_input' using errcode = '22023';
    end if;
    v_seen := v_seen || v_id;
  end loop;
  select m.object_id into v_floor from public.model_object m
    where m.project_id = v_project and m.type = 'floor' and not m.deleted;
  insert into public.model_object
    (project_id, object_id, tenant_id, type, data, schema_version, updated_seq, updated_by)
  select v_project, (e ->> 'id')::uuid, v_tenant, e ->> 'type',
    jsonb_set(e -> 'data', '{level}', to_jsonb(v_floor::text)), (e ->> 'schema_version')::integer, 1,
    private.app_user_id()
  from jsonb_array_elements(p_objects) as e;
  return query select v_project, v_tenant;
end
$function$;
revoke all on function public.create_project_with_objects(text, text, text, uuid, text, jsonb, uuid, jsonb, text[], date, inet) from public, anon, service_role;
grant execute on function public.create_project_with_objects(text, text, text, uuid, text, jsonb, uuid, jsonb, text[], date, inet) to authenticated;

create or replace function public.approve_selection_set(p_token_hash text, p_email text, p_printed_name text, p_tz text, p_ip inet, p_set_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_row public.sent_package;
  v_name text := btrim(coalesce(p_printed_name, ''));
  v_tz text;
  v_items jsonb;
  v_email text;
  v_version_no integer;
  v_rev integer;
  v_version text;
  v_set public.selection_set;
  v_user uuid;
begin
  perform private.require_api_gate();

  v_row := private.live_client_send(p_token_hash);
  if v_row.id is null then
    return jsonb_build_object('status', 'not_found');
  end if;
  if not exists (select 1 from public.project p where p.id = v_row.project_id and p.tenant_id = v_row.tenant_id) then
    return jsonb_build_object('status', 'not_found');
  end if;

  -- Lock the send's row first, so two Approves of one send run one at a time (EZD-321: lock before checking).
  perform 1 from public.sent_package s where s.id = v_row.id for update;

  -- One approval per send.
  if exists (select 1 from public.selection_set a where a.sent_package_id = v_row.id) then
    return jsonb_build_object('status', 'locked');
  end if;

  -- S18 States "New version sent: link shows the new version for a new signature": only the project's newest client
  -- send takes an approval.
  if exists (
    select 1 from public.sent_package n
    where n.project_id = v_row.project_id and n.tenant_id = v_row.tenant_id and n.kind = 'client'
      and n.revoked_at is null and n.id <> v_row.id and n.created_at > v_row.created_at
  ) then
    return jsonb_build_object('status', 'superseded');
  end if;

  -- The email again (R24 #32), under the verify limit: five wrong tries per hour per send (03b rule 11).
  if (
    select count(*) from public.client_link_attempt a
    where a.sent_package_id = v_row.id and a.action = 'verify' and a.at > now() - interval '1 hour'
  ) >= 5 then
    return jsonb_build_object('status', 'throttled');
  end if;
  if p_email is null or char_length(p_email) > 320 or not private.client_email_matches(v_row, p_email) then
    insert into public.client_link_attempt (tenant_id, project_id, sent_package_id, action)
    values (v_row.tenant_id, v_row.project_id, v_row.id, 'verify');
    return jsonb_build_object('status', 'mismatch');
  end if;

  if char_length(v_name) < 1 or char_length(v_name) > 200 then
    return jsonb_build_object('status', 'invalid');
  end if;

  -- S18 Decision 1: at least one choice, unless the send offers nothing to choose.
  v_items := private.selection_set_items(v_row);
  if jsonb_array_length(v_items) > 0 and not exists (
    select 1 from jsonb_array_elements(v_items) i where jsonb_typeof(i -> 'choice') = 'string'
  ) then
    return jsonb_build_object('status', 'no_choice');
  end if;

  if p_set_id is null then
    return jsonb_build_object('status', 'ready', 'tenantId', v_row.tenant_id, 'projectId', v_row.project_id);
  end if;

  select lower(btrim(c.email)) into v_email
  from public.project p
  join public.customer c on c.id = p.customer_id and c.tenant_id = p.tenant_id
  where p.id = v_row.project_id and p.tenant_id = v_row.tenant_id;

  v_tz := case when p_tz is not null and char_length(p_tz) between 1 and 64
      and exists (select 1 from pg_catalog.pg_timezone_names z where z.name = p_tz)
    then p_tz else 'America/New_York' end;

  insert into public.selection_set (id, tenant_id, project_id, sent_package_id, model_version_id, items, printed_name,
    verified_email, signature_path, ip, approved_tz)
  values (p_set_id, v_row.tenant_id, v_row.project_id, v_row.id, v_row.model_version_id, v_items, v_name, v_email,
    v_row.tenant_id::text || '/' || v_row.project_id::text || '/approvals/' || p_set_id::text || '.png', p_ip, v_tz)
  returning * into v_set;

  update public.selection s set selection_set_id = v_set.id where s.sent_package_id = v_row.id;

  -- EZD-1706: the actor is the client (no app user): the row carries the printed name and the request IP.
  perform private.write_event_log_client('selection.approved', v_row.tenant_id, v_name, 'sent_package', v_row.id,
    jsonb_build_object('projectId', v_row.project_id, 'sentPackageId', v_row.id, 'selectionSetId', v_set.id,
      'modelVersionId', v_row.model_version_id, 'actor', 'client', 'ip', host(p_ip),
      'chosen', coalesce((select jsonb_agg(jsonb_build_object('label', i ->> 'label', 'choice', i ->> 'choice'))
        from jsonb_array_elements(v_items) i where jsonb_typeof(i -> 'choice') = 'string'), '[]'::jsonb),
      'open', coalesce((select jsonb_agg(i ->> 'label')
        from jsonb_array_elements(v_items) i where jsonb_typeof(i -> 'choice') <> 'string'), '[]'::jsonb)),
    p_ip);

  select m.version_no into v_version_no from public.model_version m
  where m.id = v_row.model_version_id and m.tenant_id = v_row.tenant_id;
  select max(r.rev_no) into v_rev from public.permit_revision r
  where r.model_version_id = v_row.model_version_id and r.project_id = v_row.project_id and r.sent_to = 'client';
  v_version := case when v_rev is not null then 'Rev ' || v_rev::text
    else 'Version ' || coalesce(v_version_no, 0)::text end;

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
      jsonb_build_object('action', 'approved', 'version', v_version),
      '/projects/' || v_row.project_id::text);
  end loop;

  return jsonb_build_object('status', 'approved', 'id', v_set.id, 'signaturePath', v_set.signature_path,
    'approval', jsonb_build_object('printedName', v_set.printed_name, 'approvedAt', v_set.approved_at,
      'tz', v_set.approved_tz, 'items', v_set.items));
end
$function$;
