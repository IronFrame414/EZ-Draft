-- EZD-1115 (AC-EZD-1115-1 "Editing an object outside the camera view leaves the render unchanged"; AC-EZD-1115-2 "a save
-- with 50 renders in the project adds no work to the save call"; 07 model.saved "A background job compares the changed
-- object ids with each approved or client-ready render's visible_object_ids and sets Model changed on renders that show
-- a changed object or finish (badge + review pill, no save-time prompt; keep / outdated / hide per render)"; S08b
-- Controls "Model changed choice ... Keep as-is / Mark outdated / Hide from client until re-rendered, for this render.
-- | Mark client-ready."; vault/build/assumptions/EZD-1115.md Settled and Open rows).
--
-- The save path is not touched: no trigger on model_object, no change to save_objects. Instead:
-- 1. render.model_checked_at: the time up to which a render was compared with the model (null = its created_at). The
--    watermark is model_object.updated_at, which every save sets; updated_seq counts per object, so a project's max
--    seq is not a watermark (Open row "Watermark").
-- 2. A render's visible_object_ids are filtered on insert to the project's own objects (Settled "visible_object_ids at
--    request": "ids filtered server side to the project's objects").
-- 3. job.kind gains render_check; review_item.source gains render_model_changed (the tenth source).
-- 4. public.sweep_render_checks(): the once-a-minute sweep queues one render_check job per project that has an
--    approved or client-ready render not yet flagged and an object saved after that render's watermark, unless one is
--    already queued or running for it. Answers the rows inserted (row_count; it caps nothing).
-- 5. public.run_render_check(p_tenant, p_project): the job's one transaction. Each approved or client-ready render not
--    yet flagged whose visible objects include one saved after its watermark gets model_changed, a render_model_changed
--    review item and render.model_changed; every checked render's watermark moves to the newest save it read.
-- 6. public.set_render_model_change(p_render, p_choice): Keep as-is clears model_changed (the watermark moves to the
--    newest save); Mark outdated sets outdated and clears model_changed; Hide from client until re-rendered sets hidden
--    and keeps model_changed, so Mark client-ready stays refused (set_render_approval) until a new render is made.
--    Needs the caller's own Mark client-ready switch (S08b Controls). Writes render.outdated or
--    render.hidden_from_client.
-- 7. The render_model_changed review item closes when the render's choice is made (model_changed cleared or the render
--    leaves approved and client-ready), by a trigger on render, so every path closes it.

-- 1. The watermark.
alter table public.render add column model_checked_at timestamptz;

-- 2. visible_object_ids: the project's own objects only, in order, no repeats.
create function private.render_visible_ids_filter()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  new.visible_object_ids := coalesce((
    select array_agg(o.object_id order by o.object_id)
    from public.model_object o
    where o.project_id = new.project_id
      and o.tenant_id = new.tenant_id
      and o.object_id = any (new.visible_object_ids)
  ), '{}');
  return new;
end
$$;
revoke all on function private.render_visible_ids_filter() from public;

create trigger render_visible_ids_filter
  before insert on public.render
  for each row execute function private.render_visible_ids_filter();

-- 3. The job kind and the review source.
alter table public.job
  drop constraint job_kind_check,
  add constraint job_kind_check check (
    kind in ('import', 'export', 'render', 'ai_read', 'thumbnail', 'diff', 'cleanup', 'test', 'notification_email',
      'project_purge', 'field_task_draft', 'reference_convert', 'client_sheet_images', 'billing_seat_sync',
      'takeoff_snapshot', 'site_photo_display', 'render_check')
  );

alter table public.review_item
  drop constraint review_item_source_check,
  add constraint review_item_source_check check (source in (
    'render_approval',
    'translation',
    'field_conflict',
    'field_measure',
    'client_comment',
    'code_warning',
    'orphan_flag',
    'reference_revision',
    'supplier_mismatch',
    'render_model_changed'
  ));

-- A project's renders the check looks at.
create index render_model_check_idx on public.render (project_id)
  where status in ('approved', 'client_ready') and not model_changed;

-- 4. The sweep. Answers the number of jobs queued.
create function public.sweep_render_checks()
returns integer
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_count integer;
begin
  insert into public.job (tenant_id, project_id, kind, payload, status, max_attempts, run_after)
  select d.tenant_id, d.project_id, 'render_check', jsonb_build_object('projectId', d.project_id), 'queued', 3, now()
  from (
    select distinct r.tenant_id, r.project_id
    from public.render r
    where r.status in ('approved', 'client_ready')
      and not r.model_changed
      and exists (
        select 1 from public.model_object o
        where o.project_id = r.project_id
          and o.updated_at > coalesce(r.model_checked_at, r.created_at)
      )
      and not exists (
        select 1 from public.job j
        where j.kind = 'render_check' and j.project_id = r.project_id and j.status in ('queued', 'running')
      )
  ) d;
  get diagnostics v_count = row_count;
  return v_count;
end
$$;
revoke all on function public.sweep_render_checks() from public, anon, authenticated;
grant execute on function public.sweep_render_checks() to service_role;

-- 5. The check of one project. Answers { project_id }, the same on a second run.
create function public.run_render_check(p_tenant uuid, p_project uuid)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_row public.render;
  v_newest timestamptz;
  v_changed uuid[];
begin
  if p_tenant is null or p_project is null then
    raise exception 'invalid_input' using errcode = '22023';
  end if;
  for v_row in
    select * from public.render r
    where r.tenant_id = p_tenant and r.project_id = p_project
      and r.status in ('approved', 'client_ready') and not r.model_changed
    order by r.render_no
    for update
  loop
    select max(o.updated_at) into v_newest
    from public.model_object o where o.project_id = p_project and o.tenant_id = p_tenant;
    select coalesce(array_agg(o.object_id order by o.object_id), '{}') into v_changed
    from public.model_object o
    where o.project_id = p_project and o.tenant_id = p_tenant
      and o.object_id = any (v_row.visible_object_ids)
      and o.updated_at > coalesce(v_row.model_checked_at, v_row.created_at);
    if cardinality(v_changed) > 0 then
      update public.render
        set model_changed = true,
          model_checked_at = greatest(coalesce(v_row.model_checked_at, v_row.created_at), v_newest)
        where id = v_row.id;
      perform private.add_review_item(p_project, 'render_model_changed', v_row.id::text);
      perform private.write_event_log_as('render.model_changed', p_tenant, null, 'project', p_project,
        jsonb_build_object('renderId', v_row.id, 'renderNo', v_row.render_no,
          'objectIds', to_jsonb(v_changed[1:100])), null);
    elsif v_newest is not null and v_newest > coalesce(v_row.model_checked_at, v_row.created_at) then
      update public.render set model_checked_at = v_newest where id = v_row.id;
    end if;
  end loop;
  return jsonb_build_object('project_id', p_project);
end
$$;
revoke all on function public.run_render_check(uuid, uuid) from public, anon, authenticated;
grant execute on function public.run_render_check(uuid, uuid) to service_role;

-- 6. The choice. Answers { render_id, status, model_changed }.
create function public.set_render_model_change(p_render uuid, p_choice text)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_tenant uuid;
  v_membership uuid;
  v_user uuid;
  v_row public.render;
  v_newest timestamptz;
  v_payload jsonb;
begin
  perform private.require_api_gate();
  v_tenant := private.tenant_id();
  v_user := private.app_user_id();
  v_membership := nullif(auth.jwt() ->> 'membership_id', '')::uuid;
  if v_tenant is null or v_user is null or v_membership is null then
    raise exception 'permission_denied' using errcode = '42501';
  end if;
  if p_choice is null or p_choice not in ('keep', 'outdated', 'hide') then
    raise exception 'invalid_input' using errcode = '22023';
  end if;
  if p_render is null then
    raise exception 'render_not_found' using errcode = 'P0002';
  end if;
  select * into v_row from public.render r where r.id = p_render and r.tenant_id = v_tenant for update;
  if not found or not private.can_see_project(v_row.project_id) then
    raise exception 'render_not_found' using errcode = 'P0002';
  end if;
  if not exists (
    select 1 from public.user_permission up
    where up.membership_id = v_membership
      and up.tenant_id = v_tenant
      and up.permission_key = 'mark_client_ready'
      and up.granted
  ) then
    raise exception 'permission_denied' using errcode = '42501';
  end if;
  if not v_row.model_changed or v_row.status not in ('approved', 'client_ready') then
    raise exception 'render_status_move' using errcode = '22023';
  end if;

  v_payload := jsonb_build_object('renderId', v_row.id, 'renderNo', v_row.render_no, 'from', v_row.status,
    'reason', 'model_changed');
  if p_choice = 'keep' then
    select max(o.updated_at) into v_newest
    from public.model_object o where o.project_id = v_row.project_id and o.tenant_id = v_tenant;
    update public.render
      set model_changed = false,
        model_checked_at = greatest(coalesce(v_row.model_checked_at, v_row.created_at), coalesce(v_newest, now()))
      where id = p_render;
  elsif p_choice = 'outdated' then
    update public.render set status = 'outdated', model_changed = false where id = p_render;
    perform private.write_event_log('render.outdated', 'project', v_row.project_id, v_payload, null);
  else
    update public.render set status = 'hidden' where id = p_render;
    perform private.write_event_log('render.hidden_from_client', 'project', v_row.project_id, v_payload, null);
  end if;

  select * into v_row from public.render r where r.id = p_render;
  return jsonb_build_object('render_id', v_row.id, 'status', v_row.status, 'model_changed', v_row.model_changed);
end
$$;
revoke all on function public.set_render_model_change(uuid, text) from public, anon, service_role;
grant execute on function public.set_render_model_change(uuid, text) to authenticated;

-- 7. The review item closes once the choice is made, whichever path makes it.
create function private.render_model_changed_resolve()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if old.model_changed and old.status in ('approved', 'client_ready')
    and (not new.model_changed or new.status not in ('approved', 'client_ready')) then
    perform private.resolve_review_item(new.project_id, 'render_model_changed', new.id::text);
  end if;
  return null;
end
$$;
revoke all on function private.render_model_changed_resolve() from public;

create trigger render_model_changed_resolve
  after update of status, model_changed on public.render
  for each row execute function private.render_model_changed_resolve();
