-- EZD-910 (S11 Keep / Accept; S11 Decisions 1, 5; S11 Events "reference.version_accepted (new)"; AC-EZD-910-1;
-- vault/build/assumptions/EZD-910.md Settled "What the buttons act on", "Permission and lock", "Flags after Accept",
-- "Events"): Keep or accept a reference revision.
-- public.decide_reference_version(p_project, p_version, p_decision): Upload references and the project scope
-- (markup_caller: 42501, P0002). The version must be a ready version of a reference of the project (P0002) that is
-- not the current one (55000), and the decision kept or accepted (22023). Under the reference's first row lock:
-- - kept: the version's decision is kept; the current version stays current. No event (S11 lists none).
-- - accepted: the current version stops being current, then this one is current with decision accepted (two
--   updates, as reference_drawing_one_current is not deferrable), and reference.version_accepted is logged with
--   { referenceId, fromVersion, toVersion, revLabel } (version numbers, as reference.version_uploaded).
-- Both resolve the version's reference_revision review item. No model_object, model_version, markup or reference_diff
-- row is written: the diff's affected ids stay as they are, so the items stay flagged (S11 Decision 1). No lock is
-- needed (13a R24 #16: the reference is not model, sheets, options or markup). No money fields (03b rule 2).

create function public.decide_reference_version(p_project uuid, p_version uuid, p_decision text)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_tenant uuid;
  v_user uuid;
  v_target public.reference_drawing%rowtype;
  v_current public.reference_drawing%rowtype;
begin
  perform private.require_api_gate();
  select c.tenant_id, c.app_user_id into v_tenant, v_user
    from private.markup_caller(p_project, 'upload_references') c;
  if p_decision is null or p_decision not in ('kept', 'accepted') then
    raise exception 'invalid_decision' using errcode = '22023';
  end if;

  select * into v_target
    from public.reference_drawing r
    where r.id = p_version and r.tenant_id = v_tenant and r.project_id = p_project and r.status = 'ready';
  if v_target.id is null then
    raise exception 'reference_not_found' using errcode = 'P0002';
  end if;
  perform 1 from public.reference_drawing r where r.id = v_target.reference_id for update;
  -- Read again under the lock.
  select * into v_target from public.reference_drawing r where r.id = p_version;
  if v_target.is_current then
    raise exception 'already_current' using errcode = '55000';
  end if;

  if p_decision = 'kept' then
    update public.reference_drawing r set decision = 'kept', decided_at = now() where r.id = v_target.id;
  else
    select * into v_current
      from public.reference_drawing r
      where r.reference_id = v_target.reference_id and r.is_current;
    update public.reference_drawing r set is_current = false
      where r.reference_id = v_target.reference_id and r.is_current;
    update public.reference_drawing r
      set is_current = true, decision = 'accepted', decided_at = now()
      where r.id = v_target.id;
    perform private.write_event_log_as('reference.version_accepted', v_tenant, v_user, 'project', p_project,
      jsonb_build_object(
        'referenceId', v_target.reference_id,
        'fromVersion', v_current.version_no,
        'toVersion', v_target.version_no,
        'revLabel', v_target.rev_label
      ), null);
  end if;

  perform private.resolve_review_item(p_project, 'reference_revision', v_target.id::text);
end
$$;

revoke all on function public.decide_reference_version(uuid, uuid, text) from public, anon, service_role;
grant execute on function public.decide_reference_version(uuid, uuid, text) to authenticated;
