-- EZD-1010 (S07 Controls "Option cost detail", "Duplicate option"; S07 Permissions "Create, duplicate, edit options
-- ...: Edit model, plus the edit lock", "See option cost deltas: See company costs"; 13b R2; vault/build/assumptions/
-- EZD-1010.md Settled "Cost visibility and editing", "Duplicate option"): the member writes of design_option_cost_line.
-- The table keeps no member write policy (20261121183700): its lines change only through these two definer functions,
-- which check the gate, the permissions (policies never read permission rows, EZD-102), the project scope and the edit
-- lock (markup_holds_lock, the epoch the server read with read_edit_lock), with the tenant from the claim.
--
-- 1. set_design_option_cost_lines: replaces one option's lines with the list given, in order. Edit model and See
--    company costs. The option is a live design_option of the project. Item 1-200 characters (not blank), qty above 0,
--    unit cost 0 or more, at most 100 lines.
-- 2. copy_design_option_cost_lines: Duplicate option copies the selected option's lines to the new option. Edit model
--    only (the copy shows no cost). The new option may not be saved yet (it waits in the outbox), so the target is not
--    required to exist; a saved target must be an option of the source's group, and a target that already has lines
--    is left as it is (a retried copy adds nothing).

create function public.set_design_option_cost_lines(
  p_project uuid,
  p_option uuid,
  p_lines jsonb,
  p_lock_epoch bigint
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_tenant uuid;
  v_user uuid;
  v_line jsonb;
begin
  perform private.require_api_gate();
  select c.tenant_id, c.app_user_id into v_tenant, v_user from private.markup_caller(p_project, 'edit_model') c;
  if not private.markup_granted('see_company_costs') then
    raise exception 'permission_denied' using errcode = '42501';
  end if;
  if p_option is null or p_lines is null or jsonb_typeof(p_lines) <> 'array' or jsonb_array_length(p_lines) > 100 then
    raise exception 'invalid_input' using errcode = '22023';
  end if;
  for v_line in select e from jsonb_array_elements(p_lines) e loop
    if jsonb_typeof(v_line) <> 'object'
      or jsonb_typeof(v_line -> 'item') <> 'string'
      or length(btrim(v_line ->> 'item')) = 0
      or length(v_line ->> 'item') > 200
      or jsonb_typeof(v_line -> 'qty') <> 'number'
      or round((v_line ->> 'qty')::numeric, 3) <= 0
      or (v_line ->> 'qty')::numeric >= 1000000000
      or jsonb_typeof(v_line -> 'unitCost') <> 'number'
      or (v_line ->> 'unitCost')::numeric < 0
      or (v_line ->> 'unitCost')::numeric >= 10000000000
    then
      raise exception 'invalid_input' using errcode = '22023';
    end if;
  end loop;
  if not exists (
    select 1 from public.model_object o
    where o.project_id = p_project and o.tenant_id = v_tenant and o.object_id = p_option
      and o.type = 'design_option' and not o.deleted
  ) then
    raise exception 'design_option_not_found' using errcode = 'P0002';
  end if;

  if not private.markup_holds_lock(p_project, v_tenant, v_user, p_lock_epoch) then
    return jsonb_build_object('status', 'stale_lock_epoch');
  end if;

  delete from public.design_option_cost_line l
  where l.tenant_id = v_tenant and l.project_id = p_project and l.option_id = p_option;
  insert into public.design_option_cost_line (tenant_id, project_id, option_id, item, qty, unit_cost, sort)
  select v_tenant, p_project, p_option, e.value ->> 'item', round((e.value ->> 'qty')::numeric, 3),
    round((e.value ->> 'unitCost')::numeric, 2), (e.ordinality - 1)::int
  from jsonb_array_elements(p_lines) with ordinality e;

  return jsonb_build_object('status', 'ok');
end
$$;

revoke all on function public.set_design_option_cost_lines(uuid, uuid, jsonb, bigint) from public, anon, service_role;
grant execute on function public.set_design_option_cost_lines(uuid, uuid, jsonb, bigint) to authenticated;

create function public.copy_design_option_cost_lines(
  p_project uuid,
  p_from uuid,
  p_to uuid,
  p_lock_epoch bigint
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_tenant uuid;
  v_user uuid;
  v_n integer;
begin
  perform private.require_api_gate();
  select c.tenant_id, c.app_user_id into v_tenant, v_user from private.markup_caller(p_project, 'edit_model') c;
  if p_from is null or p_to is null or p_from = p_to then
    raise exception 'invalid_input' using errcode = '22023';
  end if;
  if not exists (
    select 1 from public.model_object o
    where o.project_id = p_project and o.tenant_id = v_tenant and o.object_id = p_from
      and o.type = 'design_option' and not o.deleted
  ) then
    raise exception 'design_option_not_found' using errcode = 'P0002';
  end if;

  -- A saved target must be an option of the source's group (Duplicate copies within the group).
  if exists (
    select 1 from public.model_object t
    join public.model_object f on f.project_id = t.project_id and f.object_id = p_from
    where t.project_id = p_project and t.tenant_id = v_tenant and t.object_id = p_to and not t.deleted
      and (t.type <> 'design_option' or lower(t.data ->> 'groupId') <> lower(f.data ->> 'groupId'))
  ) then
    raise exception 'invalid_input' using errcode = '22023';
  end if;

  if not private.markup_holds_lock(p_project, v_tenant, v_user, p_lock_epoch) then
    return jsonb_build_object('status', 'stale_lock_epoch');
  end if;

  if exists (
    select 1 from public.design_option_cost_line l
    where l.tenant_id = v_tenant and l.project_id = p_project and l.option_id = p_to
  ) then
    return jsonb_build_object('status', 'ok', 'copied', 0);
  end if;
  insert into public.design_option_cost_line (tenant_id, project_id, option_id, item, qty, unit_cost, sort)
  select v_tenant, p_project, p_to, l.item, l.qty, l.unit_cost, l.sort
  from public.design_option_cost_line l
  where l.tenant_id = v_tenant and l.project_id = p_project and l.option_id = p_from;
  get diagnostics v_n = row_count;

  return jsonb_build_object('status', 'ok', 'copied', v_n);
end
$$;

revoke all on function public.copy_design_option_cost_lines(uuid, uuid, uuid, bigint) from public, anon, service_role;
grant execute on function public.copy_design_option_cost_lines(uuid, uuid, uuid, bigint) to authenticated;
