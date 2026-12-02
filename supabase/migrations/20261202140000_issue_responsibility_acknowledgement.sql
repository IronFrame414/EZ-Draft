-- EZD-736 (Q-0209 "Before every PDF export and every permit issue the user ticks: ... Name and time are saved in the
-- project history."; AC-EZD-736-1, AC-EZD-736-2; vault/build/assumptions/EZD-736.md Settled "an event_log row per tick
-- (actor, time, IP, issue or export, which output) ... For an issue it is also kept on permit_revision and shown in that
-- Revision log row"):
-- 1. permit_revision gains acknowledged_by, acknowledged_name and acknowledged_at: who ticked the box for this issue
--    (the name as the event log copies it, so the Revision log shows it even when RLS hides the member) and when. The
--    freeze trigger keeps them fixed once written (acknowledged_by may only go to null, as issued_by does).
-- 2. public.issue_permit_set takes p_acknowledged. When true it writes the three columns on the new row and the
--    plan_set.responsibility_acknowledged event_log row (actor, time, IP), in the issue's own transaction. The issue
--    route refuses an issue without the tick (400 acknowledgement_required); the function keeps the argument optional
--    so the existing direct calls in tests and the API gate harness keep their meaning (it is reachable only through
--    the API gate). The body is otherwise EZD-724's
--    (20261128200000_issue_acknowledges_dimensions.sql), unchanged.
-- No new table or policy: permit_revision keeps its select policy and has no member write policy.

-- 1. The acknowledgement on the issued revision
alter table public.permit_revision
  add column acknowledged_by uuid references public.app_user (id) on delete set null,
  add column acknowledged_name text check (acknowledged_name is null or char_length(acknowledged_name) between 1 and 320),
  add column acknowledged_at timestamptz;

create or replace function private.permit_revision_freeze()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'UPDATE' then
    if new.id is distinct from old.id
      or new.tenant_id is distinct from old.tenant_id
      or new.project_id is distinct from old.project_id
      or new.rev_no is distinct from old.rev_no
      or new.model_version_id is distinct from old.model_version_id
      or new.issued_at is distinct from old.issued_at
      or (new.issued_by is distinct from old.issued_by and new.issued_by is not null)
      or new.sent_to is distinct from old.sent_to
      or new.delta_object_ids is distinct from old.delta_object_ids
      or new.description is distinct from old.description
      or (old.export_job_id is not null and new.export_job_id is distinct from old.export_job_id)
      or (new.acknowledged_by is distinct from old.acknowledged_by and new.acknowledged_by is not null)
      or new.acknowledged_name is distinct from old.acknowledged_name
      or new.acknowledged_at is distinct from old.acknowledged_at
    then
      raise exception 'permit_revision_frozen' using errcode = '55000';
    end if;
    return new;
  end if;
  if exists (select 1 from public.project p where p.id = old.project_id)
    and exists (select 1 from public.tenant t where t.id = old.tenant_id)
  then
    raise exception 'permit_revision_frozen' using errcode = '55000';
  end if;
  return old;
end
$$;

revoke all on function private.permit_revision_freeze() from public;

-- 2. The issue, with the tick
drop function public.issue_permit_set(uuid, text, jsonb, inet, jsonb);

create function public.issue_permit_set(
  p_project uuid, p_description text default null, p_electrical jsonb default null, p_ip inet default null,
  p_sheet_set jsonb default null, p_acknowledged boolean default false)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_tenant uuid;
  v_user uuid;
  v_membership uuid;
  v_version uuid;
  v_rev integer;
  v_key text;
  v_now timestamptz;
  v_id uuid;
  v_set uuid;
  v_ack boolean := coalesce(p_acknowledged, false);
begin
  perform private.require_api_gate();

  v_tenant := private.tenant_id();
  v_user := private.app_user_id();
  v_membership := nullif(auth.jwt() ->> 'membership_id', '')::uuid;
  if v_tenant is null or v_user is null or v_membership is null then
    raise exception 'permission_denied' using errcode = '42501';
  end if;

  if not exists (
    select 1 from public.user_permission up
    where up.membership_id = v_membership
      and up.tenant_id = v_tenant
      and up.permission_key in ('issue_permit_sets', 'issue_revisions')
      and up.granted
  ) then
    raise exception 'permission_denied' using errcode = '42501';
  end if;

  if p_project is null or not private.can_see_project(p_project)
    or not exists (select 1 from public.project p where p.id = p_project and p.tenant_id = v_tenant)
  then
    raise exception 'project_not_found' using errcode = 'P0002';
  end if;

  if (p_description is not null and char_length(p_description) not between 1 and 500)
    or (p_electrical is not null and (
      jsonb_typeof(p_electrical) <> 'object'
      or coalesce(p_electrical ->> 'case', '') not in ('existing', 'proposed')
      or coalesce(p_electrical ->> 'method', '') not in ('standard', 'optional')
      or jsonb_typeof(p_electrical -> 'inputs') is distinct from 'object'
      or jsonb_typeof(p_electrical -> 'results') is distinct from 'object'
      or octet_length(p_electrical::text) > 65536))
    or (p_sheet_set is not null and (
      jsonb_typeof(p_sheet_set) <> 'object'
      or coalesce(p_sheet_set ->> 'id', '') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
      or jsonb_typeof(p_sheet_set -> 'schema_version') is distinct from 'number'
      or jsonb_typeof(p_sheet_set -> 'data') is distinct from 'object'
      or coalesce(p_sheet_set -> 'data' ->> 'kind', '') <> 'permit'
      or jsonb_typeof(p_sheet_set -> 'data' -> 'acknowledgedDimensions') is distinct from 'array'
      or octet_length(p_sheet_set::text) > 1048576))
  then
    raise exception 'invalid_input' using errcode = '22023';
  end if;

  -- EZD-724: the ids are 1 to 5000 uuids (ACKNOWLEDGED_DIMENSIONS_MAX, packages/geometry schema/sheet-set.ts).
  if p_sheet_set is not null and (
    jsonb_array_length(p_sheet_set -> 'data' -> 'acknowledgedDimensions') not between 1 and 5000
    or exists (
      select 1 from jsonb_array_elements(p_sheet_set -> 'data' -> 'acknowledgedDimensions') as e
      where jsonb_typeof(e) <> 'string'
        or (e #>> '{}') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'))
  then
    raise exception 'invalid_input' using errcode = '22023';
  end if;

  -- EZD-724: the drawn-only dimensions the issue clears, added under the edit_lock row lock before the checkpoint, so
  -- the revision holds them. Only the ids are merged into the stored permit set as it stands now (the lowest live id of
  -- kind permit, as the set selector reads it), so a save that landed after the route read the set is kept; the set
  -- moves up one sequence. When the project holds no permit set, the default permit set (lib/sheets/sheet-set.ts
  -- defaultSheetSetData) with the ids becomes a new object under p_sheet_set's id at sequence 1; an id already used by
  -- another object is refused. Nothing else of p_sheet_set's data is written. updated_at is left as
  -- the model's last save, so the code check the issue just ran stays current (it reads nothing of this list).
  if p_sheet_set is not null then
    perform 1 from public.edit_lock l where l.project_id = p_project for update;
    if not found then
      insert into public.edit_lock (project_id, tenant_id) values (p_project, v_tenant)
        on conflict (project_id) do nothing;
      perform 1 from public.edit_lock l where l.project_id = p_project for update;
    end if;

    select o.object_id into v_set from public.model_object o
    where o.project_id = p_project and o.type = 'sheet_set' and not o.deleted and o.data ->> 'kind' = 'permit'
    order by o.object_id
    limit 1;

    if found then
      update public.model_object o
      set data = jsonb_set(o.data, '{acknowledgedDimensions}', (
            select coalesce(jsonb_agg(m.id order by m.first), '[]'::jsonb)
            from (
              select min(x.id) as id, min(x.n) as first
              from (
                select e.id, e.n
                from jsonb_array_elements_text(
                  case when jsonb_typeof(o.data -> 'acknowledgedDimensions') = 'array'
                    then o.data -> 'acknowledgedDimensions' else '[]'::jsonb end) with ordinality as e(id, n)
                union all
                select e.id, 1000000 + e.n
                from jsonb_array_elements_text(p_sheet_set -> 'data' -> 'acknowledgedDimensions')
                  with ordinality as e(id, n)
              ) x
              group by lower(x.id)
            ) m), true),
          updated_seq = o.updated_seq + 1,
          updated_by = v_user
      where o.project_id = p_project and o.object_id = v_set;
      if (select jsonb_array_length(o.data -> 'acknowledgedDimensions') from public.model_object o
          where o.project_id = p_project and o.object_id = v_set) > 5000 then
        raise exception 'invalid_input' using errcode = '22023';
      end if;
    else
      v_set := (p_sheet_set ->> 'id')::uuid;
      if exists (select 1 from public.model_object o where o.project_id = p_project and o.object_id = v_set) then
        raise exception 'invalid_input' using errcode = '22023';
      end if;
      insert into public.model_object
        (project_id, object_id, tenant_id, type, data, schema_version, updated_seq, updated_by, deleted, updated_at)
      select p_project, v_set, v_tenant, 'sheet_set',
        jsonb_build_object(
          'kind', 'permit', 'sheetIds', '[]'::jsonb, 'size', '24x36', 'keyPlacement', 'every_sheet',
          'submittalProfileId', null, 'lastIssuedVersionId', null,
          'acknowledgedDimensions', p_sheet_set -> 'data' -> 'acknowledgedDimensions'),
        (p_sheet_set ->> 'schema_version')::numeric::integer, 1, v_user, false,
        coalesce((select max(o.updated_at) from public.model_object o where o.project_id = p_project), now());
    end if;
  end if;

  -- make_checkpoint takes the edit_lock row lock; a second issue waits here and then sees this one's number. The
  -- unique index is the backstop.
  v_version := private.make_checkpoint(p_project, v_user, 'issue', null);

  select coalesce(max(r.rev_no) + 1, 0) into v_rev from public.permit_revision r where r.project_id = p_project;
  v_key := case when v_rev = 0 then 'issue_permit_sets' else 'issue_revisions' end;
  if not exists (
    select 1 from public.user_permission up
    where up.membership_id = v_membership
      and up.tenant_id = v_tenant
      and up.permission_key = v_key
      and up.granted
  ) then
    raise exception 'permission_denied' using errcode = '42501';
  end if;

  update public.model_version v set is_snapshot = true, label = 'Rev ' || v_rev where v.id = v_version;

  v_now := clock_timestamp();
  -- EZD-736: who ticked the Q-0209 box and when, with the name as the event log copies it.
  insert into public.permit_revision
    (tenant_id, project_id, rev_no, model_version_id, issued_at, issued_by, sent_to, description,
     acknowledged_by, acknowledged_name, acknowledged_at)
  values (v_tenant, p_project, v_rev, v_version, v_now, v_user, 'department', p_description,
    case when v_ack then v_user end,
    case when v_ack then (select left(coalesce(nullif(btrim(a.name), ''), a.email), 320)
      from public.app_user a where a.id = v_user) end,
    case when v_ack then v_now end)
  returning id into v_id;

  if p_electrical is not null then
    insert into public.electrical_calc (tenant_id, project_id, model_version_id, "case", method, inputs, results)
    values (v_tenant, p_project, v_version, p_electrical ->> 'case', p_electrical ->> 'method',
      p_electrical -> 'inputs', p_electrical -> 'results');
  end if;

  perform private.write_event_log('plan_set.issued', 'project', p_project,
    jsonb_build_object('permit_revision_id', v_id, 'rev_no', v_rev, 'model_version_id', v_version), p_ip);

  -- EZD-736: the Q-0209 tick, saved in the project history (actor, time and IP are the row's own).
  if v_ack then
    perform private.write_event_log('plan_set.responsibility_acknowledged', 'project', p_project,
      jsonb_build_object('action', 'issue', 'output', 'permit_set', 'permit_revision_id', v_id, 'rev_no', v_rev),
      p_ip);
  end if;

  return jsonb_build_object(
    'permit_revision_id', v_id,
    'rev_no', v_rev,
    'model_version_id', v_version,
    'issued_at', v_now);
end
$$;

revoke all on function public.issue_permit_set(uuid, text, jsonb, inet, jsonb, boolean) from public, anon, authenticated, service_role;
grant execute on function public.issue_permit_set(uuid, text, jsonb, inet, jsonb, boolean) to authenticated;
