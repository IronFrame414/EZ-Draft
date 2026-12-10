-- EZD-1214 (S07 Decisions (9) "Options are archived on signing; the client's choice becomes Approved"; S07 States
-- "Option approved ... read only"; S07 Controls "Option status pill | Shows options state: Draft, Sent (Version N),
-- Approved, Archived"; S18 Option card; AC-EZD-1214-1, -2; vault/build/assumptions/EZD-1214.md Settled rows "How signing
-- archives", "After approval", "An option deleted from the working copy after the send", "Tests"): the client's signed
-- approval decides each option group of the send that has a choice.
--
-- 1. private.archive_signed_options(): an after insert trigger on selection_set (one row per approved send, written by
--    approve_selection_set), so it runs inside the approval's own transaction and the approve function is not
--    restated. For each option group of the send (sent_package.shared.optionGroups, frozen by EZD-1206) whose offer
--    has a selection row: the chosen option is Approved and the others Archived, one design_option.updated row each
--    (object the project, as the sink writes it; the actor is the client, so no user). A group with no choice is an
--    open item: its options stay Sent and nothing is written. Nothing is written into the frozen version or the
--    working model (no lock).
-- 2. design_option_send_status: per group as before (groupId, versionNo), and for a group decided by an approved send
--    `options`: each option of that send's group with its status, approved or archived, in label order. The key is
--    absent for a group that is only sent. Option ids, labels and statuses only: no cost data.

-- 1. The approval archives.
create function private.archive_signed_options()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_send public.sent_package;
  v_group jsonb;
  v_option jsonb;
  v_choice text;
begin
  select * into v_send from public.sent_package s
  where s.id = new.sent_package_id and s.tenant_id = new.tenant_id;
  if v_send.id is null or jsonb_typeof(v_send.shared -> 'optionGroups') is distinct from 'array' then
    return new;
  end if;
  for v_group in select g from jsonb_array_elements(v_send.shared -> 'optionGroups') g loop
    select sel.choice into v_choice from public.selection sel
    where sel.sent_package_id = v_send.id and sel.offer_id::text = lower(v_group ->> 'offerId');
    if v_choice is null or jsonb_typeof(v_group -> 'options') is distinct from 'array'
      or not exists (select 1 from jsonb_array_elements(v_group -> 'options') o
        where lower(o ->> 'optionId') = lower(v_choice)) then
      continue;
    end if;
    for v_option in
      select o from jsonb_array_elements(v_group -> 'options') o order by o ->> 'label'
    loop
      perform private.write_event_log_as('design_option.updated', v_send.tenant_id, null, 'project',
        v_send.project_id,
        jsonb_build_object('optionId', v_option ->> 'optionId', 'groupId', v_group ->> 'groupId',
          'label', v_option ->> 'label',
          'status', case when lower(v_option ->> 'optionId') = lower(v_choice) then 'approved' else 'archived' end,
          'projectId', v_send.project_id),
        null);
    end loop;
  end loop;
  return new;
end
$$;

revoke all on function private.archive_signed_options() from public, anon, authenticated, service_role;

create trigger selection_set_archive_signed_options
  after insert on public.selection_set
  for each row execute function private.archive_signed_options();

-- 2. The status the S07 pill and cards read.
create or replace function public.design_option_send_status(p_project uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_tenant uuid := private.tenant_id();
begin
  perform private.require_api_gate();
  if v_tenant is null or p_project is null or not private.can_see_project(p_project)
    or not exists (select 1 from public.project p where p.id = p_project and p.tenant_id = v_tenant) then
    return null;
  end if;
  -- Per group, the newest client send that carried it (its Version N), and the newest approved send that chose one of
  -- its options (the options' statuses). Group and option ids, labels and statuses only: no cost data.
  return coalesce((
    select jsonb_agg(
      jsonb_build_object('groupId', x.group_id, 'versionNo', x.version_no)
        || case when d.options is null then '{}'::jsonb else jsonb_build_object('options', d.options) end
      order by x.group_id)
    from (
      select distinct on (lower(g ->> 'groupId')) lower(g ->> 'groupId') as group_id, m.version_no
      from public.sent_package s
        join public.model_version m on m.id = s.model_version_id and m.tenant_id = s.tenant_id,
        jsonb_array_elements(case when jsonb_typeof(s.shared -> 'optionGroups') = 'array'
          then s.shared -> 'optionGroups' else '[]'::jsonb end) g
      where s.tenant_id = v_tenant and s.project_id = p_project and s.kind = 'client'
      order by lower(g ->> 'groupId'), s.created_at desc, s.id desc
    ) x
    left join lateral (
      select (
        select jsonb_agg(jsonb_build_object('optionId', o ->> 'optionId', 'label', o ->> 'label',
            'status', case when lower(o ->> 'optionId') = lower(a.choice) then 'approved' else 'archived' end)
          order by o ->> 'label')
        from jsonb_array_elements(a.grp -> 'options') o) as options
      from (
        select g as grp, sel.choice, ss.approved_at
        from public.sent_package s
          join public.selection_set ss on ss.sent_package_id = s.id and ss.tenant_id = s.tenant_id
          cross join lateral jsonb_array_elements(case when jsonb_typeof(s.shared -> 'optionGroups') = 'array'
            then s.shared -> 'optionGroups' else '[]'::jsonb end) g
          join public.selection sel on sel.sent_package_id = s.id and sel.offer_id::text = lower(g ->> 'offerId')
        where s.tenant_id = v_tenant and s.project_id = p_project and s.kind = 'client'
          and lower(g ->> 'groupId') = x.group_id
          and jsonb_typeof(g -> 'options') = 'array'
          and exists (select 1 from jsonb_array_elements(g -> 'options') c
            where lower(c ->> 'optionId') = lower(sel.choice))
        order by ss.approved_at desc, s.id desc
        limit 1
      ) a
    ) d on true), '[]'::jsonb);
end
$$;

revoke all on function public.design_option_send_status(uuid) from public, anon, authenticated, service_role;
grant execute on function public.design_option_send_status(uuid) to authenticated;

comment on function public.design_option_send_status(uuid) is
  'S07 Option status pill: per option group, the Version N of the newest client send that carried it, and the option statuses (approved, archived) once a signed approval chose one (EZD-1206, EZD-1214). No cost data';
