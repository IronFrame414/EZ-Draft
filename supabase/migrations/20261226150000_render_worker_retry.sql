-- EZD-3143 (2.5D build spec "Rendering pipeline > Flow of one render" steps 3 to 6: Queued, Rendering, Done, and "A
-- failure retries once, then shows Failed with the error"; AC-EZD-3143-1..4; CLAUDE.md rule 4).
--
-- For bundle renders (render.inputs renderKind 'bundle', 20261225220001_render_bundle.sql) only; an AI render keeps
-- one try (max_attempts 1) and its worker claim still counts no attempt, so its lease runs out to the cloud as before.
-- 1. A bundle render's job has two tries (max_attempts 2), set when it is queued (queue_render and retry_render both
--    go through private.render_enqueue).
-- 2. A worker claim of a bundle job counts an attempt, and is offered only while attempts < max_attempts.
-- 3. public.render_worker_fail: the worker reports that its claim failed, with one of a fixed list of codes. The key
--    hash is checked as in the other render_worker_* functions, and the claim must still be its own (job running under
--    the given run id, in its company, render running, a bundle render): else worker_claim_lost. The first failure puts
--    the job back in the queue (render back to pending, the error kept on the job); the second fails the job with the
--    code, and job_render_failed (20261206220000_render.sql) fails the render with that code, uncharged.
-- 4. A bundle claim whose lease ran out counts the same way, with the code lease_expired: the worker's next claim
--    first sweeps its own company's expired bundle claims (requeue on the first try, fail on the second).
-- 5. render_touch (20261225220001_render_bundle.sql) gains one status move, running -> pending, allowed only inside
--    the requeue (a transaction-local setting names the render, the set_render_bundle pattern). Every other check is
--    word for word the same.
-- A requeued job waits run_after = now() + the worker timeout, as render_enqueue does for a routable worker. A bundle
-- render is never charged: worker completion is $0.00 (render_charge, ran_on 'worker'), and a failed render's cost is
-- cleared by job_render_failed; no allowance is drawn on either path.
-- 6. Nor are credits (20261211210000_render_credits.sql): the queue backstop does not decide or refuse credits for a
--    bundle render, and its completion records no credit use. Both triggers are recreated as they were, with the one
--    condition added to their when clause; their functions are unchanged.

-- 1. Two tries for a bundle render's job.
create or replace function private.render_enqueue(p_render uuid, p_tenant uuid, p_project uuid, p_user uuid)
returns uuid
language plpgsql
volatile
security invoker
set search_path = ''
as $$
declare
  v_job uuid;
  v_tier text;
  v_bundle boolean;
  v_run_after timestamptz := now();
begin
  select r.tier, coalesce(r.inputs ->> 'renderKind' = 'bundle', false) into v_tier, v_bundle
  from public.render r where r.id = p_render;
  if private.render_worker_routable(p_tenant, v_tier) then
    v_run_after := now() + private.render_worker_timeout(p_tenant);
  end if;
  insert into public.job (tenant_id, project_id, kind, payload, status, max_attempts, run_after, created_by)
  values (p_tenant, p_project, 'render', jsonb_build_object('renderId', p_render), 'queued',
    case when v_bundle then 2 else 1 end, v_run_after, p_user)
  returning id into v_job;
  update public.render set job_id = v_job where id = p_render;
  return v_job;
end
$$;
revoke all on function private.render_enqueue(uuid, uuid, uuid, uuid) from public;

