-- EZD-1101 (AC-EZD-1101-1 "A queued render moves through statuses and stores its inputs"; 03c render, render_comment;
-- S08 States, Permissions, Decisions 10 and 11; 03b rules 2 and 8; 13b R2; vault/build/assumptions/EZD-1101.md Settled
-- and Open rows; CLAUDE.md rule 4).
--
-- 1. public.render: one AI render of a project, the reproducible record of what was shown. 03c's columns plus
--    tenant_id, id, job_id (the job that runs it now), created_at, updated_at. Status flow here: pending -> running ->
--    needs review, or failed; Retry puts a failed row back to pending (Settled "Status flow"). Later moves (approved,
--    rejected, client-ready, outdated, hidden) belong to EZD-1114 and EZD-1115. cost_usd is a money field (03b rule 2;
--    13b R2; app/src/server/db/money-fields.ts) and is never charged on a failed render (S08 Decision 11).
-- 2. public.render_comment (20261206220001_render_comment.sql, one table per file): pins on a render.
-- 3. RLS: select by tenant and project scope, the API gate; no write policy, so members write only through the
--    functions below and the job writes with the secret key (render_tier_model precedent, EZD-1102).
-- 4. public.request_render: one transaction checks the gate, project scope and the member's own Run <tier> renders
--    switch, takes a checkpoint of the saved rows (Settled "Which model version a render records"; no edit lock,
--    S08 Decision 10), numbers the render, inserts it pending with its inputs and queues its render job.
--    public.retry_render puts a failed render back to pending with a new job.
-- 5. A failed render job (handler error, lease lost, any path) fails its render: the job_render_failed trigger.
-- 6. The version cleanup never deletes a version a render points at (as EZD-919 did for sent_package).
-- 7. Storage: the first renders select policy (project scope; the app serves the files through signed links).
--    Writes stay with the secret key (the render job).

create table public.render (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenant (id) on delete cascade,
  project_id uuid not null,
  model_version_id uuid not null references public.model_version (id),
  camera_view_id uuid references public.camera_view (id) on delete set null,
  site_photo_id uuid,
  tier text not null check (tier in ('fast', 'standard', 'photoreal')),
  style text check (style is null or char_length(style) between 1 and 40),
  instructions text check (instructions is null or char_length(instructions) <= 4000),
  mask text,
  inputs jsonb not null default '{}'::jsonb
    check (jsonb_typeof(inputs) = 'object' and octet_length(inputs::text) <= 65536),
  visible_object_ids uuid[] not null default '{}'
    check (array_position(visible_object_ids, null) is null and cardinality(visible_object_ids) <= 20000),
  code text check (code is null or code ~ '^[A-Z][0-9]{2}$'),
  name text check (name is null or (char_length(name) between 1 and 80 and name = btrim(name))),
  render_no integer not null check (render_no > 0),
  previous_render_id uuid references public.render (id) on delete set null,
  design_option_id uuid,
  output_path text,
  thumb_path text,
  preview_path text,
  cost_usd numeric(10, 4) check (cost_usd is null or cost_usd >= 0),
  status text not null default 'pending' check (status in ('pending', 'running', 'failed', 'needs_review',
    'approved', 'rejected', 'client_ready', 'outdated', 'hidden')),
  model_changed boolean not null default false,
  error_text text check (error_text is null or error_text ~ '^[a-z][a-z0-9_]{0,63}$'),
  job_id uuid references public.job (id) on delete set null,
  created_by uuid references public.app_user (id) on delete set null,
  approved_by uuid references public.app_user (id) on delete set null,
  approved_at timestamptz,
  client_ready_by uuid references public.app_user (id) on delete set null,
  client_ready_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (project_id, tenant_id) references public.project (id, tenant_id) on delete cascade,
  -- The EZD-1009 design option is a model object (vault/build/assumptions/EZD-1009.md); null = the base model.
  foreign key (project_id, design_option_id) references public.model_object (project_id, object_id),
  unique (project_id, render_no),
  constraint render_one_source check (camera_view_id is null or site_photo_id is null),
  -- Failed renders are not charged (S08 Decision 11).
  constraint render_failed_free check (status <> 'failed' or coalesce(cost_usd, 0) = 0),
  constraint render_output_path_check check (
    output_path is null
    or output_path ~ ('^' || tenant_id::text || '/' || project_id::text || '/' || id::text || '/full\.(png|jpg|webp)$')),
  constraint render_preview_path_check check (
    preview_path is null or preview_path = tenant_id::text || '/' || project_id::text || '/' || id::text || '/1600.jpg'),
  constraint render_thumb_path_check check (
    thumb_path is null or thumb_path = tenant_id::text || '/' || project_id::text || '/' || id::text || '/400.jpg'),
  constraint render_mask_path_check check (
    mask is null or mask = tenant_id::text || '/' || project_id::text || '/' || id::text || '/mask.png'),
  -- A finished render has its three files.
  constraint render_done_has_files check (
    status in ('pending', 'running', 'failed')
    or (output_path is not null and preview_path is not null and thumb_path is not null))
);

