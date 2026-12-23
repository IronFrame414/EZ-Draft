// EZD-620 (phase-06 EZD-620 "every per-object value named in the catalog's needs column ... shown in the inspector
// under a Code section only for objects a rule asks about"; R26 R34; vault/build/assumptions/EZD-620.md Settled rows
// 3 and 4; AC-EZD-620-3): the code data fields and which catalog rule needs which.
//
// Every field is one value a rule reads, kept in one of four places:
// - `project`: a project field (the wizard and Project settings, Code section), stored in project.code_fields.
// - `computed`: worked out, never typed: the climate zone and HVHZ flag from the county (./project-data.ts) and the
//   alteration level from the plan (./alteration-level.ts).
// - `model`: already a value of the drawing, entered in the object's own panel (an opening's impact rating, a
//   circuit's protection); the rule reads the model.
// - a list of object targets: a per-object value, stored in the object's `data.code` (schema/index.ts codeValuesSchema) and
//   entered in the inspector's Code section, which shows it only on the objects listed.
// RULE_NEEDS maps each catalog rule with a needs value to its fields, or to NOT_DRAWN when the object it asks about
// cannot be drawn yet (a stair, a fireplace, an EV charger): that rule stays not checked until phase 57 adds the
// object (09-calculations-and-rules.md Q-0789). needs-fields.test.ts reads the catalog and lists any needs value not
// mapped here. The catalog itself is never imported at run time (CLAUDE.md rule 11).
// EZD-2061: a code rule ticket from EZD-616 on declares its new fields and Automatic rule reads in its own
// ./fields/<slot>.ts, never here; CODE_FIELDS and AUTOMATIC_RULE_READS take them in.
import type { ModelObject } from '../schema';
import {
  PROJECT_CODE_FIELDS,
  type CodeField,
  type CodeFieldPlace,
  type CodeFieldTarget,
} from './project-fields';
// EZD-2061: the fields and reads each remaining code rule ticket declares in its own file under ./fields/.
import { withSlotFields, withSlotReads } from './fields';
import {
  YES_NO,
  TEXT,
  num,
  pick,
  t,
  OPENING,
  DOOR,
  WINDOW,
  WALL,
  ROOM,
  CIRCUIT,
  PANEL,
  TILE_SHOWER,
  DUCT,
  ATTIC_HATCH,
  TOILET,
  LAV,
  TUB,
  SHOWER,
  SINK,
  HOOD,
  DISHWASHER,
  DISPOSAL,
  WASHER,
  DRYER,
  WATER_HEATER,
  SHOWER_HEAD,
  SHOWER_HANDLE,
  WATER_POINT,
  AIR_HANDLER,
  CONDENSER,
  EXHAUST_FAN,
  LIGHT,
  FAN,
  SMOKE,
  RECEPTACLE,
  SWITCH,
  DIMMER,
  BOX,
  PLUMBING_FIXTURES,
  APPLIANCES,
  FUEL_EQUIPMENT,
  ELEVATED_EQUIPMENT,
  WINDOW_TYPES,
} from './fields/helpers';

// EZD-667 (Q-0791; phase-58 EZD-667 "EZD-620's needs map maps the needs strings of M-101, G-088, NE3-034, NE4-037 and
// NE4-039 to the microwave and wall oven Code fields"; assumptions/EZD-666.md "EZD-667 maps the needs"): the microwave
// and wall oven take only the appliance fields their own rules read (R34): the wall oven its household listing (M-101,
// G-088), nameplate and marked maximum breaker (NE4-018) and disconnect method (NE4-037); the microwave its nameplate
// amperes (NE2-086) and disconnect method (NE4-037, Hard-wired). NE3-034's field is the circuit's and NE4-039's the
// receptacle's, as for every appliance.
const WALL_OVEN = t('fixture', 'wall_oven');
const MICROWAVE_OVEN = t('fixture', 'microwave', 'wall_oven');


