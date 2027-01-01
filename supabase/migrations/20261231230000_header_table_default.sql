-- EZD-3109 (2.5D build spec "Takeoff > Building materials": "Headers: one per opening in new walls, sized by opening
-- width from a header table"; vault/build/assumptions/EZD-3109.md): the company default header_table, a JSON array of
-- rows { width, size } in rising width (app/src/lib/defaults/values.ts checks the rows; the save route refuses any
-- other), read by the takeoff. It has no registry default: empty until the owner enters it.
-- private.defaults_key_type, copied whole from its newest definition (20261225220000_takeoff_waste_stud_defaults.sql)
-- with header_table added to the array list, so update_tenant_defaults accepts it as a company value. It is not
-- copied per project, so private.check_project_defaults is unchanged. No stored data changes. Grants unchanged.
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
      'mounting_ice_maker_box', 'backsplash_height', 'waste_tile_diagonal', 'stud_spacing')
      then 'number'
    when p_key in ('ipad_input', 'wall_stud', 'act_min_border', 'drywall_sheet') then 'string'
    when p_key in ('device_height_notes', 'company_rule_c01', 'company_rule_c02', 'company_rule_c03',
      'company_rule_c04', 'company_rule_c05', 'company_rule_c06', 'company_rule_c07', 'company_rule_c08',
      'company_rule_c09', 'company_rule_c10', 'company_rule_dw_disposal_shared') then 'boolean'
    when p_key in ('detail_scales', 'header_table') then 'array'
    when p_key in ('field_measure_range', 'keyboard_shortcuts', 'light_targets') then 'object'
    else null
  end
$$;
revoke all on function private.defaults_key_type(text) from public, anon, authenticated, service_role;