create unique index render_code_idx on public.render (project_id, code) where code is not null;
create index render_tenant_id_idx on public.render (tenant_id);
create index render_project_id_idx on public.render (project_id, created_at);
create index render_model_version_id_idx on public.render (model_version_id);
create index render_camera_view_id_idx on public.render (camera_view_id);
create index render_previous_render_id_idx on public.render (previous_render_id);
create index render_job_id_idx on public.render (job_id);
create index render_created_by_idx on public.render (created_by);

alter table public.render enable row level security;

create policy render_select on public.render
  for select to authenticated
  using (
    tenant_id = (select private.tenant_id())
    and ((select private.all_projects()) or project_id = any ((select private.listed_project_ids())::uuid[]))
  );

create policy render_api_gate on public.render as restrictive for all to authenticated
  using ((select private.require_api_gate())) with check ((select private.require_api_gate()));

-- The standard grant; no write policy, so RLS refuses every member write (render_tier_model precedent).
grant select, insert, update, delete on public.render to authenticated;
grant select, insert, update, delete on public.render to service_role;

comment on table public.render is 'Data model entity: render (03c Tables render; EZD-1101)';

-- A row's identity and inputs never change; status moves only along the EZD-1101 flow from pending, running and
-- failed; updated_at follows every update.
create function private.render_touch()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.id is distinct from old.id or new.tenant_id is distinct from old.tenant_id
    or new.project_id is distinct from old.project_id or new.model_version_id is distinct from old.model_version_id
    or new.site_photo_id is distinct from old.site_photo_id or new.tier is distinct from old.tier
    or new.style is distinct from old.style or new.instructions is distinct from old.instructions
    or new.inputs is distinct from old.inputs or new.visible_object_ids is distinct from old.visible_object_ids
    or new.render_no is distinct from old.render_no or new.design_option_id is distinct from old.design_option_id
    or new.created_by is distinct from old.created_by or new.created_at is distinct from old.created_at
  then
    raise exception 'render_fixed_columns' using errcode = '42501';
  end if;
  if new.status is distinct from old.status and not (
    (old.status = 'pending' and new.status in ('running', 'failed'))
    or (old.status = 'running' and new.status in ('needs_review', 'failed'))
    or (old.status = 'failed' and new.status = 'pending')
    or old.status not in ('pending', 'running', 'failed')
  ) then
    raise exception 'render_status_move' using errcode = '22023';
  end if;
  new.updated_at := now();
  return new;
end
$$;
revoke all on function private.render_touch() from public;

create trigger render_touch
  before update on public.render
  for each row execute function private.render_touch();

-- The caller of a render request: gate, claims, project scope and their own Run <tier> renders switch, read live.
-- Answers the caller's tenant; raises 42501 or P0002.
create function private.render_caller(p_project uuid, p_tier text)
returns uuid
language plpgsql
stable
security invoker
set search_path = ''
as $$
declare
  v_tenant uuid;
  v_membership uuid;
begin
  perform private.require_api_gate();
  v_tenant := private.tenant_id();
  v_membership := nullif(auth.jwt() ->> 'membership_id', '')::uuid;
  if v_tenant is null or private.app_user_id() is null or v_membership is null then
    raise exception 'permission_denied' using errcode = '42501';
  end if;
  if p_tier is null or p_tier not in ('fast', 'standard', 'photoreal') then
    raise exception 'invalid_input' using errcode = '22023';
  end if;
  if not exists (
    select 1 from public.user_permission up
    where up.membership_id = v_membership
      and up.tenant_id = v_tenant
      and up.permission_key = 'run_' || p_tier || '_renders'
      and up.granted
  ) then
    raise exception 'permission_denied' using errcode = '42501';
  end if;
  if p_project is null or not private.can_see_project(p_project) then
    raise exception 'project_not_found' using errcode = 'P0002';
  end if;
  return v_tenant;