// EZD-2061: the code rule tickets' own fields (./fields/<slot>.ts) follow every field below.
export const CODE_FIELDS: readonly CodeField[] = withSlotFields([
  ...PROJECT_CODE_FIELDS,

  // Computed.
  { key: 'climate_zone', place: 'computed' },
  { key: 'hvhz', place: 'computed' },
  { key: 'alteration_level', place: 'computed' },
  // EZD-651 (Settled "Carport open sides"): the Carport room's edges with no Existing or New wall along them.
  { key: 'carport_open_sides', place: 'computed' },

  // Already in the model.
  { key: 'impact_rating', place: 'model' },
  { key: 'wall_layers', place: 'model' },
  { key: 'circuit_protection', place: 'model' },
  { key: 'wire_material', place: 'model' },
  { key: 'act_grid', place: 'model' },
  // EZD-646 (phase-57 EZD-646 "EZD-620's needs map maps Nosing projection, Handrail height and Handrail profile to the
  // stair's Code fields"): the stair's own values, entered in the stair inspector (schema/stair.ts).
  { key: 'nosing_projection', place: 'model' },
  { key: 'handrail_height', place: 'model' },
  { key: 'handrail_profile', place: 'model' },
  { key: 'under_stair_enclosed', place: 'model' },
  { key: 'existing_handrail_sound', place: 'model' },
  // EZD-648: the guard's and the ramp's own values, entered in their inspectors (schema/guard.ts, schema/ramp.ts).
  { key: 'guard_infill', place: 'model' },
  { key: 'guard_height', place: 'model' },
  { key: 'largest_opening', place: 'model' },
  { key: 'drop_height', place: 'model' },
  { key: 'existing_guard_sound', place: 'model' },
  { key: 'ramp_rise', place: 'model' },
  { key: 'ramp_run', place: 'model' },
  // EZD-649: the skylight's own values, entered in its inspector (schema/skylight.ts).
  { key: 'skylight_glazing', place: 'model' },
  { key: 'skylight_product_approval', place: 'model' },
  { key: 'skylight_roof_slope', place: 'model' },
  { key: 'skylight_curb_height', place: 'model' },
  { key: 'skylight_u_factor', place: 'model' },
  { key: 'skylight_shgc', place: 'model' },
  // EZD-650: the garage door's own values, entered in its inspector's Code section (schema/opening.ts `glazed`,
  // `designPressure`, `productApproval`); garage_door_glazed was a door's Code field until the garage door was drawn.
  { key: 'garage_door_glazed', place: 'model' },
  { key: 'garage_door_design_pressure', place: 'model' },
  { key: 'garage_door_product_approval', place: 'model' },
  // EZD-672 (phase-58 EZD-672 "EZD-620's needs map maps the needs strings of NE4-088, NE4-089 and NE4-091 to the
  // charger's fields"): the EV charger's own values, entered in its inspector (EZD-671; schema existing-details.ts
  // outputAmps, loadManagement, connection, receptacleRating).
  { key: 'ev_output_amps', place: 'model' },
  { key: 'ev_load_management', place: 'model' },
  { key: 'ev_connection', place: 'model' },
  { key: 'ev_receptacle_rating', place: 'model' },
  // EZD-652: the glass block wall's and window's own values, entered in their inspector's Code section
  // (schema/wall.ts and schema/opening.ts `glassBlockUnit`, schema/opening.ts `designPressure`).
  { key: 'glass_block_unit', place: 'model' },
  { key: 'glass_block_design_pressure', place: 'model' },
  // EZD-654: the fireplace's own values, entered in its inspector (schema/fireplace.ts attributes).
  { key: 'fireplace_firebox', place: 'model' }, // firebox depth, Rumford, opening width and height
  { key: 'fireplace_hearth_thickness', place: 'model' },
  { key: 'fireplace_extension_thickness', place: 'model' }, // and the firebox floor above the extension
  { key: 'fireplace_hearth_extension', place: 'model' }, // opening width and height, extension front and sides
  { key: 'fireplace_nearest_trim', place: 'model' },
  { key: 'fireplace_mantel', place: 'model' }, // mantel height and projection
  { key: 'fireplace_manufacturer_model', place: 'model' },
  // EZD-656: a gas furnace's or heater's own Input (Btu/h), vent terminal and Direct-vent, entered in its inspector
  // (schema/existing-details.ts hvac attributes `inputBtuh`, `ventTerminal`, `directVent`).
  { key: 'hvac_input_btuh', place: 'model' },
  { key: 'hvac_vent_terminal', place: 'model' },
  { key: 'hvac_direct_vent', place: 'model' },
  // EZD-658: a standby generator's own Generator kW and Transfer, entered in its inspector (schema/existing-details.ts
  // hvac attributes `kw`, `transfer`).
  { key: 'generator_kw', place: 'model' },
  { key: 'generator_transfer', place: 'model' },
  // EZD-660: a spa's own Listed integral GFCI, entered in its inspector's Code section (schema/pool.ts `integralGfci`).
  { key: 'spa_integral_gfci', place: 'model' },
  // EZD-670 (Q-0791; phase-58 EZD-670 "EZD-620's needs map maps Sunroom category (I to V) to the Sunroom field"): a
  // Sunroom room's own Sunroom category (schema/room.ts `sunroomCategory`), entered in the Rooms tab's Code section
  // and shown only on a Sunroom.
  { key: 'sunroom_category', place: 'model' },

  // Openings.
  { key: 'wall_zone', place: [OPENING], input: pick('zone_4', 'zone_5') },
  { key: 'required_design_pressure', place: [OPENING], input: num('psf') },
  { key: 'design_pressure_rating', place: [OPENING], input: num('psf') },
  { key: 'product_approval', place: [OPENING], input: TEXT },
  { key: 'max_approved_size', place: [OPENING], input: TEXT },
  { key: 'glazing_type', place: [OPENING], input: pick('annealed', 'tempered', 'laminated') },
  { key: 'glazing_category', place: [OPENING], input: pick('category_i', 'category_ii') },
  { key: 'glazed_area', place: [OPENING], input: num('sq_ft') },
  // EZD-611b (assumptions EZD-611b Settled row 2): the openable area R3-038 and R3-040 read.
  { key: 'openable_area', place: [OPENING], input: num('sq_ft') },
  { key: 'nfrc_u_factor', place: [OPENING], input: num('ratio') },
  { key: 'nfrc_shgc', place: [OPENING], input: num('ratio') },
  { key: 'air_infiltration_rate', place: [OPENING], input: num('cfm') },
  {
    key: 'door_construction',
    place: [DOOR],
    input: pick('hollow_core', 'solid_core', 'solid_wood', 'steel', 'fire_rated'),
  },
  { key: 'door_self_closing', place: [DOOR], input: YES_NO },
  { key: 'threshold_height_interior', place: [DOOR], input: num('in') },
  { key: 'threshold_height_exterior', place: [DOOR], input: num('in') },
  { key: 'landing_width', place: [DOOR], input: num('in') },
  { key: 'landing_depth', place: [DOOR], input: num('in') },
  {
    key: 'window_faces',
    place: [WINDOW],
    input: pick('open_yard', 'roofed_porch', 'enclosed_porch', 'sunroom'),
  },
  { key: 'porch_open_percent', place: [WINDOW], input: num('percent') },
  { key: 'window_type', place: [WINDOW], input: { kind: 'select', options: WINDOW_TYPES } },
  { key: 'old_window_type', place: [WINDOW], input: { kind: 'select', options: WINDOW_TYPES } },
  { key: 'replacement_in_existing_opening', place: [WINDOW], input: YES_NO },
  { key: 'jalousie_slat_thickness', place: [WINDOW], input: num('in') },
  { key: 'jalousie_slat_length', place: [WINDOW], input: num('in') },
  { key: 'sill_height_above_grade', place: [WINDOW], input: num('in') },
  { key: 'net_clear_opening', place: [WINDOW], input: num('sq_ft') },

  // Walls.
  { key: 'fire_separation_distance', place: [WALL], input: num('ft') },
  { key: 'rated_separation', place: [WALL], input: pick('none', 'townhouse', 'dwelling_unit') },
  { key: 'assembly_rating', place: [WALL], input: pick('none', 'one_hour', 'two_hour') },
  { key: 'stud_spacing', place: [WALL], input: num('in') },
  { key: 'framing_material', place: [WALL], input: pick('wood', 'metal') },
  { key: 'stud_gauge', place: [WALL], input: TEXT },
  { key: 'masonry_wall', place: [WALL], input: YES_NO },
  { key: 'recess_depth', place: [WALL], input: num('in') },
  { key: 'recess_width', place: [WALL], input: num('in') },
  { key: 'paneling_thickness', place: [WALL], input: num('in') },
  { key: 'finish_material', place: [WALL], input: TEXT },
  { key: 'flame_spread_index', place: [WALL], input: num('count', true) },
  { key: 'smoke_developed_index', place: [WALL], input: num('count', true) },
  { key: 'insulation_r_value', place: [WALL, ROOM], input: num('r_value') },
  { key: 'dryer_duct_in_wall', place: [WALL], input: YES_NO },
  {
    key: 'backer_type',
    place: [WALL, TILE_SHOWER],
    input: pick(
      'cement_board',
      'fiber_cement',
      'foam_board',
      'glass_mat_gypsum',
      'moisture_resistant_gypsum',
      // EZD-622 (Settled row 2): RC-064's fourth listed backer, fiber-reinforced gypsum panel (ASTM C1278).
      'fiber_reinforced_gypsum',
      // EZD-622 (Settled row 2): regular (paper-faced) gypsum, which RC-062 flags behind a tub or shower.
      'regular_gypsum',
    ),
  },

  // Rooms.
  { key: 'shared_accessory_room', place: [ROOM], input: YES_NO },
  { key: 'ceiling_board', place: [ROOM], input: pick('half_inch_gypsum', 'five_eighths_type_x') },
  { key: 'ceiling_board_thickness', place: [ROOM], input: num('in') },
  { key: 'room_above_garage', place: [ROOM], input: YES_NO },
  { key: 'floor_above', place: [ROOM], input: YES_NO },
  { key: 'concealed_space_area', place: [ROOM], input: num('sq_ft') },
  { key: 'ceiling_insulated', place: [ROOM], input: YES_NO },
  { key: 'ceiling_finish', place: [ROOM], input: pick('smooth', 'textured') },
  { key: 'ceiling_framing_spacing', place: [ROOM], input: num('in') },
  { key: 'reduced_insulation_area', place: [ROOM], input: num('sq_ft') },
  { key: 'floor_elevation', place: [ROOM], input: num('ft') },
  { key: 'flood_vent_count', place: [ROOM], input: num('count', true) },
  { key: 'flood_vent_area', place: [ROOM], input: num('sq_in') },
  {
    key: 'location_class',
    place: [ROOM, BOX, PANEL],
    input: pick('dry', 'damp', 'wet'),
  },

  // Tub and shower.
  { key: 'shower_finish_material', place: [TILE_SHOWER, TUB, SHOWER], input: TEXT },
  { key: 'shower_finish_height', place: [TILE_SHOWER, TUB, SHOWER], input: num('in') },
  {
    key: 'waterproofing',
    place: [TILE_SHOWER],
    input: pick('pvc_liner', 'cpe_liner', 'liquid_membrane', 'sheet_membrane'),
  },
  { key: 'shower_drain_size', place: [TILE_SHOWER, SHOWER], input: num('in') },
  { key: 'shower_total_gpm', place: [TILE_SHOWER, SHOWER], input: num('gpm') },
  {
    key: 'shower_valve',
    place: [SHOWER_HANDLE],
    input: pick('pressure_balance', 'thermostatic', 'combination'),
  },
  { key: 'head_gpm', place: [SHOWER_HEAD], input: num('gpm') },
  { key: 'tub_filler_limiter', place: [TUB], input: YES_NO },
  { key: 'jetted_tub', place: [TUB], input: YES_NO },
  { key: 'pump_access_size', place: [TUB], input: TEXT },
  { key: 'pump_access_distance', place: [TUB], input: num('in') },

  // Plumbing fixtures.
  { key: 'gallons_per_flush', place: [TOILET], input: num('gpf') },
  { key: 'toilet_mounting', place: [TOILET], input: pick('floor', 'wall_hung') },
  { key: 'macerating', place: [TOILET], input: YES_NO },
  { key: 'macerating_discharge_size', place: [TOILET], input: num('in') },
  { key: 'faucet_gpm', place: [LAV, SINK], input: num('gpm') },
  { key: 'trap_connection', place: [LAV, SINK, TUB], input: pick('slip_joint', 'solvent_welded') },
  { key: 'trap_size', place: [PLUMBING_FIXTURES, TILE_SHOWER], input: num('in') },
  { key: 'trap_to_vent_distance', place: [PLUMBING_FIXTURES, TILE_SHOWER], input: num('ft') },
  {
    key: 'vent_method',
    place: [PLUMBING_FIXTURES, TILE_SHOWER],
    input: pick('conventional', 'aav'),
  },
  { key: 'drain_run_length', place: [PLUMBING_FIXTURES, TILE_SHOWER], input: num('ft') },
  { key: 'available_fall', place: [PLUMBING_FIXTURES, TILE_SHOWER], input: num('in') },
  { key: 'branch_size', place: [PLUMBING_FIXTURES, TILE_SHOWER], input: num('in') },
  {
    key: 'hot_water_run_length',
    place: [PLUMBING_FIXTURES, TILE_SHOWER, DISHWASHER],
    input: num('ft'),
  },
  { key: 'water_supply', place: [WATER_POINT], input: pick('hot', 'cold') },
  { key: 'standpipe_height', place: [WASHER], input: num('in') },
  { key: 'trap_weir_height', place: [WASHER], input: num('in') },
  { key: 'pan_outlet_distance', place: [WASHER, WATER_HEATER], input: num('in') },

  // Water heater.
  { key: 'water_heater_type', place: [WATER_HEATER], input: pick('tank', 'tankless', 'heat_pump') },
  { key: 'water_heater_capacity', place: [WATER_HEATER], input: num('gal') },
  { key: 'water_heater_uef', place: [WATER_HEATER], input: num('ratio') },
  {
    key: 'fuel',
    place: [WATER_HEATER, t('fixture', 'cooktop', 'range', 'dryer')],
    input: pick('electric', 'natural_gas', 'propane'),
  },
  { key: 'drain_pan', place: [WATER_HEATER], input: YES_NO },
  { key: 'platform_height', place: [WATER_HEATER], input: num('in') },
  { key: 'service_clearance', place: [WATER_HEATER], input: num('in') },

  // Fuel-burning and mechanical equipment.
  {
    key: 'equipment_location',
    place: [WATER_HEATER, AIR_HANDLER],
    input: pick(
      'conditioned',
      'garage',
      'attic',
      'above_ceiling',
      'crawl_space',
      'closet',
      'outdoors',
    ),
  },
  { key: 'distance_to_access', place: [AIR_HANDLER, WATER_HEATER], input: num('ft') },
  { key: 'equipment_elevation', place: ELEVATED_EQUIPMENT, input: num('ft') },
  { key: 'ignition_height', place: FUEL_EQUIPMENT, input: num('in') },
  { key: 'fvir', place: [WATER_HEATER], input: YES_NO },
  { key: 'impact_protection', place: FUEL_EQUIPMENT, input: YES_NO },
  { key: 'natural_draft', place: FUEL_EQUIPMENT, input: YES_NO },
  { key: 'direct_vent', place: FUEL_EQUIPMENT, input: YES_NO },
  { key: 'input_btuh', place: FUEL_EQUIPMENT, input: num('btuh') },
  { key: 'combustion_air_outdoors', place: FUEL_EQUIPMENT, input: YES_NO },
  { key: 'combustion_opening_area', place: FUEL_EQUIPMENT, input: num('sq_in') },
  { key: 'combustion_opening_to', place: FUEL_EQUIPMENT, input: TEXT },
  {
    key: 'combustion_duct_direction',
    place: FUEL_EQUIPMENT,
    input: pick('vertical', 'horizontal'),
  },
  { key: 'vent_terminal_location', place: FUEL_EQUIPMENT, input: TEXT },
  { key: 'listed_clearances', place: FUEL_EQUIPMENT, input: TEXT },
  { key: 'household_listed', place: [APPLIANCES, WALL_OVEN], input: YES_NO },
  {
    key: 'heating_type',
    place: [AIR_HANDLER],
    input: pick('heat_pump', 'electric_resistance', 'gas_furnace'),
  },
  { key: 'cooling_load', place: [AIR_HANDLER, CONDENSER], input: num('btuh') },
  { key: 'latent_load', place: [AIR_HANDLER, CONDENSER], input: num('btuh') },
  { key: 'heating_load', place: [AIR_HANDLER], input: num('btuh') },
  { key: 'equipment_model', place: [AIR_HANDLER, CONDENSER], input: TEXT },
  { key: 'equipment_capacity', place: [AIR_HANDLER, CONDENSER], input: num('btuh') },
  { key: 'ahri_number', place: [AIR_HANDLER, CONDENSER], input: TEXT },
  { key: 'listed_hvac', place: [CONDENSER], input: YES_NO },
  { key: 'mca', place: [AIR_HANDLER, CONDENSER], input: num('amps') },
  { key: 'mocp', place: [AIR_HANDLER, CONDENSER], input: num('amps') },

  // Ducts, fans, dryer and hood.
  {
    key: 'duct_location',
    place: [DUCT],
    input: pick('conditioned', 'attic', 'garage', 'crawl_space', 'exterior_wall'),
  },
  { key: 'duct_r_value', place: [DUCT], input: num('r_value') },
  { key: 'fan_cfm', place: [EXHAUST_FAN], input: num('cfm') },
  { key: 'fan_watts', place: [EXHAUST_FAN], input: num('watts') },
  { key: 'whole_house_ventilation', place: [EXHAUST_FAN], input: YES_NO },
  {
    key: 'ventilation_control',
    place: [EXHAUST_FAN],
    input: pick('continuous', 'timer', 'manual'),
  },
  { key: 'exhaust_duct_diameter', place: [EXHAUST_FAN, HOOD, DRYER], input: num('in') },
  { key: 'exhaust_duct_type', place: [EXHAUST_FAN, HOOD, DRYER], input: pick('flex', 'smooth') },
  { key: 'exhaust_duct_length', place: [EXHAUST_FAN, HOOD, DRYER], input: num('ft') },
  { key: 'exhaust_elbows', place: [EXHAUST_FAN, HOOD, DRYER], input: num('count', true) },
  {
    key: 'exhaust_termination',
    place: [EXHAUST_FAN, HOOD, DRYER],
    input: pick('roof_cap', 'wall_cap', 'soffit', 'none'),
  },
  { key: 'termination_to_lot_line', place: [EXHAUST_FAN, HOOD, DRYER], input: num('ft') },
  { key: 'dryer_type', place: [DRYER], input: pick('vented', 'condensing') },
  { key: 'makeup_air_area', place: [DRYER], input: num('sq_in') },
  { key: 'hood_type', place: [HOOD], input: pick('ducted', 'recirculating') },
  { key: 'hood_cfm', place: [HOOD], input: num('cfm') },

  // Electrical: panels and circuits.
  { key: 'panel_role', place: [PANEL], input: pick('service', 'subpanel') },
  { key: 'neutral_isolated', place: [PANEL], input: YES_NO },
  { key: 'feeder_conductors', place: [PANEL], input: num('count', true) },
  { key: 'separate_building', place: [PANEL], input: YES_NO },
  { key: 'building_disconnect', place: [PANEL], input: YES_NO },
  { key: 'enclosure_type', place: [PANEL], input: pick('nema_1', 'nema_3r') },
  { key: 'available_fault_current', place: [PANEL], input: num('ka') },
  { key: 'short_circuit_rating', place: [PANEL], input: num('ka') },
  { key: 'spd', place: [PANEL], input: pick('none', 'type_1', 'type_2') },
  { key: 'spd_ka', place: [PANEL], input: num('ka') },
  { key: 'service_entry_distance', place: [PANEL], input: num('ft') },
  { key: 'service_disconnects', place: [PANEL], input: num('count', true) },
  { key: 'top_handle_height', place: [PANEL], input: num('in') },
  { key: 'back_fed', place: [PANEL], input: YES_NO },
  { key: 'shared_neutral', place: [CIRCUIT], input: YES_NO },
  { key: 'handle_tie', place: [CIRCUIT], input: YES_NO },
  { key: 'circuit_extended', place: [CIRCUIT], input: YES_NO },
  { key: 'extension_length', place: [CIRCUIT], input: num('ft') },
  { key: 'existing_three_wire', place: [CIRCUIT], input: YES_NO },
  { key: 'runs_through_attic', place: [CIRCUIT], input: YES_NO },
  { key: 'design_ambient_temp', place: [CIRCUIT], input: num('deg_f') },
  { key: 'bundled_conductors', place: [CIRCUIT], input: num('count', true) },
  {
    key: 'wiring_method',
    place: [CIRCUIT],
    input: pick('nm_cable', 'mc_cable', 'emt', 'pvc_conduit'),
  },
  { key: 'equipment_ground', place: [CIRCUIT], input: YES_NO },
  {
    key: 'gfci_location',
    place: [CIRCUIT, RECEPTACLE, DISHWASHER],
    input: pick('breaker', 'receptacle', 'dead_front'),
  },

  // Electrical: devices and appliances.
  { key: 'surface_type', place: [RECEPTACLE], input: pick('countertop', 'work_surface', 'none') },
  { key: 'listed_popup', place: [RECEPTACLE], input: YES_NO },
  { key: 'listed_work_surface', place: [RECEPTACLE], input: YES_NO },
  { key: 'listed_bench_assembly', place: [RECEPTACLE], input: YES_NO },
  { key: 'two_circuits', place: [RECEPTACLE], input: YES_NO },
  { key: 'receptacle_config', place: [RECEPTACLE], input: pick('single', 'duplex') },
  { key: 'receptacle_amps', place: [RECEPTACLE], input: pick('a15', 'a20', 'a30', 'a50') },
  { key: 'accessible', place: [RECEPTACLE], input: YES_NO },
  { key: 'battery_control', place: [SWITCH], input: YES_NO },
  {
    key: 'control_type',
    place: [SWITCH],
    input: pick('switch', 'occupancy_sensor', 'vacancy_sensor'),
  },
  { key: 'dimmer_type', place: [DIMMER], input: pick('led', 'incandescent', 'fan', 'universal') },
  { key: 'switched_load_amps', place: [SWITCH], input: num('amps') },
  { key: 'switch_rating', place: [SWITCH], input: num('amps') },
  {
    key: 'finish_at_device',
    place: [RECEPTACLE, SWITCH],
    input: pick('combustible', 'noncombustible'),
  },
  { key: 'added_finish_thickness', place: [RECEPTACLE, SWITCH], input: num('in') },
  { key: 'box_volume', place: [BOX], input: num('cu_in') },
  { key: 'box_conductors', place: [BOX], input: num('count', true) },
  { key: 'box_devices', place: [BOX], input: num('count', true) },
  { key: 'box_clamps', place: [BOX], input: YES_NO },
  { key: 'box_grounds', place: [BOX], input: num('count', true) },
  { key: 'abandoned_box', place: [BOX], input: pick('removed', 'blank_cover') },
  { key: 'ic_rated', place: [LIGHT], input: YES_NO },
  { key: 'airtight', place: [LIGHT], input: YES_NO },
  { key: 'luminaire_rating', place: [LIGHT], input: pick('dry', 'damp', 'wet') },
  // EZD-637 (assumptions EZD-630 Settled wording row: Luminaire type Enclosed, Open lamp, Pendant, Track,
  // Cord-connected): Track and Cord-connected, read by NE3-171, 184, 194 and 195.
  { key: 'luminaire_type', place: [LIGHT], input: pick('enclosed', 'open_lamp', 'pendant', 'track', 'cord_connected') },
  { key: 'lamp_type', place: [LIGHT], input: pick('led', 'cfl', 'incandescent', 'halogen') },
  { key: 'efficacy', place: [LIGHT], input: num('lm_per_w') },
  { key: 'luminaire_weight', place: [LIGHT, FAN], input: num('lb') },
  { key: 'fan_rated_box', place: [FAN], input: YES_NO },
  {
    key: 'alarm_sensing',
    place: [SMOKE],
    input: pick('ionization', 'photoelectric', 'cooking_listed'),
  },
  { key: 'alarm_interconnect', place: [SMOKE], input: pick('wired', 'wireless', 'none') },
  {
    key: 'alarm_power',
    place: [SMOKE],
    input: pick('hardwired_battery_backup', 'sealed_10_year_battery'),
  },
  {
    key: 'attic_access_type',
    place: [ATTIC_HATCH],
    input: pick('scuttle', 'pull_down_stair', 'permanent_stair'),
  },
  { key: 'nameplate_amps', place: [APPLIANCES, MICROWAVE_OVEN], input: num('amps') },
  { key: 'nameplate_watts', place: [APPLIANCES, WALL_OVEN], input: num('watts') },
  { key: 'nameplate_volts', place: [APPLIANCES, WALL_OVEN], input: num('volts', true) },
  { key: 'max_breaker', place: [APPLIANCES, WALL_OVEN], input: num('amps', true) },
  { key: 'cord_connected', place: [DISPOSAL, DISHWASHER], input: YES_NO },
  {
    key: 'disconnect_method',
    place: [APPLIANCES, AIR_HANDLER, CONDENSER, MICROWAVE_OVEN],
    input: pick('local_switch', 'in_sight_panel', 'breaker_lock', 'cord_and_plug'),
  },
]);

