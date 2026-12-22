-- EZD-3032 (2.5D model build spec "Model data > Device and fixture" (types come from the catalog), "Model data >
-- Catalog item" (plan symbol for each sheet, elevation symbol, mounting height, discipline and layer), "Geometry and
-- height rules > Device mounting defaults (editable)"; AC-EZD-3032-1..4; vault/build/assumptions/EZD-3032.md): one
-- Generic catalog item per device and fixture type.
--
--   category         electrical (new, below) for receptacles and switches; lighting for lights and the fan;
--                    plumbing_fixtures for the ice maker box, sink, toilet, tub and shower.
--   subcategory      the type's symbol id (packages/geometry/src/drawing/symbols.ts SYMBOL_ID_LIST, EZD-3030).
--   plan_symbols     the sheet role of the item's discipline -> its symbol id: electrical and lighting items on the
--                    electrical role (spec: "lights and fans appear on the electrical and lighting sheet"),
--                    plumbing items on the plumbing role.
--   elevation_symbol the same symbol id.
--   discipline/layer as packages/geometry/src/electrical/device-kinds.ts deviceDiscipline gives them (ice maker box
--                    plumbing); the ceiling fixture lighting and the sink, toilet, tub and shower plumbing.
--   mounting_height  the spec table: receptacle and GFCI receptacle 16, switch, 3-way and dimmer 48, dedicated
--                    receptacle 48, wall sconce 66, ice maker box 12; null for the rest.
--
-- Seeded per category and subcategory, so running it again adds nothing and a type the company has, even one it
-- deleted (deleted_at), is not added again. The existing row policies cover the rows; no new policy.

-- catalog_item.category and catalog_category.key take 'electrical' (20261211170003 made the category check this
-- trigger function; 20261211170001 made the catalog_category check).
create or replace function private.catalog_item_category_check()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.category in ('cabinets', 'countertops', 'tile', 'plumbing_fixtures', 'lighting', 'appliances', 'hardware',
      'paint', 'windows_doors', 'trim_beams', 'electrical') then
    return new;
  end if;
  if exists (
    select 1 from public.catalog_category c
    where c.tenant_id = new.tenant_id and c.key = new.category and c.is_custom
  ) then
    return new;
  end if;
  raise exception 'catalog_item_category' using errcode = '23514';
end
$$;
revoke all on function private.catalog_item_category_check() from public, anon, authenticated, service_role;

alter table public.catalog_category drop constraint catalog_category_check;
alter table public.catalog_category add constraint catalog_category_check check (
  (is_custom and name is not null and key like 'custom\_%')
  or (not is_custom and name is null and key in ('cabinets', 'countertops', 'tile', 'plumbing_fixtures',
    'lighting', 'appliances', 'hardware', 'paint', 'windows_doors', 'trim_beams', 'electrical'))
);

create function private.seed_catalog_devices(p_tenant_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.catalog_item
    (tenant_id, category, subcategory, line, name, plan_symbols, elevation_symbol, mounting_height, discipline, layer)
  select p_tenant_id, d.category, d.symbol, 'Generic', d.name,
    jsonb_build_object(case when d.discipline = 'plumbing' then 'plumbing' else 'electrical' end, d.symbol),
    d.symbol, d.mounting_height, d.discipline, d.discipline
  from (values
      -- ord, category, symbol id (subcategory), name, discipline, mounting height
      (1, 'electrical', 'receptacle', 'Receptacle', 'electrical', 16),
      (2, 'electrical', 'receptacle_gfci', 'GFCI receptacle', 'electrical', 16),
      (3, 'electrical', 'receptacle_dedicated', 'Dedicated receptacle', 'electrical', 48),
      (4, 'electrical', 'receptacle_floor', 'Floor receptacle', 'electrical', null),
      (5, 'electrical', 'switch', 'Switch', 'electrical', 48),
      (6, 'electrical', 'switch_3way', '3-way switch', 'electrical', 48),
      (7, 'electrical', 'switch_dimmer', 'Dimmer', 'electrical', 48),
      (8, 'lighting', 'wall_sconce', 'Wall sconce', 'lighting', 66),
      (9, 'lighting', 'recessed_light', 'Recessed light', 'lighting', null),
      (10, 'lighting', 'pendant', 'Pendant', 'lighting', null),
      (11, 'lighting', 'ceiling_fixture', 'Ceiling fixture', 'lighting', null),
      (12, 'lighting', 'ceiling_fan', 'Ceiling fan', 'lighting', null),
      (13, 'plumbing_fixtures', 'ice_maker_box', 'Ice maker box', 'plumbing', 12),
      (14, 'plumbing_fixtures', 'sink', 'Sink', 'plumbing', null),
      (15, 'plumbing_fixtures', 'toilet', 'Toilet', 'plumbing', null),
      (16, 'plumbing_fixtures', 'tub', 'Tub', 'plumbing', null),
      (17, 'plumbing_fixtures', 'shower', 'Shower', 'plumbing', null)
    ) as d (ord, category, symbol, name, discipline, mounting_height)
  where not exists (
    select 1 from public.catalog_item c
    where c.tenant_id = p_tenant_id and c.category = d.category and c.line = 'Generic' and c.project_id is null
      and c.subcategory = d.symbol
  )
  order by d.ord;
end;
$$;

revoke all on function private.seed_catalog_devices(uuid) from public, anon, authenticated, service_role;

-- Every company that exists now (cloud: Worth Properties). Companies made later get them from create_company below,
-- and the local companies from supabase/seed.sql.
select private.seed_catalog_devices(id) from public.tenant;

-- private.create_company as 20261222090000_standard_appliances.sql made it, with the device seed added.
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
  perform private.seed_catalog_devices(v_tenant);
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
