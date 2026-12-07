-- EZD-1611c (S19 step 3 "a snapshot with every sent version (Version N or Rev N)"; 13b R8 "re-run at send or issue";
-- vault/build/assumptions/EZD-1611c.md Settled "When and how the row is written"): a permit issue stores the takeoff
-- too. issue_permit_set (20261202190000_issue_log.sql) writes a permit_revision row and never sets is_sent, so the
-- model_version trigger of 20261207140000 alone missed Rev N issues.
--
-- 1. private.queue_takeoff_snapshot_job(tenant, project, version): queues one takeoff_snapshot job for the version,
--    and none when the version already has a job or a takeoff row. A version that is both issued and sent (a permit
--    set sent to the client) therefore gets exactly one job; the unique takeoff.model_version_id stays the backstop.
-- 2. The model_version trigger calls it; a new after-insert trigger on permit_revision calls it for the revision's
--    version.
-- 3. save_takeoff_snapshot accepts a version that is sent or has a permit_revision row. version_no in the event is
--    null for a version that was issued and not sent; rev_no is added (null for a version with no revision).
-- No table, policy or grant changes.

create function private.queue_takeoff_snapshot_job(p_tenant uuid, p_project uuid, p_version uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if exists (select 1 from public.takeoff t where t.model_version_id = p_version)
    or exists (
      select 1 from public.job j
      where j.project_id = p_project and j.kind = 'takeoff_snapshot'
        and j.payload ->> 'modelVersionId' = p_version::text
    ) then
    return;
  end if;
  insert into public.job (tenant_id, project_id, kind, payload, status, max_attempts, run_after)
  values (p_tenant, p_project, 'takeoff_snapshot',
    jsonb_build_object('modelVersionId', p_version), 'queued', 5, now());
end
$$;
revoke all on function private.queue_takeoff_snapshot_job(uuid, uuid, uuid) from public;

create or replace function private.queue_takeoff_snapshot()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.is_sent and (tg_op = 'INSERT' or not old.is_sent) then
    perform private.queue_takeoff_snapshot_job(new.tenant_id, new.project_id, new.id);
  end if;
  return null;
end
$$;
revoke all on function private.queue_takeoff_snapshot() from public;

create function private.queue_takeoff_snapshot_issued()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.queue_takeoff_snapshot_job(new.tenant_id, new.project_id, new.model_version_id);
  return null;
end
$$;
revoke all on function private.queue_takeoff_snapshot_issued() from public;

create trigger permit_revision_queue_takeoff
  after insert on public.permit_revision
  for each row execute function private.queue_takeoff_snapshot_issued();

create or replace function public.save_takeoff_snapshot(
  p_tenant uuid,
  p_project uuid,
  p_version uuid,
  p_lines jsonb,
  p_schema_version integer
)
returns boolean
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_id uuid;
  v_no integer;
  v_rev integer;
begin
  if p_tenant is null or p_project is null or p_version is null or p_lines is null
    or jsonb_typeof(p_lines) <> 'array' or p_schema_version is null or p_schema_version < 1 then
    raise exception 'invalid_input' using errcode = '22023';
  end if;
  select v.version_no,
    (select r.rev_no from public.permit_revision r where r.model_version_id = v.id)
  into v_no, v_rev
  from public.model_version v
  where v.id = p_version and v.tenant_id = p_tenant and v.project_id = p_project
    and (v.is_sent or exists (select 1 from public.permit_revision r where r.model_version_id = v.id));
  if not found then
    raise exception 'version_not_found' using errcode = 'P0002';
  end if;

  insert into public.takeoff (tenant_id, project_id, model_version_id, lines, schema_version)
  values (p_tenant, p_project, p_version, p_lines, p_schema_version)
  on conflict (model_version_id) do nothing
  returning id into v_id;
  if v_id is null then
    return false;
  end if;

  perform private.write_event_log_as('takeoff.updated', p_tenant, null, 'project', p_project,
    jsonb_build_object('model_version_id', p_version, 'version_no', v_no, 'rev_no', v_rev,
      'line_count', jsonb_array_length(p_lines)), null);
  return true;
end
$$;
revoke all on function public.save_takeoff_snapshot(uuid, uuid, uuid, jsonb, integer)
  from public, anon, authenticated;
grant execute on function public.save_takeoff_snapshot(uuid, uuid, uuid, jsonb, integer) to service_role;
