-- EZD-3003 (2.5D build spec "Project and levels": level.defaultWallHeight, defaults.mounting,
-- defaults.islandBaseHeight; Geometry rules "Device mounting defaults (editable)"): wall_height becomes a per-project
-- default, and seven new per-project length keys: island_base_height and the six mounting heights.
--
-- 1. private.defaults_key_type, copied whole from its newest definition (20261209120000_render_worker.sql) with the
--    seven new keys in the number list, so update_tenant_defaults accepts them as company values.
-- 2. private.check_project_defaults, copied from 20261115120000_create_tenant_defaults.sql with wall_height and the
--    seven new keys in the per-project list; same signature and checks (an object of known keys, each a number of at
--    least 0), so create_project, create_project_with_objects and update_project_settings accept them. The route
--    checks positive lengths and sixteenths from the TypeScript registry (app/src/lib/defaults). Grants unchanged.
-- The key lists match app/src/lib/defaults/registry.ts (registry-sql.test.ts).

create or replace function private.defaults_key_type(p_key text)
returns text
language sql
immutable
set search_path = ''
as $$
  select case
    when p_key in ('plan_dimension_rounding', 'detail_dimension_rounding', 'cabinet_autofill_increment',
      'countertop_increment', 'snap_increment', 'wall_thickness', 'wall_drywall_each_side', 'wall_height',
      'wall_exterior_block', 'measurement_tolerance', 'high_confidence_cutoff', 'cabinet_fit_tolerance',
      'reference_change_tolerance', 'leader_snap_tolerance', 'walk_eye_height', 'overhang_standard',
      'overhang_seating_counter', 'overhang_seating_bar', 'overhang_against_wall', 'seating_support_limit',
      'countertop_bracket_spacing', 'countertop_seat_width',
      'fan_blade_clearance', 'load_warning_threshold', 'voltage_drop_warning', 'waste_tile', 'waste_lvp',
      'waste_drywall', 'waste_paint', 'waste_trim', 'waste_countertop', 'pattern_straight', 'pattern_diagonal',
      'pattern_herringbone', 'recently_added_window', 'version_cleanup_age', 'version_cleanup_grace',
      'edit_lock_auto_release', 'share_link_expiry', 'share_link_reminder_lead', 'webhook_retries',
      'device_cache_budget', 'light_cu', 'light_llf', 'paint_coats', 'paint_coverage', 'tile_box_coverage',
      'wire_slack', 'act_waste', 'act_main_spacing', 'hanger_wire_spacing', 'company_rule_spare_spaces',
      'dxf_max_mb', 'dxf_max_entities', 'render_worker_timeout', 'island_base_height', 'mounting_receptacle',
      'mounting_receptacle_over_counter', 'mounting_switch', 'mounting_dedicated_receptacle', 'mounting_wall_sconce',
      'mounting_ice_maker_box')
      then 'number'
    when p_key in ('ipad_input', 'wall_stud', 'act_min_border', 'drywall_sheet') then 'string'
    when p_key in ('device_height_notes', 'company_rule_c01', 'company_rule_c02', 'company_rule_c03',
      'company_rule_c04', 'company_rule_c05', 'company_rule_c06', 'company_rule_c07', 'company_rule_c08',
      'company_rule_c09', 'company_rule_c10', 'company_rule_dw_disposal_shared') then 'boolean'
    when p_key in ('detail_scales') then 'array'
    when p_key in ('field_measure_range', 'keyboard_shortcuts', 'light_targets') then 'object'
    else null
  end
$$;
revoke all on function private.defaults_key_type(text) from public, anon, authenticated, service_role;

create or replace function private.check_project_defaults(p_defaults jsonb)
returns void
language plpgsql
immutable
set search_path = ''
as $$
declare
  v_key text;
begin
  if p_defaults is null then
    return;
  end if;
  if jsonb_typeof(p_defaults) <> 'object' then
    raise exception 'invalid_input' using errcode = '22023';
  end if;
  for v_key in select k from jsonb_object_keys(p_defaults) as k loop
    if v_key not in ('cabinet_autofill_increment', 'countertop_increment', 'overhang_standard',
        'overhang_seating_counter', 'overhang_seating_bar', 'overhang_against_wall', 'waste_tile',
        'waste_lvp', 'waste_drywall', 'waste_paint', 'waste_trim', 'waste_countertop', 'wall_height',
        'island_base_height', 'mounting_receptacle', 'mounting_receptacle_over_counter', 'mounting_switch',
        'mounting_dedicated_receptacle', 'mounting_wall_sconce', 'mounting_ice_maker_box')
       or jsonb_typeof(p_defaults -> v_key) <> 'number'
       or (p_defaults ->> v_key)::numeric < 0 then
      raise exception 'invalid_input' using errcode = '22023';
    end if;
  end loop;
end
$$;
revoke all on function private.check_project_defaults(jsonb) from public, anon, authenticated, service_role;