/** A rule whose object cannot be drawn yet: not checked until phase 57 adds the object (Q-0789). */
export const NOT_DRAWN = 'not_drawn' as const;

// Catalog rule id → the fields its needs value names. Every rule with a needs value is listed (needs-fields.test.ts).
export const RULE_NEEDS: Readonly<Record<string, readonly string[] | typeof NOT_DRAWN>> = {
  // Florida Residential, building planning (Ch. 3).
  'R3-002': [
    'vult',
    'exposure_category',
    'mean_roof_height',
    'wall_zone',
    'design_pressure_rating',
    'product_approval',
  ],
  'R3-003': ['wind_borne_debris', 'hvhz', 'county', 'impact_rating'],
  'R3-004': ['garage_door_glazed', 'impact_rating', 'garage_door_product_approval'], // EZD-650: the garage door's values
  'R3-007': ['flood_zone', 'base_flood_elevation', 'renovation_cost', 'assessed_value'],
  'R3-008': ['seaward_of_cccl'],
  'R3-011': ['fire_separation_distance'],
  'R3-012': ['rated_separation', 'dwelling_type'],
  'R3-013': ['rated_separation', 'assembly_rating', 'dwelling_type'],
  'R3-014': ['shared_accessory_room'],
  'R3-016': ['rated_separation'],
  'R3-018': ['door_construction'],
  'R3-023': ['ceiling_board', 'ceiling_board_thickness', 'room_above_garage'],
  'R3-025': ['under_stair_enclosed'], // EZD-646: the stair's value
  'R3-026': ['finish_material', 'flame_spread_index', 'smoke_developed_index'],
  'R3-033': ['floor_above', 'concealed_space_area'],
  'R3-035': ['ic_rated', 'airtight', 'ceiling_insulated'],
  'R3-047': ['window_faces', 'porch_open_percent'],
  'R3-059': ['sewer_or_septic'],
  'R3-062': ['shower_finish_material', 'shower_finish_height'],
  'R3-064': ['window_type', 'jalousie_slat_thickness', 'jalousie_slat_length'],
  'R3-065': ['glazing_type', 'glazing_category'],
  'R3-069': ['guard_infill'], // EZD-648: the guard's value
  // EZD-649: the skylight's values
  'R3-074': ['skylight_product_approval', 'skylight_glazing', 'skylight_roof_slope', 'skylight_curb_height'],
  'R3-076': ['carport_open_sides'], // EZD-651: worked out from the Carport room's walls
  'R3-077': ['flood_zone', 'base_flood_elevation', 'floor_elevation'],
  'R3-086': ['replacement_in_existing_opening', 'old_window_type', 'window_type'],
  'R3-091': ['landing_width', 'landing_depth'],
  'R3-092': ['threshold_height_interior', 'threshold_height_exterior'],
  'R3-093': ['threshold_height_exterior'],
  'R3-102': ['nosing_projection'], // EZD-646: the stair's value
  'R3-106': ['handrail_height'], // EZD-646: the stair's value
  'R3-108': ['handrail_profile'], // EZD-646: the stair's value
  'R3-111': ['ramp_rise', 'ramp_run'], // EZD-648: the ramp's values
  'R3-112': ['drop_height'], // EZD-648: the guard's value, else the loft, stair or ramp's own
  'R3-113': ['guard_height'], // EZD-648: the guard's value
  'R3-114': ['largest_opening'], // EZD-648: the guard's value
  'R3-115': ['sill_height_above_grade'],
  'R3-122': ['alarm_sensing'],
  'R3-124': ['alarm_interconnect'],
  'R3-125': ['alarm_power', 'alteration_level'],
  'R3-139': [
    'flood_zone',
    'base_flood_elevation',
    'lowest_floor_elevation',
    'renovation_cost',
    'assessed_value',
  ],
  'R3-140': ['equipment_elevation', 'base_flood_elevation'],
  'R3-141': ['floor_elevation', 'base_flood_elevation'],
  'R3-142': ['base_flood_elevation', 'design_flood_elevation', 'lowest_floor_elevation'],
  'R3-143': ['floor_elevation', 'design_flood_elevation', 'flood_vent_count', 'flood_vent_area'],
  'R3-144': ['flood_zone', 'lowest_member_elevation'],
  'R3-147': NOT_DRAWN, // energy storage system
  'R3-148': NOT_DRAWN, // energy storage system
  'R3-150': ['distance_to_saltwater'],

  // Florida Existing Building.
  'EB-003': ['renovation_cost', 'assessed_value', 'flood_zone'],
  'EB-010': ['flood_zone', 'renovation_cost', 'assessed_value'],
  'EB-012': ['alarm_power'],
  'EB-016': ['gallons_per_flush'],
  'EB-023': ['flood_zone', 'renovation_cost', 'assessed_value'],
  'EB-025': ['sill_height_above_grade', 'replacement_in_existing_opening'],
  'EB-026': ['replacement_in_existing_opening', 'old_window_type', 'window_type'],
  'EB-031': ['required_design_pressure', 'design_pressure_rating', 'product_approval'],
  'EB-032': [
    'year_built',
    'wind_borne_debris',
    'glazed_area',
    'replacement_in_existing_opening',
    'glazing_replaced_prior_12_months',
  ],
  'EB-033': ['county', 'year_built', 'glazed_area'],
  'EB-039': ['existing_guard_sound', 'drop_height'], // EZD-648: the guard's values
  'EB-041': ['existing_handrail_sound'], // EZD-646: the stair's value
  'EB-042': ['existing_guard_sound'], // EZD-648: the guard's value
  'EB-060': ['net_clear_opening'],

  // Florida Residential, construction chapters.
  'RC-001': ['county', 'hvhz'],
  'RC-016': ['wall_layers', 'stud_spacing'],
  'RC-025': ['framing_material', 'stud_gauge'],
  'RC-026': ['masonry_wall', 'recess_depth', 'recess_width'],
  'RC-030': ['glass_block_unit'], // EZD-652: the glass block wall's or window's values
  'RC-032': ['glass_block_unit', 'glass_block_design_pressure'], // EZD-652: the glass block window's values
  'RC-036': [
    'vult',
    'exposure_category',
    'mean_roof_height',
    'wall_zone',
    'design_pressure_rating',
  ],
  'RC-037': ['product_approval'],
  'RC-038': ['max_approved_size'],
  'RC-040': ['garage_door_design_pressure', 'garage_door_product_approval'], // EZD-650: the garage door's values
  'RC-042': ['wind_borne_debris'],
  'RC-054': ['stud_spacing', 'ceiling_framing_spacing'],
  'RC-056': ['ceiling_finish', 'ceiling_framing_spacing'],
  'RC-057': ['room_above_garage'],
  'RC-065': ['paneling_thickness', 'stud_spacing'],
  'RC-075': ['attic_area', 'attic_vent_area_existing', 'attic_vent_area_new'],
  'RC-079': ['attic_present'],
  // EZD-654: the fireplace's own values.
  'RC-084': ['fireplace_firebox'],
  'RC-087': ['fireplace_hearth_thickness'],
  'RC-088': ['fireplace_extension_thickness'],
  'RC-089': ['fireplace_hearth_extension'],
  'RC-092': ['fireplace_nearest_trim'],
  'RC-093': ['fireplace_mantel'],
  'RC-100': ['fireplace_manufacturer_model'],

  // Florida Energy Conservation.
  'EN-001': ['renovation_cost', 'assessed_value', 'adds_conditioned_space'],
  'EN-002': ['renovation_cost', 'assessed_value'],
  'EN-006': ['nfrc_u_factor', 'nfrc_shgc'],
  'EN-007': ['climate_zone', 'county', 'insulation_r_value'],
  'EN-008': ['reduced_insulation_area'],
  'EN-015': ['air_infiltration_rate'],
  'EN-016': ['ic_rated', 'airtight'],
  'EN-021': ['duct_location', 'duct_r_value'],
  // EZD-623 (assumptions EZD-623 Settled "Duct triggers"): the typed length of each New run (./fields/fbc-energy.ts).
  'EN-023': ['duct_location', 'duct_leakage_test', 'duct_length'],
  'EN-024': ['duct_location', 'duct_length'],
  'EN-026': ['equipment_location', 'distance_to_access', 'energy_compliance_path'],
  'EN-032': ['water_heater_type', 'water_heater_capacity', 'water_heater_uef'],
  'EN-034': ['fan_cfm', 'fan_watts', 'whole_house_ventilation'],
  'EN-037': ['cooling_load', 'heating_load', 'equipment_model', 'equipment_capacity'],
  'EN-038': ['cooling_load', 'latent_load', 'equipment_capacity'],
  'EN-039': ['heating_load', 'cooling_load', 'equipment_capacity'],
  'EN-041': ['efficacy', 'lamp_type'],
  'EN-045': ['historic_designation'],
  'EN-047': ['ahri_number'],
  'EN-049': ['duct_r_value'],
  'EN-051': ['county', 'climate_zone', 'heating_type'],
  'EN-056': ['nfrc_u_factor', 'climate_zone'],
  'EN-057': ['nfrc_shgc'],
  'EN-058': ['skylight_u_factor', 'skylight_shgc'], // EZD-649: the skylight's values

  // Florida Residential, mechanical.
  'M-001': ['flood_zone', 'design_flood_elevation', 'equipment_elevation'],
  'M-008': ['equipment_location', 'distance_to_access'],
  'M-009': ['equipment_location'],
  'M-016': ['ignition_height', 'fvir'],
  'M-017': ['impact_protection'],
  'M-044': ['exhaust_termination'],
  'M-045': ['dryer_type'],
  'M-046': ['exhaust_termination'],
  'M-050': ['dryer_duct_in_wall'],
  'M-053': ['exhaust_duct_length', 'exhaust_elbows'],
  'M-058': ['makeup_air_area'],
  'M-059': ['hood_type', 'exhaust_termination'],
  'M-061': ['hood_cfm'],
  'M-062': ['hood_cfm', 'natural_draft_appliance_inside'],
  'M-066': [
    'fan_cfm',
    'exhaust_duct_diameter',
    'exhaust_duct_type',
    'exhaust_duct_length',
    'exhaust_elbows',
  ],
  'M-067': ['exhaust_termination', 'termination_to_lot_line'],
  'M-068': ['exhaust_termination'],
  'M-070': ['fan_cfm', 'ventilation_control', 'whole_house_ventilation'],
  'M-086': ['natural_draft'],
  'M-098': ['vent_terminal_location', 'hvac_vent_terminal'], // EZD-657: an oil or solid-fuel appliance's own vent terminal
  'M-101': ['household_listed'],
  'M-106': ['fuel', 'direct_vent'],

  // Florida Residential, fuel gas.
  'G-003': ['flood_zone', 'design_flood_elevation', 'equipment_elevation'],
  'G-006': ['direct_vent', 'natural_draft', 'input_btuh'],
  'G-007': ['hvac_input_btuh'], // EZD-656: the unvented gas heater's own input
  'G-008': ['door_self_closing', 'door_construction', 'combustion_air_outdoors'],
  'G-009': ['combustion_opening_area', 'combustion_opening_to'],
  'G-013': ['input_btuh'],
  'G-014': ['input_btuh', 'combustion_opening_area'],
  'G-015': ['input_btuh', 'combustion_opening_area', 'combustion_duct_direction'],
  'G-016': ['input_btuh', 'combustion_opening_area'],
  'G-021': ['ignition_height', 'fvir'],
  'G-022': ['impact_protection', 'ignition_height'],
  'G-024': ['listed_clearances'],
  'G-029': ['gas_piping'],
  'G-063': ['vent_terminal_location'],
  // EZD-656: on a gas furnace or heater, its own vent terminal and input.
  'G-067': ['vent_terminal_location', 'input_btuh', 'direct_vent', 'hvac_vent_terminal', 'hvac_input_btuh', 'hvac_direct_vent'],
  'G-078': ['makeup_air_area'],
  'G-081': ['exhaust_duct_length', 'exhaust_elbows'],
  'G-087': ['hvac_input_btuh'], // EZD-656: the unvented gas heaters' own input
  'G-088': ['household_listed'],

  // Florida Residential, plumbing.
  'P-011': ['flood_zone', 'design_flood_elevation', 'floor_elevation'],
  'P-023': ['trap_connection'],
  'P-031': ['standpipe_height', 'trap_weir_height'],
  'P-032': ['standpipe_height', 'pan_outlet_distance'],
  'P-037': ['backer_type'],
  'P-039': ['shower_drain_size', 'shower_total_gpm'],
  'P-041': ['shower_valve', 'head_gpm'],
  'P-046': ['waterproofing'],
  'P-052': ['gallons_per_flush'],
  'P-055': ['toilet_mounting'],
  'P-058': ['tub_filler_limiter'],
  'P-067': ['jetted_tub', 'pump_access_size', 'pump_access_distance'],
  'P-071': NOT_DRAWN, // bidet
  'P-075': ['macerating', 'macerating_discharge_size'],
  'P-079': ['service_clearance'],
  'P-081': ['equipment_location', 'drain_pan'],
  'P-084': ['fuel', 'water_heater_type', 'fvir', 'platform_height'],
  'P-101': ['faucet_gpm'],
  'P-102': ['head_gpm'],
  'P-103': ['faucet_gpm'],
  'P-104': ['gallons_per_flush'],
  'P-105': ['static_water_pressure'],
  'P-106': ['closed_water_system'],
  'P-114': ['hot_water_run_length'],
  'P-116': ['water_pipe_material'],
  'P-122': ['fire_sprinklers'],
  'P-136': NOT_DRAWN, // drain piping and cleanouts
  'P-139': ['drain_run_length', 'available_fall'],
  'P-140': ['branch_size'],
  'P-141': ['building_drain_size', 'building_drain_slope'],
  'P-150': NOT_DRAWN, // plumbing vent terminal
  'P-152': ['trap_to_vent_distance', 'trap_size'],
  'P-164': ['vent_method'],
  'P-174': ['trap_size', 'shower_total_gpm'],

  // NEC, wiring and protection.
  'NE2-003': ['listed_hvac'],
  'NE2-005': ['sunroom_category'],
  'NE2-011': ['surface_type'],
  'NE2-012': ['gfci_location'],
  'NE2-014': ['available_fault_current', 'short_circuit_rating'],
  'NE2-023': ['equipment_location'],
  'NE2-032': ['location_class', 'enclosure_type'],
  'NE2-037': ['shared_neutral', 'handle_tie'],
  'NE2-041': ['two_circuits'],
  'NE2-042': ['gfci_location'],
  'NE2-056': ['location_class'],
  'NE2-061': ['listed_hvac'],
  'NE2-067': ['circuit_protection'],
  'NE2-069': ['circuit_extended', 'extension_length'],
  'NE2-078': ['receptacle_config', 'receptacle_amps'],
  'NE2-079': ['nameplate_amps'],
  'NE2-085': ['nameplate_amps'],
  'NE2-086': ['nameplate_amps'],
  'NE2-118': ['battery_control'],
  'NE2-121': ['control_type'],
  'NE2-125': ['dimmer_type'],
  'NE2-129': ['feeder_conductors', 'neutral_isolated'],
  'NE2-131': ['spd', 'spd_ka'],
  'NE2-133': ['nameplate_amps', 'nameplate_watts'],
  'NE2-137': ['separate_building', 'building_disconnect'],
  'NE2-142': ['feeder_supplied', 'emergency_disconnect'],
  'NE2-143': ['spd'],
  'NE2-150': ['spd', 'spd_ka'],
  'NE2-151': ['service_entry_distance'],
  'NE2-154': ['service_disconnects'],
  'NE2-159': ['emergency_disconnect'],

  // NEC, wiring methods and materials.
  'NE3-005': ['shared_neutral'],
  'NE3-007': ['top_handle_height'],
  'NE3-016': ['panel_role', 'neutral_isolated'],
  'NE3-018': ['separate_building'],
  'NE3-027': ['water_pipe_material'],
  'NE3-034': ['existing_three_wire'],
  'NE3-041': ['framing_material'],
  'NE3-047': ['act_grid'],
  'NE3-056': ['runs_through_attic', 'design_ambient_temp'],
  'NE3-057': ['bundled_conductors'],
  'NE3-059': ['location_class'],
  'NE3-066': ['location_class'],
  'NE3-067': ['box_volume', 'box_conductors', 'box_devices', 'box_clamps'],
  'NE3-069': ['box_conductors'],
  'NE3-070': ['box_clamps'],
  'NE3-071': ['box_devices'],
  'NE3-072': ['box_grounds'],
  'NE3-074': ['finish_at_device', 'added_finish_thickness'],
  'NE3-080': ['luminaire_weight'],
  'NE3-086': ['abandoned_box'],
  'NE3-090': ['wiring_method', 'masonry_wall'],
  'NE3-094': ['attic_access_type'],
  'NE3-118': ['location_class'],
  'NE3-127': ['switched_load_amps', 'switch_rating'],
  'NE3-129': ['dimmer_type'],
  'NE3-133': ['wire_material', 'year_built'],
  'NE3-137': ['equipment_ground', 'year_built'],
  'NE3-144': ['listed_popup'],
  'NE3-145': ['listed_work_surface'],
  'NE3-148': ['listed_bench_assembly'],
  'NE3-162': ['back_fed'],
  'NE3-164': ['panel_role'],
  'NE3-170': ['luminaire_rating'],
  'NE3-172': ['luminaire_rating'],
  'NE3-175': ['luminaire_type', 'lamp_type'],
  'NE3-180': ['luminaire_weight'],
  'NE3-181': ['act_grid'],
  'NE3-188': ['ic_rated'],
  'NE3-189': ['ic_rated'],
  'NE3-193': NOT_DRAWN, // lighting track

  // NEC, equipment.
  'NE4-012': ['gfci_location'],
  'NE4-014': ['nameplate_amps', 'nameplate_watts'],
  'NE4-015': ['nameplate_amps'],
  'NE4-016': ['max_breaker'],
  'NE4-018': ['nameplate_amps'],
  'NE4-021': ['nameplate_watts', 'nameplate_volts'],
  'NE4-022': NOT_DRAWN, // central vacuum
  'NE4-024': ['cord_connected'],
  'NE4-026': NOT_DRAWN, // trash compactor
  'NE4-029': ['fan_rated_box'],
  'NE4-037': ['disconnect_method'],
  'NE4-038': ['disconnect_method'],
  'NE4-039': ['accessible'],
  'NE4-043': ['nameplate_amps', 'nameplate_watts'],
  'NE4-045': NOT_DRAWN, // fixed electric space heater
  'NE4-047': NOT_DRAWN, // fixed electric space heater
  'NE4-048': ['disconnect_method'],
  'NE4-057': NOT_DRAWN, // hard-wired motors (attic fan, pumps)
  'NE4-061': ['mca', 'mocp'],
  'NE4-070': NOT_DRAWN, // room air conditioner
  'NE4-076': ['generator_kw', 'generator_transfer'], // EZD-658: the standby generator's own kW and transfer
  'NE4-085': NOT_DRAWN, // energy storage system
  // EZD-672: the EV charger's own fields ("EVSE output amperes (or adjusted setting)", "EVSE setting / EMS present",
  // "EVSE connection type and receptacle rating").
  'NE4-088': ['ev_output_amps'],
  'NE4-089': ['ev_load_management'],
  'NE4-091': ['ev_connection', 'ev_receptacle_rating'],
  'NE4-110': ['spa_integral_gfci'], // EZD-660: the spa's own Listed integral GFCI
  'NE4-121': ['alarm_power'],
};