-- 5. render_touch: 20261225220001's, with running -> pending inside the requeue only.
create or replace function private.render_touch()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_bundle boolean;
begin
  v_bundle := new.inputs is distinct from old.inputs
    and coalesce(current_setting('ezd.render_bundle', true), '') = old.id::text
    and old.status = 'pending' and old.job_id is null and new.job_id is null
    and new.inputs = old.inputs || jsonb_build_object('renderKind', 'bundle', 'bundle', new.inputs -> 'bundle')
    and jsonb_typeof(new.inputs -> 'bundle') = 'object';
  if new.id is distinct from old.id or new.tenant_id is distinct from old.tenant_id
    or new.project_id is distinct from old.project_id or new.model_version_id is distinct from old.model_version_id
    or new.site_photo_id is distinct from old.site_photo_id or new.tier is distinct from old.tier
    or new.style is distinct from old.style or new.instructions is distinct from old.instructions
    or (new.inputs is distinct from old.inputs and not v_bundle)
    or new.visible_object_ids is distinct from old.visible_object_ids
    or new.render_no is distinct from old.render_no or new.design_option_id is distinct from old.design_option_id
    or new.created_by is distinct from old.created_by or new.created_at is distinct from old.created_at
  then
    raise exception 'render_fixed_columns' using errcode = '42501';
  end if;
  if new.status is distinct from old.status and not (
    (old.status = 'pending' and new.status in ('running', 'failed'))
    or (old.status = 'running' and new.status in ('needs_review', 'failed'))
    or (old.status = 'failed' and new.status = 'pending')
    or (old.status = 'running' and new.status = 'pending'
      and coalesce(current_setting('ezd.render_requeue', true), '') = old.id::text)
    or old.status not in ('pending', 'running', 'failed')
  ) then
    raise exception 'render_status_move' using errcode = '22023';
  end if;
  new.updated_at := now();
  return new;
end
$$;
revoke all on function private.render_touch() from public;

-- 3, 4. One failure of a running bundle job: back to the queue while a try is left, else failed with the code.
-- Answers 'queued' or 'failed'. The caller has checked the claim and holds the job row.
create function private.render_worker_retry_or_fail(p_job uuid, p_code text)
returns text
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_job public.job;
  v_render uuid;
begin
  select * into v_job from public.job j where j.id = p_job;
  select r.id into v_render from public.render r
  where r.job_id = v_job.id and r.tenant_id = v_job.tenant_id and r.status = 'running';
  if v_job.attempts < v_job.max_attempts and v_render is not null then
    update public.job j
    set status = 'queued',
      error = p_code,
      run_id = null,
      lease_expires_at = null,
      run_after = now() + private.render_worker_timeout(v_job.tenant_id)
    where j.id = v_job.id;
    perform set_config('ezd.render_requeue', v_render::text, true);
    update public.render r set status = 'pending' where r.id = v_render;
    perform set_config('ezd.render_requeue', '', true);
    return 'queued';
  end if;
  -- job_render_failed fails the render with this code, uncharged.
  update public.job j
  set status = 'failed',
    error = p_code,
    run_id = null,
    lease_expires_at = null,
    finished_at = now()
  where j.id = v_job.id;
  return 'failed';
end
$$;
revoke all on function private.render_worker_retry_or_fail(uuid, text) from public, anon, authenticated, service_role;

-- 4. The company's bundle claims whose lease ran out, each counted as one failure (lease_expired).
create function private.render_worker_sweep_expired(p_tenant uuid)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_job uuid;
begin
  for v_job in
    select j.id
    from public.job j
    join public.render r on r.job_id = j.id and r.tenant_id = j.tenant_id
    where j.tenant_id = p_tenant
      and j.kind = 'render'
      and j.status = 'running'
      and j.lease_expires_at < now()
      and r.status = 'running'
      and r.inputs ->> 'renderKind' = 'bundle'
    for update of j skip locked
  loop
    perform private.render_worker_retry_or_fail(v_job, 'lease_expired');
  end loop;
end
$$;
revoke all on function private.render_worker_sweep_expired(uuid) from public, anon, authenticated, service_role;

-- 2. render_worker_claim (20261209120300_render_worker_routing.sql), with the sweep first and a bundle claim counting
-- an attempt, offered only while one is left. Same arguments, answer and grants.
create or replace function public.render_worker_claim(p_key_hash text)
returns table (
  job_id uuid,
  run_id uuid,
  tenant_id uuid,
  project_id uuid,
  render_id uuid,
  tier text,
  style text,
  instructions text,
  mask text,
  inputs jsonb,
  lease_seconds integer
)
language plpgsql
volatile
security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  v_worker public.render_worker;
  v_timeout interval;
  v_job uuid;
  v_render uuid;
  v_bundle boolean;
  v_run uuid := gen_random_uuid();
