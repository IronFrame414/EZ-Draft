-- EZD-1421 (S22 Field tasks Controls "Issue field pack: Freezes the current sheets, published tasks and finishes into a
-- field_pack_issue tied to the current version; notifies the assigned crew 'New field pack issued' (in-app and email
-- with Copy link)"; Rules "Needs at least one published task or a sent version"; Decisions 3, 4; 07 field_pack.issued;
-- vault/build/assumptions/EZD-1421.md Settled "Who gets the notification", "Issue rules"; AC-EZD-1421-1, -2).
--
-- issue_field_pack: Edit field tasks and project scope (field_task_office_check, no edit lock, S22 Decision 3). Refuses
-- with 'nothing_to_issue' (P0001) when the project has no published task and no sent version. Writes one
-- field_pack_issue: the project's newest model_version (a checkpoint of the model is made first only when the project
-- has none), the published and done tasks (the phone shows both), the issuer and the time. Notifies, through
-- private.create_notification (in-app and email per each person's settings), every active member whose scope is Listed
-- and lists this project, except the issuer; members of All projects and unlisted members get nothing (Decision 4).
-- The field_pack.issued event_log row is written in the same transaction. Returns the issue's id, time, version and
-- how many people were notified.
create function public.issue_field_pack(p_project uuid, p_ip inet default null)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare
  v_tenant uuid; v_user uuid; v_version uuid; v_tasks uuid[]; v_id uuid; v_at timestamptz;
  v_member record; v_notified integer := 0;
begin
  perform private.require_api_gate();
  v_tenant := public.field_task_office_check(p_project);
  v_user := private.app_user_id();

  -- One issue at a time per project: a second waits here.
  perform 1 from public.project p where p.id = p_project and p.tenant_id = v_tenant for update;

  select coalesce(array_agg(t.id order by t.phase_position, t.position, t.id), '{}'::uuid[]) into v_tasks
  from public.field_task t
  where t.tenant_id = v_tenant and t.project_id = p_project and t.status in ('published', 'done');

  if not exists (
      select 1 from public.field_task t
      where t.tenant_id = v_tenant and t.project_id = p_project and t.status = 'published')
    and not exists (
      select 1 from public.model_version v
      where v.tenant_id = v_tenant and v.project_id = p_project and v.is_sent) then
    raise exception 'nothing_to_issue' using errcode = 'P0001';
  end if;

  select v.id into v_version from public.model_version v
  where v.tenant_id = v_tenant and v.project_id = p_project
  order by v.created_at desc, v.id desc
  limit 1;
  if v_version is null then
    v_version := private.make_checkpoint(p_project, v_user, null, null);
  end if;

  insert into public.field_pack_issue (tenant_id, project_id, model_version_id, task_ids, issued_by)
  values (v_tenant, p_project, v_version, v_tasks, v_user)
  returning id, issued_at into v_id, v_at;

  for v_member in
    select m.user_id from public.membership m
    join public.membership_project mp on mp.membership_id = m.id and mp.project_id = p_project
    where m.tenant_id = v_tenant and m.status = 'active' and m.scope = 'listed'
      and m.user_id is distinct from v_user
    order by m.user_id
  loop
    if private.create_notification(v_tenant, v_member.user_id, 'field_pack_issued', p_project, '{}'::jsonb,
        '/projects/' || p_project::text || '/field') is not null then
      v_notified := v_notified + 1;
    end if;
  end loop;

  perform private.write_event_log('field_pack.issued', 'project', p_project,
    jsonb_build_object('field_pack_issue_id', v_id, 'model_version_id', v_version,
      'tasks', cardinality(v_tasks), 'notified', v_notified), p_ip);

  return jsonb_build_object('issue_id', v_id, 'issued_at', v_at, 'model_version_id', v_version,
    'notified', v_notified);
end $$;
revoke all on function public.issue_field_pack(uuid, inet) from public, anon, service_role;
grant execute on function public.issue_field_pack(uuid, inet) to authenticated;