// EZD-611b (assumptions EZD-611b Settled row 2): an Automatic rule whose catalog needs column is empty but whose value
// the model does not hold yet reads these fields; until one is filled it reports cannot-check naming it.
// EZD-2061: the code rule tickets' own reads (./fields/<slot>.ts) join these; a rule id given twice throws.
export const AUTOMATIC_RULE_READS: Readonly<Record<string, readonly string[]>> = withSlotReads({
  'R3-022': ['attic_present', 'ceiling_board'],
  'R3-037': ['glazed_area'],
  'R3-038': ['openable_area', 'whole_house_ventilation', 'hood_type'],
  'R3-039': ['glazed_area', 'openable_area'],
  'R3-040': ['glazed_area', 'openable_area'],
  // EZD-611c (Settled row 2): hot or cold supply, door glazing and its type.
  'R3-060': ['water_supply'],
  'R3-066': ['glazed_area', 'glazing_type'],
  'R3-067': ['glazed_area', 'glazing_type'],
  'R3-068': ['glazed_area', 'glazing_type'],
  'R3-070': ['glazing_type'],
});

const FIELD_BY_KEY: ReadonlyMap<string, CodeField> = new Map(CODE_FIELDS.map((f) => [f.key, f]));

export function codeField(key: string): CodeField | undefined {
  return FIELD_BY_KEY.get(key);
}

