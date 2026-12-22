-- EZD-3033 (2.5D model build spec "Model data > Catalog item"; audit decision row "Spec Q8. Appliance catalog": "Use
-- your appliance list"; AC-EZD-3033-1..4; vault/build/assumptions/EZD-3033.md): the appliances category of the Generic
-- line, one item per appliance, with the items each creates when placed (the creates column, EZD-3029).
--
--   electrical    VA and volts from the common loads seed (vault/spec/sections/09s-common-loads-seed.md, row numbers
--                 below); dedicated from the code rule catalog (vault/spec/code-rules.json): true for every item that
--                 creates a circuit, as its circuit is its own (NE2-133, NE4-014; NE2-086 above 10 A; NE2-064 laundry;
--                 NE2-097 exception refrigerator; NE2-074 and NE2-087 240 V cooking, dryer and water heater). An
--                 appliance 09s does not list (the gas range, cooktop, dryer and water heater) has null electrical.
--   plan_symbols  floor_plan cabinet_box; electrical dedicated_circuit when it creates a circuit; plumbing
--                 supply_drain_tag when it creates a water supply or a drain.
--   install_specs {"space": <code>} on the items placed in a standard appliance space (DW24, RNG30, REF36, EZD-3031),
--                 so placing the space can find its appliance.
--
-- Seeded per appliance (subcategory), so running it again adds nothing and an appliance the company has, even one it
-- deleted (deleted_at), is not added again. model is null, so the cabinet seed's per-code check never meets these rows.
-- The existing row policies cover the rows; no new policy.
create function private.seed_catalog_appliances(p_tenant_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.catalog_item
    (tenant_id, category, subcategory, line, name, install_specs, electrical, creates, plan_symbols)
  select p_tenant_id, 'appliances', a.subcategory, 'Generic', a.name,
    case when a.space is null then '{}'::jsonb else jsonb_build_object('space', a.space) end,
    case when a.va is null then null
      else jsonb_build_object('va', a.va, 'volts', a.volts, 'dedicated', a.dedicated) end,
    (select jsonb_agg(jsonb_build_object('kind', k) order by o) from unnest(a.kinds) with ordinality as u (k, o)),
    jsonb_strip_nulls(jsonb_build_object(
      'floor_plan', 'cabinet_box',
      'electrical', case when 'circuit' = any (a.kinds) then 'dedicated_circuit' end,
      'plumbing', case when a.kinds && array['water_supply', 'drain'] then 'supply_drain_tag' end))
  from (values
      -- ord, subcategory, name, space, va (09s row), volts, dedicated, creates
      (1, 'dishwasher', 'Dishwasher', 'DW24', 1200, 120, true, array['circuit', 'water_supply', 'drain']),       -- 7
      (2, 'disposal', 'Disposal', null, 756, 120, true, array['circuit']),                                       -- 8
      (3, 'refrigerator', 'Refrigerator', 'REF36', 780, 120, true, array['circuit', 'ice_maker_box']),           -- 6
      (4, 'range_electric', 'Range, electric', 'RNG30', 11700, 240, true, array['circuit']),                     -- 1
      (5, 'cooktop_electric', 'Cooktop, electric', null, 7392, 240, true, array['circuit']),                     -- 2
      (6, 'range_gas', 'Range, gas', 'RNG30', null, null, null, array['circuit', 'gas']),
      (7, 'cooktop_gas', 'Cooktop, gas', null, null, null, null, array['circuit', 'gas']),
      (8, 'wall_oven', 'Wall oven', null, 3696, 240, true, array['circuit']),                                    -- 3
      (9, 'microwave', 'Microwave', null, 1680, 120, true, array['circuit']),                                    -- 4
      (10, 'range_hood', 'Range hood', null, 300, 120, true, array['circuit']),                                  -- 5
      (11, 'washer', 'Washer', null, 1200, 120, true, array['circuit', 'water_supply', 'drain']),                -- 9
      (12, 'dryer_electric', 'Dryer, electric', null, 5400, 240, true, array['circuit']),                        -- 10
      (13, 'dryer_gas', 'Dryer, gas', null, null, null, null, array['circuit', 'gas']),
      (14, 'water_heater_electric', 'Water heater, electric', null, 4500, 240, true,
        array['circuit', 'water_supply']),                                                                        -- 11
      (15, 'water_heater_gas', 'Water heater, gas', null, null, null, null, array['gas', 'water_supply'])
    ) as a (ord, subcategory, name, space, va, volts, dedicated, kinds)
  where not exists (
    select 1 from public.catalog_item c
    where c.tenant_id = p_tenant_id and c.category = 'appliances' and c.line = 'Generic' and c.project_id is null
      and c.subcategory = a.subcategory
  )
  order by a.ord;
end;
$$;

revoke all on function private.seed_catalog_appliances(uuid) from public, anon, authenticated, service_role;

-- Every company that exists now (cloud: Worth Properties). Companies made later get them from create_company below,
-- and the local companies from supabase/seed.sql.
select private.seed_catalog_appliances(id) from public.tenant;

-- private.create_company as 20261203161700_detail_libraries.sql made it, with the appliance seed added.
create or replace function private.create_company(
  p_signup public.company_signup,
  p_customer text,
  p_subscription text,
  p_trial_ends_at timestamptz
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
  v_role uuid;
  v_membership uuid;
begin
  insert into public.tenant (name, terms_accepted_at, onboarding_step)
  values (p_signup.company_name, p_signup.terms_accepted_at, 'company')
  returning id into v_tenant;

  -- A person who was in another company before (deactivated there) keeps their one app_user row.
  select u.id into v_user from public.app_user u where u.email = p_signup.email for update;
  if v_user is null then
    insert into public.app_user (name, email, language, role_preset)
    values (p_signup.person_name, p_signup.email, 'en', 'owner')
    returning id into v_user;
  end if;

  select r.id into v_role from public.role r where r.tenant_id = v_tenant and r.preset = 'owner';
  if v_role is null then
    raise exception 'owner_role_missing' using errcode = 'P0001';
  end if;

  insert into public.membership (tenant_id, user_id, status, scope, role_id)
  values (v_tenant, v_user, 'active', 'all', v_role)
  returning id into v_membership;

  perform private.seed_catalog_generic_line(v_tenant);
  perform private.seed_catalog_appliances(v_tenant);
  perform private.seed_submittal_profile(v_tenant);
  perform private.seed_general_notes(v_tenant);
  perform private.seed_common_loads(v_tenant);
  perform private.seed_library_parts(v_tenant);

  perform public.billing_start_trial(
    v_tenant, p_customer, p_subscription, coalesce(p_trial_ends_at, now() + interval '14 days'));

  return jsonb_build_object(
    'status', 'created',
    'tenantId', v_tenant,
    'appUserId', v_user,
    'membershipId', v_membership,
    'email', p_signup.email);
end
$$;

revoke all on function private.create_company(public.company_signup, text, text, timestamptz) from public;
