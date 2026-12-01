-- EZD-620 (phase-06 EZD-620; 03e project "added fields": county, wind-borne debris region, flood zone and base flood
-- elevation, year built, sewer or septic, renovation cost, assessed structure value; R26 R34;
-- vault/build/assumptions/EZD-620.md Settled rows 3 and 5): the project values the code rules need.
--
-- 1. project.code_fields: one json object, value by field key (packages/geometry/src/code-check/needs-fields.ts
--    PROJECT_CODE_FIELDS). The climate zone, HVHZ flag and alteration level are computed, never stored. The project
--    table's row-level security already applies to the new column.
-- 2. update_project_code_fields(p_project, p_changes): sets or clears (null) project code fields. Edit model only
--    (Settled row 5; the wizard shows the fields only to members with Create projects and Edit model); no edit
--    lock, as the values change no model data. Its own function, so update_project_settings is not redefined here.
--    The keys and json types are checked here; the select options, ranges and lengths in the app
--    (badProjectCodeField), which calls it.

alter table public.project
  add column code_fields jsonb not null default '{}'::jsonb
    constraint project_code_fields_object check (jsonb_typeof(code_fields) = 'object');

-- The json type a project code field takes, or null for a key that is not one.
create function private.project_code_field_type(p_key text)
returns text
language sql
immutable
set search_path = ''
as $$
  select case
    when p_key in ('county', 'flood_zone', 'sewer_or_septic', 'exposure_category', 'dwelling_type',
      'energy_compliance_path', 'gas_piping', 'water_pipe_material', 'emergency_disconnect') then 'string'
    when p_key in ('wind_borne_debris', 'seaward_of_cccl', 'change_of_use', 'historic_designation',
      'fire_sprinklers', 'adds_conditioned_space', 'attic_present', 'natural_draft_appliance_inside',
      'closed_water_system', 'feeder_supplied') then 'boolean'
    when p_key in ('base_flood_elevation', 'year_built', 'renovation_cost', 'assessed_value', 'vult',
      'mean_roof_height', 'distance_to_saltwater', 'design_flood_elevation', 'lowest_floor_elevation',
      'lowest_member_elevation', 'glazing_replaced_prior_12_months', 'attic_area', 'attic_vent_area_existing',
      'attic_vent_area_new', 'duct_leakage_test', 'static_water_pressure', 'building_drain_size',
      'building_drain_slope') then 'number'
    else null
  end
$$;
revoke all on function private.project_code_field_type(text) from public, anon, authenticated, service_role;

create function public.update_project_code_fields(p_project uuid, p_changes jsonb)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_tenant uuid := private.tenant_id();
  v_user uuid := private.app_user_id();
  v_membership uuid := nullif(auth.jwt() ->> 'membership_id', '')::uuid;
  v_key text;
  v_type text;
  v_old jsonb;
  v_new jsonb;
  v_changed text[];
begin
  perform private.require_api_gate();
  if v_tenant is null or v_user is null or v_membership is null or not exists (
    select 1 from public.membership m
    where m.id = v_membership and m.tenant_id = v_tenant and m.status = 'active'
  ) then
    raise exception 'permission_denied' using errcode = '42501';
  end if;
  if not exists (
    select 1 from public.user_permission up
    where up.membership_id = v_membership and up.tenant_id = v_tenant
      and up.permission_key = 'edit_model' and up.granted
  ) then
    raise exception 'permission_denied' using errcode = '42501';
  end if;

  if p_project is null or not private.can_see_project(p_project) then
    raise exception 'project_not_found' using errcode = 'P0002';
  end if;

  -- The shape: known keys only, each a value of its type or null (cleared).
  if p_changes is null or jsonb_typeof(p_changes) <> 'object' then
    raise exception 'invalid_input' using errcode = '22023';
  end if;
  for v_key in select k from jsonb_object_keys(p_changes) as k loop
    v_type := private.project_code_field_type(v_key);
    if v_type is null or (jsonb_typeof(p_changes -> v_key) <> 'null' and jsonb_typeof(p_changes -> v_key) <> v_type)
    then
      raise exception 'invalid_input' using errcode = '22023';
    end if;
    if v_type = 'string' and jsonb_typeof(p_changes -> v_key) = 'string'
      and (length(btrim(p_changes ->> v_key)) = 0 or length(p_changes ->> v_key) > 200) then
      raise exception 'invalid_input' using errcode = '22023';
    end if;
  end loop;

  select p.code_fields into v_old from public.project p
  where p.id = p_project and p.tenant_id = v_tenant for update;
  if not found then
    raise exception 'project_not_found' using errcode = 'P0002';
  end if;

  -- Set the sent values, then drop the cleared ones.
  v_new := v_old || p_changes;
  v_new := (select coalesce(jsonb_object_agg(e.key, e.value), '{}'::jsonb)
    from jsonb_each(v_new) as e where jsonb_typeof(e.value) <> 'null');
  select coalesce(array_agg(k order by k), array[]::text[]) into v_changed
  from jsonb_object_keys(p_changes) as k
  where (v_old -> k) is distinct from (v_new -> k);

  if cardinality(v_changed) > 0 then
    update public.project p set code_fields = v_new
    where p.id = p_project and p.tenant_id = v_tenant;
  end if;

  return jsonb_build_object(
    'status', 'saved',
    'tenant_id', v_tenant,
    'changed', to_jsonb(v_changed));
end
$$;
revoke all on function public.update_project_code_fields(uuid, jsonb) from public, anon, service_role;
grant execute on function public.update_project_code_fields(uuid, jsonb) to authenticated;