/** The fields a rule needs; [] for a rule with no needs value or one whose object is not drawn yet. */
export function fieldsForRule(ruleId: string): CodeField[] {
  const keys = RULE_NEEDS[ruleId] ?? AUTOMATIC_RULE_READS[ruleId];
  if (keys === undefined || keys === NOT_DRAWN) return [];
  return keys.map((k) => FIELD_BY_KEY.get(k)).filter((f): f is CodeField => f !== undefined);
}

export const isObjectPlace = (place: CodeFieldPlace): place is readonly CodeFieldTarget[] =>
  Array.isArray(place);

// EZD-3120 (vault/build/assumptions/EZD-3120.md): a cabinet box carries no kind; its box type (base, sink_base, tall
// ...) stands for it, so a field target may name cabinet box types as it names device kinds. A hosted object (a wall
// device, a hosted box) is matched by its type and kind alone; its host is not read.
function kindOf(object: ModelObject): string | null {
  const a = (object.data as { attributes?: unknown }).attributes;
  if (typeof a !== 'object' || a === null) return null;
  const kind = object.type === 'cabinet_box' ? (a as { boxType?: unknown }).boxType : (a as { kind?: unknown }).kind;
  return typeof kind === 'string' ? kind : null;
}

export function targetMatches(target: CodeFieldTarget, object: ModelObject): boolean {
  if (target.type !== object.type) return false;
  if (target.kinds === undefined) return true;
  const kind = kindOf(object);
  return kind !== null && target.kinds.includes(kind);
}