end
$$;
revoke all on function private.render_caller(uuid, text) from public;

-- Queues the render job of a pending render and points the row at it.
create function private.render_enqueue(p_render uuid, p_tenant uuid, p_project uuid, p_user uuid)
returns uuid
language plpgsql
volatile
security invoker
set search_path = ''
as $$
declare
  v_job uuid;
begin
  insert into public.job (tenant_id, project_id, kind, payload, status, max_attempts, created_by)
  values (p_tenant, p_project, 'render', jsonb_build_object('renderId', p_render), 'queued', 1, p_user)
  returning id into v_job;
  update public.render set job_id = v_job where id = p_render;
  return v_job;
end
$$;
revoke all on function private.render_enqueue(uuid, uuid, uuid, uuid) from public;

-- Request a render (S08 Generate; EZD-1109 calls it). The inputs are stored as given: camera view or site photo,
-- tier, style, instructions, inputs json, the visible object ids captured at request, design option, previous
-- render and name. Answers { render_id, job_id, render_no, model_version_id }; job_id is null when p_queue is false.
create function public.request_render(
  p_project uuid,
  p_tier text,
  p_camera_view uuid default null,
  p_site_photo uuid default null,
  p_style text default null,
  p_instructions text default null,
  p_inputs jsonb default '{}'::jsonb,
  p_visible_object_ids uuid[] default '{}',
  p_design_option uuid default null,
  p_previous_render uuid default null,
  p_name text default null,
  p_queue boolean default true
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
  v_version uuid;
  v_no integer;
  v_id uuid;
  v_job uuid;
begin
  perform private.require_api_gate();
  v_tenant := private.render_caller(p_project, p_tier);
  v_user := private.app_user_id();
  if p_inputs is null or jsonb_typeof(p_inputs) <> 'object' or p_visible_object_ids is null
    or (p_camera_view is not null and p_site_photo is not null)
  then
    raise exception 'invalid_input' using errcode = '22023';
  end if;
  if p_camera_view is not null and not exists (
    select 1 from public.camera_view v
    where v.id = p_camera_view and v.project_id = p_project and v.tenant_id = v_tenant
  ) then
    raise exception 'camera_view_not_found' using errcode = 'P0002';
  end if;
  if p_previous_render is not null and not exists (
    select 1 from public.render r
    where r.id = p_previous_render and r.project_id = p_project and r.tenant_id = v_tenant
  ) then
    raise exception 'render_not_found' using errcode = 'P0002';
  end if;
  if p_design_option is not null and not exists (
    select 1 from public.model_object o
    where o.project_id = p_project and o.object_id = p_design_option and o.tenant_id = v_tenant
      and o.type = 'design_option' and not o.deleted
  ) then
    raise exception 'design_option_not_found' using errcode = 'P0002';
  end if;

  -- The saved rows as they are now (make_checkpoint takes the project's edit_lock row lock, which also keeps
  -- render_no in order between two requests). No edit lock is needed (S08 Decision 10).
  v_version := private.make_checkpoint(p_project, v_user);
  select coalesce(max(r.render_no), 0) + 1 into v_no from public.render r where r.project_id = p_project;

  insert into public.render (tenant_id, project_id, model_version_id, camera_view_id, site_photo_id, tier, style,
    instructions, inputs, visible_object_ids, render_no, previous_render_id, design_option_id, name, created_by)
  values (v_tenant, p_project, v_version, p_camera_view, p_site_photo, p_tier, p_style, p_instructions, p_inputs,
    p_visible_object_ids, v_no, p_previous_render, p_design_option, p_name, v_user)
  returning id into v_id;

  -- p_queue false leaves the row pending with no job, so the guide image and mask can be uploaded to the row's folder
  -- first (Settled "Storage": uploads after the row exists); public.queue_render then queues it.
  if coalesce(p_queue, true) then
    v_job := private.render_enqueue(v_id, v_tenant, p_project, v_user);
  end if;
  return jsonb_build_object('render_id', v_id, 'job_id', v_job, 'render_no', v_no, 'model_version_id', v_version);
exception
  when check_violation or invalid_text_representation or not_null_violation then
    raise exception 'invalid_input' using errcode = '22023';
end
$$;
revoke all on function public.request_render(uuid, text, uuid, uuid, text, text, jsonb, uuid[], uuid, uuid, text, boolean)
  from public, anon, service_role;
grant execute on function public.request_render(uuid, text, uuid, uuid, text, text, jsonb, uuid[], uuid, uuid, text, boolean)
  to authenticated;

-- Retry a failed render (S08 States "Render failed: row shows error and Retry"): the same row goes back to pending,
-- with its inputs and model version unchanged, and a new job. Answers { render_id, job_id }.
create function public.retry_render(p_render uuid)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_tenant uuid;
  v_row public.render;
  v_job uuid;
begin
  perform private.require_api_gate();
  v_tenant := private.tenant_id();
  if v_tenant is null or p_render is null then
    raise exception 'render_not_found' using errcode = 'P0002';
  end if;
  select * into v_row from public.render r where r.id = p_render and r.tenant_id = v_tenant for update;
  if not found or not private.can_see_project(v_row.project_id) then
    raise exception 'render_not_found' using errcode = 'P0002';
  end if;
  perform private.render_caller(v_row.project_id, v_row.tier);
  if v_row.status <> 'failed' then
    raise exception 'render_not_failed' using errcode = '22023';
  end if;
  update public.render set status = 'pending', error_text = null, cost_usd = null where id = p_render;
  v_job := private.render_enqueue(p_render, v_tenant, v_row.project_id, private.app_user_id());
  return jsonb_build_object('render_id', p_render, 'job_id', v_job);
end
$$;
revoke all on function public.retry_render(uuid) from public, anon, service_role;
grant execute on function public.retry_render(uuid) to authenticated;

-- Queue a render requested with p_queue false, once its inputs are uploaded. The same caller checks as the request;
-- only a pending row with no job yet. Answers { render_id, job_id }.
create function public.queue_render(p_render uuid)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_tenant uuid;
  v_row public.render;
  v_job uuid;
begin
  perform private.require_api_gate();
  v_tenant := private.tenant_id();
  if v_tenant is null or p_render is null then
    raise exception 'render_not_found' using errcode = 'P0002';
  end if;
  select * into v_row from public.render r where r.id = p_render and r.tenant_id = v_tenant for update;
  if not found or not private.can_see_project(v_row.project_id) then
    raise exception 'render_not_found' using errcode = 'P0002';
  end if;
  perform private.render_caller(v_row.project_id, v_row.tier);
  if v_row.status <> 'pending' or v_row.job_id is not null then
    raise exception 'render_already_queued' using errcode = '22023';
  end if;
  v_job := private.render_enqueue(p_render, v_tenant, v_row.project_id, private.app_user_id());
  return jsonb_build_object('render_id', p_render, 'job_id', v_job);
end
$$;
revoke all on function public.queue_render(uuid) from public, anon, service_role;
grant execute on function public.queue_render(uuid) to authenticated;

-- Every way a render job ends failed (handler error, lease lost, no handler) fails its render, uncharged. Only the
-- render's current job counts, so an old job never touches a retried row.
create function private.job_render_failed()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.render r
  set status = 'failed', error_text = coalesce(new.error, 'handler_failed'), cost_usd = null
  where r.job_id = new.id and r.tenant_id = new.tenant_id and r.status in ('pending', 'running');
  return null;
end
$$;
revoke all on function private.job_render_failed() from public;

create trigger job_render_failed
  after update of status on public.job
  for each row
  when (new.kind = 'render' and new.status = 'failed' and old.status is distinct from 'failed')
  execute function private.job_render_failed();

-- Storage: renders/<tenant>/<project>/<render_id>/... read by project scope (signed links are made with the
-- caller's client); no insert, update or delete policy, so only the secret key writes.
create policy storage_renders_select on storage.objects
  for select to authenticated
  using (
    bucket_id = 'renders'
    and (storage.foldername(name))[1] = (select private.tenant_id())::text
    and ((select private.all_projects())
      or (storage.foldername(name))[2] = any ((select private.listed_project_ids())::text[]))
  );

-- 6. The version cleanup (EZD-123, 20261206010000_version_cleanup_skips_flagged.sql) never lists, stamps or deletes a
--    version a render points at: render.model_version_id has no delete action, and a render stays a reproducible
--    record of what was shown (03c render). Both functions are 20261206010000's with the one render line added after
--    each sent_package line; their grants are kept by create or replace.

create or replace function public.run_version_cleanup(p_tenant uuid, p_now timestamptz, p_dry_run boolean default false)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_defaults jsonb;
  v_age integer;
  v_grace integer;
  v_delete uuid[];
  v_due uuid[];
  v_row record;
begin
  perform private.require_api_gate();
  if p_tenant is null or p_now is null or p_dry_run is null then
    raise exception 'invalid_input' using errcode = '22023';
  end if;
  select t.defaults into v_defaults from public.tenant t where t.id = p_tenant;
  if not found then
    return jsonb_build_object('deleted', '[]'::jsonb, 'due', '[]'::jsonb);
  end if;
  v_age := private.cleanup_days(v_defaults, 'version_cleanup_age', 30);
  v_grace := private.cleanup_days(v_defaults, 'version_cleanup_grace', 7);

  select coalesce(array_agg(v.id order by v.created_at, v.id), '{}') into v_delete
  from public.model_version v
  where v.tenant_id = p_tenant
    and not v.is_sent and not v.is_snapshot
    and not exists (select 1 from public.sent_package s where s.model_version_id = v.id)
    and not exists (select 1 from public.render r where r.model_version_id = v.id)
    and v.cleanup_shown_at is not null
    and v.cleanup_shown_at < p_now
    and v.cleanup_shown_at <= p_now - make_interval(days => v_grace)
    -- Never a row younger than age, also when age was raised after the row was shown (AC-EZD-123-7).
    and v.created_at <= p_now - make_interval(days => v_age);

  select coalesce(array_agg(v.id order by v.created_at, v.id), '{}') into v_due
  from public.model_version v
  where v.tenant_id = p_tenant
    and not v.is_sent and not v.is_snapshot
    and not exists (select 1 from public.sent_package s where s.model_version_id = v.id)
    and not exists (select 1 from public.render r where r.model_version_id = v.id)
    and v.cleanup_shown_at is null
    and v.created_at <= p_now - make_interval(days => v_age);

  if p_dry_run then
    return jsonb_build_object('deleted', to_jsonb(v_delete), 'due', to_jsonb(v_due));
  end if;

  -- (a) Deletes, then the event log per project.
  for v_row in
    with gone as (
      delete from public.model_version v
      where v.id = any (v_delete) and v.tenant_id = p_tenant
        and not v.is_sent and not v.is_snapshot
        and not exists (select 1 from public.sent_package s where s.model_version_id = v.id)
        and not exists (select 1 from public.render r where r.model_version_id = v.id)
      returning v.id, v.project_id
    )
    select g.project_id, array_agg(g.id order by g.id) as ids from gone g group by g.project_id
  loop
    perform private.write_event_log_as('cleanup.deleted', p_tenant, null, 'project', v_row.project_id,
      jsonb_build_object('versionIds', to_jsonb(v_row.ids[1:100]), 'count', cardinality(v_row.ids), 'by', 'run'),
      null);
  end loop;

  -- (b) Stamps, then (c) the event log and cleanup_due per project.
  for v_row in
    with shown as (
      update public.model_version v set cleanup_shown_at = p_now
      where v.id = any (v_due) and v.tenant_id = p_tenant
        and not v.is_sent and not v.is_snapshot and v.cleanup_shown_at is null
      returning v.id, v.project_id
    )
    select s.project_id, array_agg(s.id order by s.id) as ids from shown s group by s.project_id
  loop
    perform private.write_event_log_as('cleanup.due', p_tenant, null, 'project', v_row.project_id,
      jsonb_build_object('versionIds', to_jsonb(v_row.ids[1:100]), 'count', cardinality(v_row.ids)), null);
    perform private.create_notification(p_tenant, m.user_id, 'cleanup_due', v_row.project_id, '{}'::jsonb,
      '/projects/' || v_row.project_id::text)
    from public.membership m
    where m.tenant_id = p_tenant
      and m.status = 'active'
      and exists (
        select 1 from public.user_permission up
        where up.membership_id = m.id and up.tenant_id = p_tenant
          and up.permission_key = 'edit_model' and up.granted);
  end loop;

  return jsonb_build_object('deleted', to_jsonb(v_delete), 'due', to_jsonb(v_due));
end
$$;

create or replace function public.save_cleanup_choices(
  p_project uuid, p_lock_epoch bigint, p_keep jsonb, p_delete uuid[])
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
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
      null);
  end if;

  return jsonb_build_object('status', 'saved', 'tenant_id', v_tenant,
    'kept', to_jsonb(v_kept), 'deleted', to_jsonb(v_deleted));
end
$$;