begin
  perform private.require_api_gate();
  v_worker := private.render_worker_by_key(p_key_hash);
  update public.render_worker w set last_heartbeat_at = now() where w.id = v_worker.id;
  if not v_worker.routable
    or not coalesce((select s.local_first from public.render_worker_setting s
      where s.tenant_id = v_worker.tenant_id), true) then
    return;
  end if;
  v_timeout := private.render_worker_timeout(v_worker.tenant_id);
  perform private.render_worker_sweep_expired(v_worker.tenant_id);

  select j.id, r.id, coalesce(r.inputs ->> 'renderKind' = 'bundle', false) into v_job, v_render, v_bundle
  from public.job j
  join public.render r on r.job_id = j.id and r.tenant_id = j.tenant_id
  where j.tenant_id = v_worker.tenant_id
    and j.kind = 'render'
    and j.status = 'queued'
    and r.status = 'pending'
    and r.tier = any (v_worker.tiers)
    and (r.inputs ->> 'renderKind' is distinct from 'bundle' or j.attempts < j.max_attempts)
  order by j.run_after, j.created_at
  for update of j skip locked
  limit 1;
  if v_job is null then
    return;
  end if;

  update public.job j
  set status = 'running',
    run_id = v_run,
    lease_expires_at = now() + v_timeout,
    attempts = j.attempts + case when v_bundle then 1 else 0 end,
    started_at = coalesce(j.started_at, now())
  where j.id = v_job;
  update public.render r set status = 'running' where r.id = v_render;
  update public.render_worker w set last_job_id = v_job where w.id = v_worker.id;

  return query
    select v_job, v_run, r.tenant_id, r.project_id, r.id, r.tier, r.style, r.instructions, r.mask, r.inputs,
      extract(epoch from v_timeout)::integer
    from public.render r where r.id = v_render;
end
$$;
revoke all on function public.render_worker_claim(text) from public, authenticated, service_role;
grant execute on function public.render_worker_claim(text) to anon;

-- 3. The worker's claim failed. Answers 'queued' (one try left: the render reads Queued again) or 'failed'.
create function public.render_worker_fail(p_key_hash text, p_job uuid, p_run uuid, p_code text)
returns text
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_worker public.render_worker;
  v_job uuid;
begin
  perform private.require_api_gate();
  v_worker := private.render_worker_by_key(p_key_hash);
  update public.render_worker w set last_heartbeat_at = now() where w.id = v_worker.id;
  if p_code is null or p_code not in
    ('bundle_download_failed', 'bundle_image_path_invalid', 'runner_failed', 'upload_failed') then
    raise exception 'invalid_input' using errcode = '22023';
  end if;
  select j.id into v_job
  from public.job j
  join public.render r on r.job_id = j.id and r.tenant_id = j.tenant_id
  where j.id = p_job and j.run_id = p_run and j.status = 'running' and j.kind = 'render'
    and j.tenant_id = v_worker.tenant_id and r.status = 'running'
    and r.inputs ->> 'renderKind' = 'bundle'
  for update of j;
  if v_job is null then
    raise exception 'worker_claim_lost' using errcode = 'P0002';
  end if;
  return private.render_worker_retry_or_fail(v_job, p_code);
end
$$;
revoke all on function public.render_worker_fail(text, uuid, uuid, text) from public, authenticated, service_role;
grant execute on function public.render_worker_fail(text, uuid, uuid, text) to anon;

-- 6. No credits for a bundle render.
drop trigger render_credit_backstop_queue on public.render;
create trigger render_credit_backstop_queue
  before update of job_id on public.render
  for each row
  when (new.job_id is not null and new.job_id is distinct from old.job_id
    and new.inputs ->> 'renderKind' is distinct from 'bundle')
  execute function private.render_credit_backstop();

drop trigger render_credit_record on public.render;
create trigger render_credit_record
  after update on public.render
  for each row
  when (old.charged_at is null and new.charged_at is not null and new.credit_kind is not null
    and new.inputs ->> 'renderKind' is distinct from 'bundle')
  execute function private.render_credit_record();
