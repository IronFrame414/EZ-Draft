-- EZD-2034 (Q-0913; AC-EZD-2034-1; vault/spec/code-check-rules.md "Company rules"): Settings > Defaults gains the
-- Company rules group: one switch per company rule, company_rule_c01 to company_rule_c10 (booleans), the switch
-- company_rule_dw_disposal_shared (boolean) and company_rule_spare_spaces (a count, number). Same lists as
-- 20261207140000 plus these twelve; the route checks the values from the TypeScript registry (registry-sql.test.ts
-- reads the newest definition). Not per project, so create_project's copy check is unchanged. No table, policy or
-- grant changes: the values live in tenant.defaults, which update_tenant_defaults (unchanged) writes under its
-- settings_defaults check and tenant RLS.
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
      'wire_slack', 'act_waste', 'act_main_spacing', 'hanger_wire_spacing', 'company_rule_spare_spaces')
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
