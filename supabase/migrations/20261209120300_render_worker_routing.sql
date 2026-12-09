-- EZD-1104a (part 4 of 4; see 20261209120000_render_worker.sql): render.ran_on, routing, charging and the worker's
-- and members' functions (header sections 3 to 6).

-- 3. Where a render ran.
alter table public.render
  add column ran_on text check (ran_on is null or ran_on in ('cloud', 'worker'));

-- 4. Routing.
-- The company's render_worker_timeout (Settings > Defaults, whole minutes 1 to 60, default 2).
create function private.render_worker_timeout(p_tenant uuid)
returns interval
language sql
stable
security definer
set search_path = ''
as $$
  select make_interval(mins => coalesce((
    select least(greatest(round((t.defaults ->> 'render_worker_timeout')::numeric), 1), 60)::int
    from public.tenant t
    where t.id = p_tenant
      and jsonb_typeof(t.defaults -> 'render_worker_timeout') = 'number'
  ), 2))
$$;
revoke all on function private.render_worker_timeout(uuid) from public, anon, authenticated, service_role;

-- Whether a render of p_tier is sent to the company's local worker now.
create function private.render_worker_routable(p_tenant uuid, p_tier text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((select s.local_first from public.render_worker_setting s where s.tenant_id = p_tenant), true)
    and exists (
      select 1 from public.render_worker w
      where w.tenant_id = p_tenant
        and w.revoked_at is null
        and w.routable
        and p_tier = any (w.tiers)
        and w.last_heartbeat_at > now() - private.render_worker_timeout(p_tenant)
    )
$$;
revoke all on function private.render_worker_routable(uuid, text) from public, anon, authenticated, service_role;

-- From 20261206220000_render.sql: the job waits run_after = now() + timeout when the worker takes the render.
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
  v_run_after timestamptz := now();
begin
  select r.tier into v_tier from public.render r where r.id = p_render;
  if private.render_worker_routable(p_tenant, v_tier) then
    v_run_after := now() + private.render_worker_timeout(p_tenant);
  end if;
  insert into public.job (tenant_id, project_id, kind, payload, status, max_attempts, run_after, created_by)
  values (p_tenant, p_project, 'render', jsonb_build_object('renderId', p_render), 'queued', 1, v_run_after, p_user)
  returning id into v_job;
  update public.render set job_id = v_job where id = p_render;
  return v_job;
end
$$;
revoke all on function private.render_enqueue(uuid, uuid, uuid, uuid) from public;

-- 5. From 20261209050000_render_allowance_spend.sql: a worker render is charged $0.00 and never draws the allowance.
create or replace function private.render_charge()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' and new.price_usd is null then
    select t.cost_usd_per_render into new.price_usd
    from public.render_tier_model t
    where t.tenant_id = new.tenant_id and t.tier = new.tier;
  end if;
  if new.status = 'needs_review' and new.charged_at is null
    and (tg_op = 'INSERT' or old.status in ('pending', 'running')) then
    if new.ran_on = 'worker' then
      new.cost_usd := 0;
      new.charged_at := now();
      return new;
    end if;
    if tg_op = 'UPDATE' then
      new.cost_usd := coalesce(new.price_usd, new.cost_usd);
    else
      new.cost_usd := coalesce(new.cost_usd, new.price_usd);
    end if;
    new.charged_at := now();
    perform private.charge_render_allowance(new.tenant_id, coalesce(new.cost_usd, 0), new.id);
  end if;
  return new;
end
$$;
revoke all on function private.render_charge() from public;

-- 6. The worker's functions. A key that matches no connected worker raises worker_key_invalid (42501): 401.
create function private.render_worker_by_key(p_key_hash text)
returns public.render_worker
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_worker public.render_worker;
begin
  if p_key_hash is null or p_key_hash !~ '^[0-9a-f]{64}$' then
    raise exception 'worker_key_invalid' using errcode = '42501';
  end if;
  select * into v_worker from public.render_worker w
  where w.key_hash = p_key_hash and w.revoked_at is null
  for update;
  if not found then
    raise exception 'worker_key_invalid' using errcode = '42501';
  end if;
  return v_worker;
end
$$;
revoke all on function private.render_worker_by_key(text) from public, anon, authenticated, service_role;

-- The one-time token for the worker's own key. The token is used once; the company's earlier worker is revoked.
create function public.render_worker_exchange(p_token_hash text, p_key_hash text, p_name text)
returns table (worker_id uuid, company text)
language plpgsql
volatile
security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  v_token public.render_worker_token;
  v_id uuid;
begin
  perform private.require_api_gate();
  if p_token_hash is null or p_token_hash !~ '^[0-9a-f]{64}$'
    or p_key_hash is null or p_key_hash !~ '^[0-9a-f]{64}$'
    or p_name is null or char_length(btrim(p_name)) not between 1 and 80 then
    raise exception 'invalid_input' using errcode = '22023';
  end if;
  select * into v_token from public.render_worker_token t
  where t.token_hash = p_token_hash
  for update;
  if not found or v_token.used_at is not null or v_token.expires_at <= now() then
    raise exception 'worker_token_invalid' using errcode = '42501';
  end if;
  update public.render_worker_token t set used_at = now() where t.id = v_token.id;
  update public.render_worker w set revoked_at = now()
  where w.tenant_id = v_token.tenant_id and w.revoked_at is null;
  insert into public.render_worker (tenant_id, name, key_hash)
  values (v_token.tenant_id, btrim(p_name), p_key_hash)
  returning id into v_id;
  return query select v_id, t.name from public.tenant t where t.id = v_token.tenant_id;
end
$$;
revoke all on function public.render_worker_exchange(text, text, text) from public, authenticated, service_role;
grant execute on function public.render_worker_exchange(text, text, text) to anon;

-- The worker is alive: what it is and runs, and (with p_job and p_run) its claim's lease is extended.
create function public.render_worker_heartbeat(
  p_key_hash text,
  p_gpu_label text,
  p_gpu_memory_gb numeric,
  p_worker_version text,
  p_runner text,
  p_tiers text[],
  p_routable boolean,
  p_job uuid default null,
  p_run uuid default null
)
returns table (timeout_seconds integer, lease_extended boolean)
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_worker public.render_worker;
  v_timeout interval;
  v_extended boolean := false;
begin
  perform private.require_api_gate();
  v_worker := private.render_worker_by_key(p_key_hash);
  v_timeout := private.render_worker_timeout(v_worker.tenant_id);
  update public.render_worker w
  set gpu_label = nullif(btrim(p_gpu_label), ''),
    gpu_memory_gb = p_gpu_memory_gb,
    worker_version = nullif(btrim(p_worker_version), ''),
    runner = nullif(btrim(p_runner), ''),
    tiers = coalesce((select array_agg(distinct x order by x) from unnest(p_tiers) x), '{}'),
    routable = coalesce(p_routable, false),
    last_heartbeat_at = now()
  where w.id = v_worker.id;
  if p_job is not null and p_run is not null then
    update public.job j
    set lease_expires_at = now() + v_timeout
    where j.id = p_job and j.run_id = p_run and j.status = 'running'
      and j.tenant_id = v_worker.tenant_id and j.kind = 'render';
    v_extended := found;
  end if;
  return query select extract(epoch from v_timeout)::integer, v_extended;
end
$$;
revoke all on function public.render_worker_heartbeat(text, text, numeric, text, text, text[], boolean, uuid, uuid)
  from public, authenticated, service_role;
grant execute on function public.render_worker_heartbeat(text, text, numeric, text, text, text[], boolean, uuid, uuid)
  to anon;

-- The worker takes its company's oldest queued render of a tier it serves (run_after ignored; no attempt counted),
-- leased for the timeout under a new run id. Nothing when local first is off or the worker is not routable.
create function public.render_worker_claim(p_key_hash text)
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

  select j.id, r.id into v_job, v_render
  from public.job j
  join public.render r on r.job_id = j.id and r.tenant_id = j.tenant_id
  where j.tenant_id = v_worker.tenant_id
    and j.kind = 'render'
    and j.status = 'queued'
    and r.status = 'pending'
    and r.tier = any (v_worker.tiers)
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

-- The worker's claim is still its own (fenced by run id, as the job_* functions are): the render to finish. Raises
-- worker_claim_lost (P0002) when the job finished, failed or was retaken.
create function public.render_worker_complete(p_key_hash text, p_job uuid, p_run uuid)
returns table (tenant_id uuid, project_id uuid, render_id uuid)
language plpgsql
volatile
security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  v_worker public.render_worker;
  v_render uuid;
  v_project uuid;
begin
  perform private.require_api_gate();
  v_worker := private.render_worker_by_key(p_key_hash);
  update public.render_worker w set last_heartbeat_at = now() where w.id = v_worker.id;
  select r.id, r.project_id into v_render, v_project
  from public.job j
  join public.render r on r.job_id = j.id and r.tenant_id = j.tenant_id
  where j.id = p_job and j.run_id = p_run and j.status = 'running' and j.kind = 'render'
    and j.tenant_id = v_worker.tenant_id and r.status = 'running';
  if v_render is null then
    raise exception 'worker_claim_lost' using errcode = 'P0002';
  end if;
  return query select v_worker.tenant_id, v_project, v_render;
end
$$;
revoke all on function public.render_worker_complete(text, uuid, uuid) from public, authenticated, service_role;
grant execute on function public.render_worker_complete(text, uuid, uuid) to anon;

-- The members' functions: the caller's own settings_render_models switch (and see_company_costs for dollars).
create function private.render_worker_member(p_key text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.user_permission up
    join public.membership m on m.id = up.membership_id and m.tenant_id = up.tenant_id
    where up.membership_id = nullif(auth.jwt() ->> 'membership_id', '')::uuid
      and up.tenant_id = private.tenant_id() and m.status = 'active'
      and up.permission_key = p_key and up.granted)
$$;
revoke all on function private.render_worker_member(text) from public, anon, authenticated, service_role;

-- Connect worker: the current worker is revoked at once, earlier unused tokens stop working, and the new token's
-- hash is stored for 1 hour. Answers the expiry and whether a worker was disconnected.
create function public.render_worker_connect(p_token_hash text)
returns table (expires_at timestamptz, revoked boolean)
language plpgsql
volatile
security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  v_tenant uuid := private.tenant_id();
  v_expires timestamptz := now() + interval '1 hour';
  v_revoked boolean;
begin
  perform private.require_api_gate();
  if v_tenant is null or not private.render_worker_member('settings_render_models') then
    raise exception 'permission_denied' using errcode = '42501';
  end if;
  if p_token_hash is null or p_token_hash !~ '^[0-9a-f]{64}$' then
    raise exception 'invalid_input' using errcode = '22023';
  end if;
  update public.render_worker w set revoked_at = now() where w.tenant_id = v_tenant and w.revoked_at is null;
  v_revoked := found;
  update public.render_worker_token t set used_at = now()
  where t.tenant_id = v_tenant and t.used_at is null;
  insert into public.render_worker_token (tenant_id, token_hash, created_by, expires_at)
  values (v_tenant, p_token_hash, private.app_user_id(), v_expires);
  return query select v_expires, v_revoked;
end
$$;
revoke all on function public.render_worker_connect(text) from public, anon, service_role;
grant execute on function public.render_worker_connect(text) to authenticated;

create function public.set_render_local_first(p_on boolean)
returns boolean
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_tenant uuid := private.tenant_id();
begin
  perform private.require_api_gate();
  if v_tenant is null or not private.render_worker_member('settings_render_models') then
    raise exception 'permission_denied' using errcode = '42501';
  end if;
  if p_on is null then
    raise exception 'invalid_input' using errcode = '22023';
  end if;
  insert into public.render_worker_setting as s (tenant_id, local_first) values (v_tenant, p_on)
  on conflict (tenant_id) do update set local_first = excluded.local_first, updated_at = now();
  return p_on;
end
$$;
revoke all on function public.set_render_local_first(boolean) from public, anon, service_role;
grant execute on function public.set_render_local_first(boolean) to authenticated;

-- The S15f card, read at page load (Settled "Card numbers"). The cloudUsd key only with see_company_costs.
create function public.render_worker_summary()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_tenant uuid := private.tenant_id();
  v_costs boolean;
  v_worker public.render_worker;
  v_timeout interval;
  v_since timestamptz;
  v_has_allowance boolean;
  v_local_first boolean;
  v_last jsonb;
  v_period record;
begin
  perform private.require_api_gate();
  if v_tenant is null or not private.render_worker_member('settings_render_models') then
    raise exception 'permission_denied' using errcode = '42501';
  end if;
  v_costs := private.render_worker_member('see_company_costs');
  v_timeout := private.render_worker_timeout(v_tenant);
  v_local_first := coalesce((select s.local_first from public.render_worker_setting s where s.tenant_id = v_tenant),
    true);
  select * into v_worker from public.render_worker w where w.tenant_id = v_tenant and w.revoked_at is null;
  select a.last_refilled_at into v_since from public.render_allowance a where a.tenant_id = v_tenant;
  v_has_allowance := found;

  if v_worker.id is not null and v_worker.last_job_id is not null then
    select jsonb_build_object('finishedAt', j.finished_at, 'tier', r.tier) into v_last
    from public.job j
    join public.render r on r.job_id = j.id
    where j.id = v_worker.last_job_id and j.tenant_id = v_tenant
    limit 1;
  end if;

  select count(*) filter (where r.ran_on = 'worker') as local_n,
    count(*) as all_n,
    count(*) filter (where r.ran_on is distinct from 'worker') as cloud_n,
    coalesce(sum(r.cost_usd) filter (where r.ran_on is distinct from 'worker'), 0) as cloud_usd
  into v_period
  from public.render r
  where r.tenant_id = v_tenant and r.charged_at is not null
    and (not v_has_allowance or r.charged_at > v_since);

  return jsonb_build_object(
    'worker', case when v_worker.id is null then null else jsonb_build_object(
      'name', v_worker.name,
      'gpuLabel', v_worker.gpu_label,
      'gpuMemoryGb', v_worker.gpu_memory_gb,
      'workerVersion', v_worker.worker_version,
      'runner', v_worker.runner,
      'tiers', to_jsonb(v_worker.tiers),
      'routable', v_worker.routable,
      'lastHeartbeatAt', v_worker.last_heartbeat_at,
      'connected', coalesce(v_worker.last_heartbeat_at > now() - v_timeout, false)) end,
    'company', (select t.name from public.tenant t where t.id = v_tenant),
    'localFirst', v_local_first,
    'timeoutMinutes', (extract(epoch from v_timeout) / 60)::integer,
    'lastJob', v_last,
    'queue', (select count(*) from public.job j
      where j.tenant_id = v_tenant and j.kind = 'render' and j.status = 'queued' and j.run_after > now()),
    'localJobs', v_period.local_n,
    'periodRenders', v_period.all_n,
    'cloudRuns', v_period.cloud_n)
    || case when v_costs then jsonb_build_object('cloudUsd', v_period.cloud_usd) else '{}'::jsonb end;
end
$$;
revoke all on function public.render_worker_summary() from public, anon, service_role;
grant execute on function public.render_worker_summary() to authenticated;

-- The Render screen's note (Settled "a note shows on the Render screen"): any member of the company may know that
-- Use local worker first is on and the connected worker is offline (heartbeat older than the timeout, or none yet),
-- so renders run in the cloud. A yes or no only; nothing else about the worker.
create function public.render_worker_offline()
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
  return coalesce((select s.local_first from public.render_worker_setting s where s.tenant_id = v_tenant), true)
    and exists (
      select 1 from public.render_worker w
      where w.tenant_id = v_tenant
        and w.revoked_at is null
        and (w.last_heartbeat_at is null
          or w.last_heartbeat_at <= now() - private.render_worker_timeout(v_tenant))
    );
end
$$;
revoke all on function public.render_worker_offline() from public, anon, service_role;
grant execute on function public.render_worker_offline() to authenticated;
