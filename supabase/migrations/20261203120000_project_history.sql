-- EZD-2036 (Q-0915 decisions 05; AC-EZD-2036-1, -2; S20 Permissions "View: View projects"; 11 rule 9): the Project
-- history read. event_log (EZD-109) has no project column, so a row belongs to a project when
--   - its object is the project (object_type 'project', the project id in object_id: issues, sends, locks, cleanup,
--     card menu changes, references, the default sink's project events), or
--   - its details carry the project id as projectId (share links, selections, client checks, edge offers, and the
--     default sink's events on a model object, which add the emitting project, app/src/server/events/event-log.ts).
-- private.event_log_project_id works that out from the row itself. It is immutable, so an expression index serves
-- the read and no writer changes; the append-only rows are never updated (no column, no backfill).
--
-- public.list_project_history is the one definer function that reads event_log (Q-0915 supersedes Q-0695's "no API
-- role reads it in v1", AC-EZD-109-2, for this read only). event_log keeps its deny-all policy: no direct read.
-- The company comes from the token; the caller needs View projects and project scope, else 'project_not_found'
-- (P0002), the same answer for another company's project, a project outside the caller's scope and no project.
-- It returns the time, the actor's name (null for a system action), the action and the object: never the IP address
-- or the details. Newest first, 50 rows a page; a 51st row says another page follows.

create function private.event_log_project_id(p_object_type text, p_object_id uuid, p_details jsonb)
returns uuid
language sql
immutable
parallel safe
set search_path = ''
as $$
  select case
    when p_object_type = 'project' then p_object_id
    when (p_details ->> 'projectId') ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
      then (p_details ->> 'projectId')::uuid
  end
$$;

revoke all on function private.event_log_project_id(text, uuid, jsonb) from public;
-- The index evaluates it as the writing role (the EZD-294 object_number precedent): service_role holds insert on
-- event_log; the definer writers run as the owner, and the API role's own writes are refused by the deny-all policy.
-- Listed in app/test-harness/rls/private-execute.ts.
grant execute on function private.event_log_project_id(text, uuid, jsonb) to service_role;

create index event_log_project_at_idx on public.event_log
  (tenant_id, private.event_log_project_id(object_type, object_id, details), at desc, id desc);

create function public.list_project_history(p_project uuid, p_page integer)
returns table (
  id uuid,
  at timestamptz,
  actor_name text,
  action text,
  object_type text,
  object_id uuid
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_tenant uuid;
  v_membership uuid;
  v_page integer := greatest(coalesce(p_page, 1), 1);
begin
  perform private.require_api_gate();
  v_tenant := private.tenant_id();
  v_membership := nullif(auth.jwt() ->> 'membership_id', '')::uuid;
  if v_tenant is null or private.app_user_id() is null or v_membership is null
    or not private.session_is_live()
  then
    raise exception 'permission_denied' using errcode = '42501';
  end if;
  if p_project is null
    or not exists (
      select 1 from public.user_permission up
      where up.membership_id = v_membership
        and up.tenant_id = v_tenant
        and up.permission_key = 'view_projects'
        and up.granted
    )
    or not private.can_see_project(p_project)
  then
    raise exception 'project_not_found' using errcode = 'P0002';
  end if;

  return query
    select e.id, e.at, e.actor_name, e.action, e.object_type, e.object_id
    from public.event_log e
    where e.tenant_id = v_tenant
      and private.event_log_project_id(e.object_type, e.object_id, e.details) = p_project
    order by e.at desc, e.id desc
    limit 51
    offset (v_page - 1)::bigint * 50;
end
$$;

revoke all on function public.list_project_history(uuid, integer) from public, anon, service_role;
grant execute on function public.list_project_history(uuid, integer) to authenticated;

comment on function public.list_project_history(uuid, integer) is
  'Project history: one page of a project''s event_log rows, newest first (EZD-2036, Q-0915)';
