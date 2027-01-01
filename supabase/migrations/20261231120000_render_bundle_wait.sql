-- EZD-3144 (2.5D build spec "Render worker": "When no worker is online, jobs wait in the queue and the UI says so.";
-- audit row "Jobs wait when no worker is online | ... falls back to the cloud AI path | Remove fallback";
-- AC-EZD-3144-1..4; vault/build/assumptions/EZD-3144.md).
--
-- For bundle renders (render.inputs renderKind 'bundle', 20261225220001_render_bundle.sql) only; AI renders keep the
-- EZD-1104a routing (a job the worker has not claimed by run_after runs on the cloud).
-- 1. The app's own job runner never claims a bundle render's job: public.job_claim (20261022130001) leaves it alone
--    in both of its branches, queued at any run_after and running with an expired lease. So the job waits with no time
--    limit until a worker with a fresh heartbeat claims it (public.render_worker_claim), and no provider is called for
--    it. An expired bundle claim goes back to the queue through the worker's sweep (20261226150000), not to the cloud.
--    public.job_fail_expired is unchanged: a bundle claim on its last try whose lease ran out fails with
--    lease_expired, the same answer the worker's sweep gives.
-- 2. public.render_worker_claim offers bundle jobs even when Use local worker first is off: that switch picks the
--    worker over the cloud for AI renders, and a bundle render has no cloud path. With it off, only bundle jobs are
--    offered. Otherwise word for word 20261226150000's.
-- 3. public.render_worker_waiting(p_project): the Render view's waiting note. Yes when the project has a Queued bundle
--    render (render pending, its job queued) and the company has no worker online (none connected, or none routable
--    with a heartbeat within the timeout). Any member who can see the project; a yes or no only.

-- 1. job_claim with bundle render jobs left out.
create or replace function public.job_claim(p_run_id uuid, p_lease_seconds int, p_only_tenant uuid default null)
returns setof public.job
language sql
volatile
set search_path = ''
as $$
  update public.job
  set status = 'running',
    run_id = p_run_id,
    lease_expires_at = now() + make_interval(secs => p_lease_seconds),
    attempts = attempts + 1,
    started_at = coalesce(started_at, now()),
    error = case when status = 'running' then 'lease_expired' else error end
  where id = (
    select j.id
    from public.job j
    where (
        (j.status = 'queued' and j.run_after <= now())
        or (j.status = 'running' and j.lease_expires_at < now() and j.attempts < j.max_attempts)
      )
      and (p_only_tenant is null or j.tenant_id = p_only_tenant)
      and not (j.kind = 'render' and exists (
        select 1 from public.render r
        where r.job_id = j.id and r.tenant_id = j.tenant_id and r.inputs ->> 'renderKind' = 'bundle'))
    order by j.run_after, j.created_at
    for update skip locked
    limit 1
  )
  returning *
$$;
revoke all on function public.job_claim(uuid, int, uuid) from public, anon, authenticated, service_role;
grant execute on function public.job_claim(uuid, int, uuid) to service_role;

-- 2. render_worker_claim (20261226150000_render_worker_retry.sql) with bundle jobs offered when local first is off.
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
  v_local_first boolean;
  v_run uuid := gen_random_uuid();
begin
  perform private.require_api_gate();
  v_worker := private.render_worker_by_key(p_key_hash);
  update public.render_worker w set last_heartbeat_at = now() where w.id = v_worker.id;
  if not v_worker.routable then
    return;
  end if;
  v_local_first := coalesce((select s.local_first from public.render_worker_setting s
    where s.tenant_id = v_worker.tenant_id), true);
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
    and (v_local_first or r.inputs ->> 'renderKind' = 'bundle')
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

-- 3. The Render view's waiting note.
create function public.render_worker_waiting(p_project uuid)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_tenant uuid := private.tenant_id();
begin
  perform private.require_api_gate();
  if v_tenant is null then
    raise exception 'permission_denied' using errcode = '42501';
  end if;
  if p_project is null or not private.can_see_project(p_project) then
    return false;
  end if;
  return exists (
      select 1
      from public.render r
      join public.job j on j.id = r.job_id and j.tenant_id = r.tenant_id
      where r.tenant_id = v_tenant
        and r.project_id = p_project
        and r.status = 'pending'
        and r.inputs ->> 'renderKind' = 'bundle'
        and j.kind = 'render'
        and j.status = 'queued'
    )
    and not exists (
      select 1 from public.render_worker w
      where w.tenant_id = v_tenant
        and w.revoked_at is null
        and w.routable
        and w.last_heartbeat_at > now() - private.render_worker_timeout(v_tenant)
    );
end
$$;
revoke all on function public.render_worker_waiting(uuid) from public, anon, service_role;
grant execute on function public.render_worker_waiting(uuid) to authenticated;
