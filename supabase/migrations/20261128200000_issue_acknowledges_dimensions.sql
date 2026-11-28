-- EZD-724 (S13 Decision 3 "'All dimensions typed' ... dismisses with one click and clears when the set is issued";
-- 13a #10; 13b R3; AC-EZD-724-2; vault/build/assumptions/EZD-724.md Settled "Issue (EZD-717) adds the list at issue"):
-- public.issue_permit_set takes the drawn-only dimensions the issue clears, as the default permit sheet_set object
-- holding them in acknowledgedDimensions (built and checked by the issue route, app/src/app/api/projects/[id]/issue/
-- route.ts). In the same transaction, before the checkpoint, it merges those ids into the stored permit set (never
-- replacing the set's other data), or stores the object when the project has no permit set, so "Rev N" freezes with it. Without it the function is
-- EZD-717's, unchanged (20261126230000_issue_permit_revision.sql). No new table or policy: model_object keeps its
-- RLS; members write only through definer functions.

drop function public.issue_permit_set(uuid, text, jsonb, inet);

create function public.issue_permit_set(
  p_project uuid, p_description text default null, p_electrical jsonb default null, p_ip inet default null,
  p_sheet_set jsonb default null)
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
  insert into public.permit_revision
    (tenant_id, project_id, rev_no, model_version_id, issued_at, issued_by, sent_to, description)
  values (v_tenant, p_project, v_rev, v_version, v_now, v_user, 'department', p_description)
  returning id into v_id;

  if p_electrical is not null then
    insert into public.electrical_calc (tenant_id, project_id, model_version_id, "case", method, inputs, results)
    values (v_tenant, p_project, v_version, p_electrical ->> 'case', p_electrical ->> 'method',
      p_electrical -> 'inputs', p_electrical -> 'results');
  end if;

  perform private.write_event_log('plan_set.issued', 'project', p_project,
    jsonb_build_object('permit_revision_id', v_id, 'rev_no', v_rev, 'model_version_id', v_version), p_ip);

  return jsonb_build_object(
    'permit_revision_id', v_id,
    'rev_no', v_rev,
    'model_version_id', v_version,
    'issued_at', v_now);
end
$$;

revoke all on function public.issue_permit_set(uuid, text, jsonb, inet, jsonb) from public, anon, authenticated, service_role;
grant execute on function public.issue_permit_set(uuid, text, jsonb, inet, jsonb) to authenticated;