const USED_KEYS: ReadonlySet<string> = new Set([
  ...Object.values(RULE_NEEDS).flatMap((v) => (v === NOT_DRAWN ? [] : v)),
  ...Object.values(AUTOMATIC_RULE_READS).flat(),
]);

/**
 * The per-object fields the inspector's Code section shows for one object, in registry order: only fields some rule
 * asks about on this object's type and kind. An object no rule asks about gets none, so it shows no Code section.
 */
export function objectCodeFields(object: ModelObject): CodeField[] {
  const garage = isGarageDoor(object);
  return CODE_FIELDS.filter(
    (f) =>
      isObjectPlace(f.place) &&
      USED_KEYS.has(f.key) &&
      (!garage || GARAGE_DOOR_SHARED.has(f.key)) &&
      f.place.some((t) => targetMatches(t, object)),
  );
}

// EZD-650 (vault/build/assumptions/EZD-650.md): a garage door's glazing, design pressure and product approval are its
// own values (its inspector's Code fields), and no window or door rule runs on it, so of the opening's Code fields it
// gets only the two the wind rules it is widened to read (R3-002, EB-031).
const GARAGE_DOOR_SHARED: ReadonlySet<string> = new Set(['wall_zone', 'required_design_pressure']);
const isGarageDoor = (o: ModelObject) => o.type === 'opening' && kindOf(o) === 'garage_door';
