-- EZD-909a (phase-09 EZD-909a; S11 Change summary, Changes list, Decisions 9; 03c reference_diff;
-- vault/build/assumptions/EZD-909a.md Settled "The reference_diff table", "When it runs"; CLAUDE.md rule 4): the
-- change list between two versions of an architect reference.
-- 1. public.reference_diff: one row per pair of versions of one reference, unique on (reference_id, from, to).
--    from_version_id is the Compared version, to_version_id the Current one. status is queued, ready or failed
--    (error holds the failed code). changes is the change list (per change: id, kind added, removed, moved or changed,
--    space, layer, type, old and new entity index and handle, distance and direction for moves, old and new values
--    for changed, and the markups and model objects on it). affected_markup_ids and affected_object_ids gather them.
--    tolerance_used is the tolerance in inches the job compared with; built_at is when the list was built.
-- 2. RLS: the EZD-006 select policy and the API gate; the standard grant with no write policy, so members never
--    write rows directly. The diff job writes with the secret key; members queue a pair through the function below.
-- 3. public.request_reference_diff: View projects and the project scope (markup_caller: 42501, P0002). Both versions
--    must be ready versions of one reference of the project (P0002 otherwise; 22023 for the same version twice). A
--    pair that is ready, or queued with its diff job still queued or running, is answered as it is; a new or failed
--    pair, or a queued one whose job is gone or ended (a run that died on its last attempt), is queued with one diff
--    job, under the reference's first row lock so two requests queue one job.
-- No event is written (S11 lists none for the diff). No money fields (03b rule 2).

create table public.reference_diff (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenant (id) on delete cascade,
  project_id uuid not null,
  reference_id uuid not null references public.reference_drawing (id) on delete cascade,
  from_version_id uuid not null references public.reference_drawing (id) on delete cascade,
  to_version_id uuid not null references public.reference_drawing (id) on delete cascade,
  status text not null default 'queued' check (status in ('queued', 'ready', 'failed')),
  error text check (error is null or char_length(error) between 1 and 64),
  changes jsonb not null default '[]'::jsonb check (jsonb_typeof(changes) = 'array'),
  affected_markup_ids uuid[] not null default '{}',
  affected_object_ids uuid[] not null default '{}',
  tolerance_used numeric check (tolerance_used is null or tolerance_used >= 0),
  built_at timestamptz,
  created_at timestamptz not null default now(),
  foreign key (project_id, tenant_id) references public.project (id, tenant_id) on delete cascade,
  constraint reference_diff_pair_once unique (reference_id, from_version_id, to_version_id),
  constraint reference_diff_two_versions check (from_version_id <> to_version_id),
  constraint reference_diff_ready_shape check ((status = 'ready') = (built_at is not null)),
  constraint reference_diff_failed_shape check ((status = 'failed') = (error is not null))
);

create index reference_diff_tenant_id_idx on public.reference_diff (tenant_id);
create index reference_diff_project_id_idx on public.reference_diff (project_id);
create index reference_diff_from_idx on public.reference_diff (from_version_id);
create index reference_diff_to_idx on public.reference_diff (to_version_id);

alter table public.reference_diff enable row level security;

-- EZD-006 policy template: tenant from the claim, then project scope.
create policy reference_diff_select on public.reference_diff
  for select to authenticated
  using (
    tenant_id = (select private.tenant_id())
    and ((select private.all_projects()) or project_id = any ((select private.listed_project_ids())::uuid[]))
  );

create policy reference_diff_api_gate on public.reference_diff as restrictive for all to authenticated
  using ((select private.require_api_gate())) with check ((select private.require_api_gate()));

-- The standard grant (EZD-006 Step 6). No write policy: members queue pairs only through the function below.
grant select, insert, update, delete on public.reference_diff to authenticated;
grant select, insert, update, delete on public.reference_diff to service_role;

comment on table public.reference_diff is 'Data model entity: reference_diff (03c; EZD-909a)';

create function public.request_reference_diff(p_project uuid, p_from uuid, p_to uuid)
returns table (diff_id uuid, status text, queued boolean)
language plpgsql
volatile
security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  v_tenant uuid;
  v_user uuid;
  v_ref uuid;
  v_row public.reference_diff%rowtype;
begin
  perform private.require_api_gate();
  select c.tenant_id, c.app_user_id into v_tenant, v_user from private.markup_caller(p_project, 'view_projects') c;
  if p_from is null or p_to is null or p_from = p_to then
    raise exception 'invalid_pair' using errcode = '22023';
  end if;

  select r.reference_id into v_ref
    from public.reference_drawing r
    where r.id = p_from and r.tenant_id = v_tenant and r.project_id = p_project and r.status = 'ready';
  if v_ref is null or not exists (
    select 1 from public.reference_drawing r
    where r.id = p_to and r.tenant_id = v_tenant and r.project_id = p_project and r.status = 'ready'
      and r.reference_id = v_ref
  ) then
    raise exception 'reference_not_found' using errcode = 'P0002';
  end if;
  perform 1 from public.reference_drawing r where r.id = v_ref for update;

  select * into v_row from public.reference_diff d
    where d.reference_id = v_ref and d.from_version_id = p_from and d.to_version_id = p_to;
  -- A ready pair is cached. A queued pair is live only while its diff job is queued or running: a job whose last
  -- run died (lease_expired) never reached the handler, so the pair is queued again rather than left waiting.
  if v_row.id is not null and (
    v_row.status = 'ready'
    or (v_row.status = 'queued' and exists (
      select 1 from public.job j
      where j.tenant_id = v_tenant and j.project_id = p_project and j.kind = 'diff'
        and j.status in ('queued', 'running')
        and j.payload ->> 'fromVersionId' = p_from::text and j.payload ->> 'toVersionId' = p_to::text
    ))
  ) then
    return query select v_row.id, v_row.status, false;
    return;
  end if;

  if v_row.id is null then
    insert into public.reference_diff (tenant_id, project_id, reference_id, from_version_id, to_version_id)
      values (v_tenant, p_project, v_ref, p_from, p_to)
      returning * into v_row;
  else
    update public.reference_diff d set status = 'queued', error = null where d.id = v_row.id;
  end if;

  insert into public.job (tenant_id, project_id, kind, payload, status, max_attempts, run_after, created_by)
  values (
    v_tenant,
    p_project,
    'diff',
    jsonb_build_object('fromVersionId', p_from, 'toVersionId', p_to),
    'queued',
    3,
    now(),
    v_user
  );
  return query select v_row.id, 'queued'::text, true;
end
$$;

revoke all on function public.request_reference_diff(uuid, uuid, uuid) from public, anon, service_role;
grant execute on function public.request_reference_diff(uuid, uuid, uuid) to authenticated;
