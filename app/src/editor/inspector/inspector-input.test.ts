// EZD-213b I1-I4, K1 (vault/plans/EZD-213b.md section 4; AC-EZD-213-1, -7, -17 to -19, -21, -23). Expected values: the
// plan's rows and their cited sources (04 Measurement entry; Q-0640 rows 5-4, 5-5; Q-0630 row 20; 09k Thickness;
// Decided "D-Parse", "D-Refusal text", "D-commitInspectorEdits"; sections 3 and 6 for the messages), never the code.
// ASCII only: the middle dot and the multiplication sign are written as escapes (L-042). No browser, no live service.
import { describe, expect, it } from 'vitest';
import type { WallData, OpeningData } from '@ezdraft/geometry';
import { en } from '../../server/messages/catalogs/en';
import { es } from '../../server/messages/catalogs/es';
import { createModelStore } from '../model/model-store';
import type { Objects } from '../model/patches';
import {
  commitInspectorEdits,
  layerEdit,
  layerMaterialEdit,
  lengthEdit,
  refusalMessage,
  roughOpeningEdit,
} from './inspector-input';
import type { InspectorEdit, InspectorEditReason } from './inspector-edits';
import { F1, houseObjects, idSeq, uid } from './test-utils/fixtures';

const REFUSED = 'office.length.refused';
const ones = '1'.repeat(33);
const manyOnes = '1'.repeat(66);

const wallOf = (objects: Objects, id: string): WallData =>
  objects.get(id)!.data as unknown as WallData;
const openingOf = (objects: Objects, id: string): OpeningData =>
  objects.get(id)!.data as unknown as OpeningData;

const commit = (
  store: ReturnType<typeof createModelStore>,
  ids: string[],
  edits: InspectorEdit[],
) => commitInspectorEdits({ store, ids, newId: idSeq(900) }, edits);

describe('EZD-213b inspector input', () => {
  it('EZD-213b I1 typed text becomes an edit', () => {
    expect(lengthEdit('wallLength', `12' 6"`)).toEqual({
      ok: true,
      edit: { field: 'wallLength', inches: 150 },
    });
    expect(lengthEdit('wallLength', '150"')).toEqual({
      ok: true,
      edit: { field: 'wallLength', inches: 150 },
    });
    expect(lengthEdit('wallLength', '0')).toEqual({
      ok: true,
      edit: { field: 'wallLength', inches: 0 },
    });
    for (const text of ['', '12 ft', ones]) {
      expect(lengthEdit('wallLength', text), text).toEqual({ ok: false, messageKey: REFUSED });
    }

    for (const text of ['34 1/2 x 82 1/2', '34 1/2" \u00d7 82 1/2"']) {
      expect(roughOpeningEdit(text), text).toEqual({
        ok: true,
        edit: { field: 'roughOpening', width: 34.5, height: 82.5 },
      });
    }
    for (const text of ['34 1/2', '34 by 82', '', manyOnes]) {
      expect(roughOpeningEdit(text), text).toEqual({ ok: false, messageKey: REFUSED });
    }

    expect(layerEdit(0, 'drywall', '5/8"')).toEqual({
      ok: true,
      edit: { field: 'wallLayer', index: 0, layer: { material: 'drywall', thickness: 0.625 } },
    });
    for (const text of ['', 'half', ones]) {
      expect(layerEdit(0, 'stud', text), text).toEqual({ ok: false, messageKey: REFUSED });
    }
  });

  it('EZD-213b I2 refusal text', () => {
    const expected: Record<InspectorEditReason, string> = {
      zero_length: 'office.tools.gap.zero_length',
      too_long: 'office.tools.gap.too_long',
      join_lost: 'office.tools.gap.join_lost',
      stud_not_positive: 'office.inspector.error.stud_zero',
      no_stud: 'office.inspector.error.no_stud',
      only_stud: 'office.inspector.error.only_stud',
      not_positive: 'office.inspector.error.zero',
      past_corner: 'office.inspector.error.past_corner',
      overlap: 'office.inspector.error.overlap',
      not_on_wall: 'office.inspector.error.not_on_wall',
      invalid_input: 'office.length.refused',
      not_found: 'error.invalid_input',
      not_applicable: 'error.invalid_input',
      not_shared: 'error.invalid_input',
      negative: 'error.invalid_input',
      not_door: 'error.invalid_input',
      not_window: 'error.invalid_input',
      not_shutter: 'error.invalid_input',
    };
    const reasons = Object.keys(expected) as InspectorEditReason[];
    expect(reasons).toHaveLength(18);
    for (const reason of reasons) {
      expect(refusalMessage('wallHeight', reason), reason).toBe(expected[reason]);
    }
    expect(refusalMessage('wallLayer', 'not_positive')).toBe('office.inspector.error.layer_zero');
  });

  it('EZD-213b I3 one commit is one undo step', () => {
    const a = createModelStore({ objects: houseObjects() });
    expect(commit(a, [uid(1), uid(5)], [{ field: 'wallThickness', inches: 6.5 }]).ok).toBe(true);
    expect(a.getState().past).toHaveLength(1);
    for (const id of [uid(1), uid(5)]) {
      const w = wallOf(a.getState().objects, id);
      expect(w.attributes.thickness, id).toBeCloseTo(6.5, 9);
      const stud = w.attributes.layers.find((l) => l.material === 'stud');
      expect(stud!.thickness, id).toBeCloseTo(5.5, 9);
    }

    const b = createModelStore({ objects: houseObjects() });
    expect(commit(b, [uid(5)], [{ field: 'wallThickness', inches: 1 }])).toEqual({
      ok: false,
      messageKey: 'office.inspector.error.stud_zero',
    });
    expect(b.getState().past).toHaveLength(0);

    const c = createModelStore({ objects: houseObjects() });
    const cr = commit(
      c,
      [uid(30)],
      [
        { field: 'swing', value: 'right' },
        { field: 'hand', value: 'right' },
      ],
    );
    expect(cr.ok).toBe(true);
    expect(c.getState().past).toHaveLength(1);
    expect(openingOf(c.getState().objects, uid(30)).attributes.swing).toBe('right');
    expect(openingOf(c.getState().objects, uid(30)).attributes.hand).toBe('right');

    const d = createModelStore({ objects: houseObjects() });
    expect(
      commit(
        d,
        [uid(30)],
        [
          { field: 'swing', value: 'right' },
          { field: 'offsetLeft', inches: 36 },
        ],
      ),
    ).toEqual({ ok: false, messageKey: 'office.inspector.error.past_corner' });
    expect(d.getState().past).toHaveLength(0);
    expect(openingOf(d.getState().objects, uid(30)).attributes.swing).toBe('left');

    const e = createModelStore({ objects: houseObjects() });
    expect(commit(e, [uid(5)], [{ field: 'wallThickness', inches: 4.5 }])).toEqual({
      ok: true,
      changed: 0,
    });
    expect(e.getState().past).toHaveLength(0);
  });

  it('EZD-213b I4 layer material', () => {
    const objects = houseObjects();
    const toStud = layerMaterialEdit(objects, F1, uid(5), 1, 'drywall');
    expect(toStud).toEqual({
      field: 'wallLayer',
      index: 1,
      layer: { material: 'drywall', thickness: 3.5 },
    });
    const a = createModelStore({ objects: houseObjects() });
    expect(commit(a, [uid(5)], [toStud!])).toEqual({
      ok: false,
      messageKey: 'office.inspector.error.only_stud',
    });

    const tile = layerMaterialEdit(objects, F1, uid(5), 0, 'tile_backer');
    const b = createModelStore({ objects: houseObjects() });
    expect(commit(b, [uid(5)], [tile!]).ok).toBe(true);
    const w = wallOf(b.getState().objects, uid(5));
    expect(w.attributes.layers[0]!.material).toBe('tile_backer');
    expect(w.attributes.layers[0]!.thickness).toBeCloseTo(0.5, 9);
    expect(w.attributes.thickness).toBeCloseTo(4.5, 9);

    expect(layerMaterialEdit(objects, F1, uid(5), 3, 'stud')).toBeNull();
    expect(layerMaterialEdit(objects, F1, uid(99), 0, 'stud')).toBeNull();
  });

  it('EZD-213b K1 inspector messages', () => {
    const P = 'office.inspector.';
    const expected: Record<string, string> = {
      empty: 'Select something on the plan to see its details here.',
      // EZD-218 (Q-0679 (b); plan section 6).
      room_in_rooms_tab: "Edit this room's details in the Rooms tab.",
      empty_hint: 'Shift-click or drag a box to select more than one.',
      empty_hint_touch: 'Tap Select more, or drag a box, to select more than one.',
      view_only: 'View only',
      'bulk_title.walls': '{count} walls selected',
      'bulk_title.objects': '{count} objects selected',
      'bulk_title.doors': '{count} doors selected',
      'bulk_title.windows': '{count} windows selected',
      bulk_subtitle: 'Changes apply to all {count}.',
      not_on_wall: 'Not on a wall',
      not_on_wall_hint: 'Drag it onto a wall, or delete it.',
      mixed: 'Mixed',
      'field.length': 'Length',
      'field.thickness': 'Thickness',
      'field.height': 'Height',
      'field.layers': 'Layers',
      'field.status': 'Status',
      'field.bearing': 'Bearing',
      'field.size': 'Size',
      'field.width': 'Width',
      'field.swing_hand': 'Swing and Hand',
      'field.offset': 'Offset from corner',
      'field.rough_opening': 'Rough opening',
      'field.impact': 'Impact rating',
      'field.sill': 'Sill height',
      'field.shutter_type': 'Shutter type',
      'field.total': 'Total',
      'field.edit_layers': 'Edit layers',
      status_read_only: 'Status, read only',
      bearing_mixed: 'Bearing, mixed',
      yes: 'Yes',
      no: 'No',
      'status.existing': 'Existing',
      'status.demo': 'Demo',
      'status.new': 'New',
      'material.drywall': 'Drywall',
      'material.stud': 'Stud',
      'material.tile_backer': 'Tile backer',
      'material.glass_block': 'Glass block',
      auto: 'Auto',
      'impact.not_rated': 'Not rated',
      'impact.impact_rated': 'Impact rated',
      'impact.shutter': 'Shutter',
      'shutter.accordion': 'Accordion',
      'shutter.roll_down': 'Roll-down',
      'shutter.storm_panel': 'Storm panel',
      'shutter.colonial': 'Colonial',
      'shutter.bahama': 'Bahama',
      shutter_none: 'Choose a type',
      'hinge.left': 'Hinge left',
      'hinge.right': 'Hinge right',
      'hinge.top': 'Hinge top',
      'hinge.bottom': 'Hinge bottom',
      // EZD-659: the pool and spa inspector (kinds/pool.tsx).
      'pool.kind': 'Type',
      'pool.kind.pool': 'Pool',
      'pool.kind.spa': 'Spa or hot tub',
      'pool.indoor': 'Indoor',
      'pool.self_contained': 'Self-contained listed unit',
      'pool.integral_gfci': 'Listed integral GFCI',
      // EZD-645: the stair inspector (kinds/StairPanel.tsx), vault/build/assumptions/EZD-645.md Settled wording.
      'stair.title': 'Stair',
      'stair.shape': 'Shape',
      'stair.shape.straight': 'Straight',
      'stair.shape.winder': 'Winder',
      'stair.shape.spiral': 'Spiral',
      'stair.width': 'Width',
      'stair.risers': 'Risers',
      'stair.risers_refused': 'Type a whole number of risers, 1 or more.',
      'stair.riser_height': 'Riser height',
      'stair.tread_depth': 'Tread depth',
      'stair.solid_risers': 'Solid risers',
      'stair.handrails': 'Handrails',
      'stair.handrails.none': 'None',
      'stair.handrails.one_side': 'One side',
      'stair.handrails.both_sides': 'Both sides',
      'stair.headroom': 'Headroom',
      'stair.top_landing': 'Top landing',
      'stair.bottom_landing': 'Bottom landing',
      'stair.location': 'Location',
      'stair.location.interior': 'Interior',
      'stair.location.exterior': 'Exterior',
      'stair.nosing_projection': 'Nosing projection',
      'stair.handrail_height': 'Handrail height',
      'stair.handrail_profile': 'Handrail profile',
      'stair.handrail_profile.type_1': 'Type I round',
      'stair.handrail_profile.type_1_non_round': 'Type I non-round',
      'stair.handrail_profile.type_2': 'Type II',
      'stair.handrail_profile.other': 'Not graspable',
      'stair.under_stair_enclosed': 'Space under stair enclosed',
      'stair.existing_handrail_sound': 'Existing handrail sound',
      // EZD-653: the fireplace inspector (FireplaceSection.tsx), vault/build/assumptions/EZD-653.md Settled wording.
      'fireplace.construction': 'Construction',
      'fireplace.construction.masonry': 'Masonry fireplace',
      'fireplace.construction.factory_built': 'Factory-built fireplace',
      'fireplace.construction.masonry_heater': 'Masonry heater',
      'fireplace.fuel': 'Fuel',
      'fireplace.fuel.wood': 'Wood',
      'fireplace.fuel.vented_gas': 'Vented gas',
      'fireplace.fuel.gas_logs': 'Gas logs',
      'fireplace.fuel.unvented_gas_logs': 'Unvented gas logs',
      'fireplace.opening_width': 'Opening width',
      'fireplace.opening_height': 'Opening height',
      'fireplace.hearth_front': 'Hearth extension front',
      'fireplace.hearth_sides': 'Hearth extension sides',
      'fireplace.chimney': 'Chimney',
      'fireplace.chimney.masonry': 'Masonry',
      'fireplace.chimney.factory_built': 'Factory-built',
      'fireplace.chimney.none': 'None',
      'fireplace.surround': 'Surround',
      'fireplace.surround.masonry_veneer': 'Masonry veneer',
      'fireplace.surround.tile': 'Tile',
      'fireplace.surround.other': 'Other',
      'fireplace.glass_doors': 'Glass doors',
      'fireplace.exterior_air': 'Exterior air',
      'fireplace.firebox_depth': 'Firebox depth',
      'fireplace.rumford': 'Rumford',
      'fireplace.hearth_thickness': 'Hearth thickness',
      'fireplace.extension_thickness': 'Extension thickness',
      'fireplace.firebox_floor_above': 'Firebox floor above extension',
      'fireplace.mantel_height': 'Mantel height',
      'fireplace.mantel_projection': 'Mantel projection',
      'fireplace.nearest_trim': 'Nearest combustible trim',
      'fireplace.manufacturer_model': 'Manufacturer and model',
      // EZD-647: the guard, ramp and loft inspectors (kinds/GuardPanel.tsx, RampPanel.tsx, LoftPanel.tsx),
      // vault/build/assumptions/EZD-647.md Settled wording.
      'guard.title': 'Guard',
      'guard.height': 'Height',
      'guard.infill': 'Infill',
      'guard.infill.balusters': 'Balusters',
      'guard.infill.cable': 'Cable',
      'guard.infill.glass': 'Glass',
      'guard.infill.solid': 'Solid',
      'guard.largest_opening': 'Largest opening',
      'guard.drop_height': 'Drop height',
      'guard.existing_sound': 'Existing guard sound',
      'ramp.title': 'Ramp',
      'ramp.width': 'Width',
      'ramp.rise': 'Rise',
      'ramp.run': 'Run',
      'ramp.serves_egress_door': 'Serves egress door',
      'ramp.handrails': 'Handrails',
      'ramp.handrail_height': 'Handrail height',
      'ramp.top_landing': 'Top landing',
      'ramp.bottom_landing': 'Bottom landing',
      'loft.title': 'Loft',
      'loft.room_below': 'Room below',
      'loft.clear_height_above': 'Clear height above',
      'loft.clear_height_below': 'Clear height below',
      'loft.access': 'Access',
      'loft.access.stair': 'Stair',
      'loft.access.ladder': 'Ladder',
      'loft.access.alternating_tread': 'Alternating tread',
      'loft.sleeping_loft': 'Sleeping loft',
      // EZD-649 (vault/build/assumptions/EZD-649.md Settled wording; Open wording "Depth").
      'skylight.width': 'Width',
      'skylight.depth': 'Depth',
      'skylight.glazing': 'Glazing',
      'skylight.glazing.laminated': 'Laminated',
      'skylight.glazing.fully_tempered': 'Fully tempered',
      'skylight.glazing.heat_strengthened': 'Heat-strengthened',
      'skylight.glazing.wired': 'Wired',
      'skylight.glazing.approved_plastic': 'Approved plastic',
      'skylight.product_approval': 'Product approval',
      'skylight.roof_slope': 'Roof slope (in 12)',
      'skylight.curb_height': 'Curb height',
      'skylight.u_factor': 'U-factor',
      'skylight.shgc': 'SHGC',
      'skylight.height_above_floor': 'Height above floor',
      // EZD-650 (Settled wording "Code: Glazed, Design pressure, Product approval number, Automatic opener").
      'garage_door.glazed': 'Glazed',
      'garage_door.design_pressure': 'Design pressure',
      'garage_door.product_approval': 'Product approval number',
      'garage_door.opener': 'Automatic opener',
      // EZD-668: the disconnect inspector (kinds/DevicePanel.tsx), vault/build/assumptions/EZD-668.md Settled wording
      // "inspector Serves, Lockable" and its Open wording row; a served fixture reads as its Fixtures panel name.
      'disconnect.serves': 'Serves',
      'disconnect.serves_none': 'Nothing',
      'disconnect.choose': 'Choose',
      'disconnect.cancel': 'Cancel',
      'disconnect.clear': 'Clear',
      'disconnect.choose_electrical': 'Open the electrical plan to choose',
      // EZD-671: the EV charger joins the pick.
      'disconnect.pick_hint': 'Click an air handler, condenser, fixture or EV charger',
      'disconnect.lockable': 'Lockable',
      'disconnect.served.air_handler': 'Air handler',
      'disconnect.served.condenser': 'Condenser',
      'disconnect.served.toilet': 'Toilet',
      'disconnect.served.lavatory': 'Lavatory',
      'disconnect.served.tub': 'Tub',
      'disconnect.served.shower_prefab': 'Shower (prefab)',
      'disconnect.served.sink': 'Sink',
      'disconnect.served.cooktop': 'Cooktop',
      'disconnect.served.range': 'Range',
      'disconnect.served.hood': 'Hood',
      'disconnect.served.refrigerator': 'Refrigerator',
      'disconnect.served.dishwasher': 'Dishwasher',
      'disconnect.served.disposal': 'Disposal',
      'disconnect.served.washer': 'Washer',
      'disconnect.served.dryer': 'Dryer',
      'disconnect.served.water_heater': 'Water heater',
      'disconnect.served.shower_head': 'Shower head',
      'disconnect.served.shower_handle': 'Shower handle',
      'disconnect.served.floor_drain': 'Floor drain',
      'disconnect.served.microwave': 'Microwave',
      'disconnect.served.wall_oven': 'Wall oven',
      // EZD-671: the EV charger inspector (kinds/DevicePanel.tsx), vault/build/assumptions/EZD-671.md Settled wording row
      // and its Open wording row.
      'disconnect.served.ev_charger': 'EV charger',
      'ev_charger.connection': 'Connection',
      'ev_charger.connection.hardwired': 'Hard-wired',
      'ev_charger.connection.receptacle': 'Receptacle',
      'ev_charger.receptacle': 'Receptacle',
      'ev_charger.receptacle.125v_15a': '125 V 15 A',
      'ev_charger.receptacle.125v_20a': '125 V 20 A',
      'ev_charger.receptacle.250v_30a': '250 V 30 A',
      'ev_charger.receptacle.250v_50a': '250 V 50 A',
      'ev_charger.receptacle.other': 'Other',
      'ev_charger.in_use_cover': 'In-use cover',
      'ev_charger.volts': 'Volts',
      'ev_charger.volts.120': '120 V',
      'ev_charger.volts.240': '240 V',
      'ev_charger.output_amps': 'Output amps',
      'ev_charger.load_management': 'Load management',
      'ev_charger.load_management.none': 'None',
      'ev_charger.load_management.ems': 'Energy management system',
      'ev_charger.load_management.adjustable_setting': 'Adjustable setting',
      'ev_charger.holster_height': 'Holster height',
      'ev_charger.amps_refused': 'Type a number of amps above 0',
      'ev_charger.edit_failed': 'The EV charger could not be changed',
      // EZD-652 (Settled wording "window infill Glass block; Code: Unit type (Standard, Thin hollow, Thin solid), Unit
      // thickness, Design wind pressure"; Infill and None: Open wording row).
      'glass_block.infill': 'Infill',
      'glass_block.none': 'None',
      'glass_block.unit_type': 'Unit type',
      'glass_block.unit.standard': 'Standard',
      'glass_block.unit.thin': 'Thin hollow',
      'glass_block.unit.solid_thin': 'Thin solid',
      'glass_block.unit_thickness': 'Unit thickness',
      'glass_block.design_pressure': 'Design wind pressure',
      // EZD-661 (Settled wording "Floor drain; Code: Outlet size, Removable strainer, Trap seal protection (Trap primer,
      // Barrier device, None)").
      'floor_drain.outlet_size': 'Outlet size',
      'floor_drain.removable_strainer': 'Removable strainer',
      'floor_drain.trap_seal': 'Trap seal protection',
      'floor_drain.trap_seal.trap_primer': 'Trap primer',
      'floor_drain.trap_seal.barrier_device': 'Barrier device',
      'floor_drain.trap_seal.none': 'None',
      // EZD-666 (Settled wording "inspector Mount (Over the range, Countertop, Built-in, Drawer), Connection (Hard-wired,
      // Cord and plug)").
      'appliance.width': 'Width',
      'appliance.depth': 'Depth',
      'appliance.mount': 'Mount',
      'appliance.mount.over_range': 'Over the range',
      'appliance.mount.countertop': 'Countertop',
      'appliance.mount.built_in': 'Built-in',
      'appliance.mount.drawer': 'Drawer',
      'appliance.connection': 'Connection',
      'appliance.connection.hardwired': 'Hard-wired',
      'appliance.connection.cord': 'Cord and plug',
      // EZD-655 (vault/build/assumptions/EZD-655.md): the fuel-burning appliance inspector.
      'fuel.width': 'Width',
      'fuel.depth': 'Depth',
      'fuel.fuel': 'Fuel',
      'fuel.fuel.natural_gas': 'Natural gas',
      'fuel.fuel.lp': 'LP gas',
      'fuel.fuel.oil': 'Oil',
      'fuel.fuel.wood': 'Wood',
      'fuel.fuel.pellet': 'Pellet',
      'fuel.fuel.electric': 'Electric',
      'fuel.fuel.diesel': 'Diesel',
      'fuel.input': 'Input (Btu/h)',
      'fuel.condensing': 'Condensing',
      'fuel.outdoor': 'Outdoor',
      'fuel.kw': 'Generator kW',
      'fuel.transfer': 'Transfer',
      'fuel.transfer.manual': 'Manual',
      'fuel.transfer.automatic': 'Automatic',
      'fuel.vent': 'Vent terminal',
      'fuel.vent.none': 'Not placed',
      'fuel.vent.placed': 'On an exterior wall',
      'fuel.vent.place': 'Place on exterior wall',
      'fuel.vent.remove': 'Remove',
      'fuel.vent.no_wall': 'No exterior wall on this floor.',
      'fuel.number_invalid': 'Enter a number above 0.',
      'fuel.kind.gas_furnace': 'Gas furnace',
      'fuel.kind.oil_furnace': 'Oil furnace',
      'fuel.kind.boiler': 'Boiler',
      'fuel.kind.gas_wall_furnace': 'Gas wall furnace',
      'fuel.kind.oil_wall_furnace': 'Oil wall furnace',
      'fuel.kind.unvented_gas_heater': 'Unvented gas heater',
      'fuel.kind.gas_unit_heater': 'Gas unit heater',
      'fuel.kind.infrared_heater': 'Infrared heater',
      'fuel.kind.solid_fuel_stove': 'Wood or pellet stove',
      'fuel.kind.fireplace_stove': 'Fireplace stove',
      'fuel.kind.sauna_heater': 'Sauna heater',
      'fuel.kind.generator': 'Standby generator',
      // EZD-662: the valve inspector (kinds/valve.tsx).
      'valve.kind': 'Type',
      'valve.kind.rpz': 'Backflow preventer, RPZ',
      'valve.kind.double_check': 'Backflow preventer, double check',
      'valve.kind.pvb': 'Backflow preventer, pressure vacuum breaker',
      'valve.kind.avb': 'Backflow preventer, atmospheric vacuum breaker',
      'valve.kind.mixing': 'Mixing valve',
      'valve.kind.gas_regulator': 'Gas pressure regulator',
      'valve.kind.backwater': 'Backwater valve',
      'valve.kind.aav': 'Air admittance valve',
      'valve.serves': 'Serves',
      'valve.serves.potable': 'Potable',
      'valve.serves.irrigation': 'Irrigation',
      // EZD-3125: the Material section (MaterialSection.tsx), vault/build/assumptions/EZD-3125.md wording.
      'selections.section': 'Material',
      'selections.slot.floor': 'Floor',
      'selections.slot.ceiling': 'Ceiling',
      'selections.slot.trim_base': 'Base trim',
      'selections.slot.trim_casing': 'Casing',
      'selections.slot.trim_crown': 'Crown',
      'selections.slot.soffit_face': 'Soffit face',
      'selections.slot.tray_face': 'Tray face',
      'selections.slot.box': 'Box',
      'selections.slot.fronts': 'Fronts',
      'selections.slot.end_panels': 'End panels',
      'selections.slot.hardware': 'Hardware',
      'selections.slot.counter': 'Counter',
      'selections.slot.body': 'Body',
      'selections.face.left': 'Left face',
      'selections.face.right': 'Right face',
      'selections.band': '{face}, band {n}',
      'selections.backsplash': '{face}, backsplash',
      'selections.area': '{face}, tile area {n}',
      'selections.kind.color': 'Color',
      'selections.kind.product_image': 'Product image',
      'selections.kind.tile_plank': 'Tile or plank',
      'selections.kind.stone_slab': 'Stone or slab',
      'selections.neutral': 'Neutral (no selection)',
      // EZD-3135b: a slot the client approved.
      'selections.approved': 'Approved {date}',
      'selections.choose': 'Choose a selection',
      'selections.picker_label': '{slot} selection',
      'selections.clear': 'Clear',
      'selections.group.project': 'This project',
      'selections.group.company': 'Company catalog',
      'selections.save_to_catalog': 'Save to company catalog',
      'selections.saved_to_catalog': 'Saved to company catalog.',
      'selections.save_failed': "That selection couldn't be saved to the company catalog.",
      'selections.choose_failed': "That selection couldn't be added to this project.",
      'selections.loading': 'Loading selections…',
      'selections.failed': "Selections couldn't be loaded.",
      // EZD-3126: the color selection form and swatch.
      'selections.color.new': 'New color',
      'selections.color.edit': 'Edit color',
      'selections.color.field.name': 'Name',
      'selections.color.field.brand': 'Brand',
      'selections.color.field.code': 'Code',
      'selections.color.field.hex': 'Hex value',
      'selections.color.field.sheen': 'Sheen',
      'selections.color.sheen.none': 'No sheen',
      'selections.color.sheen.flat': 'Flat',
      'selections.color.sheen.matte': 'Matte',
      'selections.color.sheen.eggshell': 'Eggshell',
      'selections.color.sheen.satin': 'Satin',
      'selections.color.sheen.semi_gloss': 'Semi-gloss',
      'selections.color.sheen.gloss': 'Gloss',
      'selections.color.save': 'Save color',
      'selections.color.cancel': 'Cancel',
      'selections.color.error.name_required': 'Enter a name.',
      'selections.color.error.hex': 'Enter # and six hex digits, like #EDEAE0.',
      'selections.color.error.too_long': 'That is too long.',
      'selections.color.error.sheen': 'Choose a sheen from the list.',
      'selections.color.save_failed': "That color couldn't be saved.",
      'selections.color.swatch': 'Color swatch: {name}, {hex}',
      // EZD-3127: the product image form.
      'selections.product_image.new': 'New product image',
      'selections.product_image.edit': 'Edit product image',
      'selections.product_image.field.photo': 'Photo',
      'selections.product_image.field.product_name': 'Product name',
      'selections.product_image.field.width': 'Real width',
      'selections.product_image.field.height': 'Real height',
      'selections.product_image.field.link': 'Link (optional)',
      'selections.product_image.photo_alt': 'Photo of {name}',
      'selections.product_image.save': 'Save product image',
      'selections.product_image.cancel': 'Cancel',
      'selections.product_image.error.name_required': 'Enter the product name.',
      'selections.product_image.error.too_long': 'That is too long.',
      'selections.product_image.error.size_required': 'Enter the real size, like 2\' or 24".',
      'selections.product_image.error.size_zero': 'Enter a size above zero.',
      'selections.product_image.error.size_format': 'Use 2\', 2\'-6", 24" or 1\' 6 1/2"',
      'selections.product_image.error.link': 'Enter a link that starts with https:// or http://.',
      'selections.product_image.error.photo_required': 'Choose a photo.',
      'selections.product_image.error.photo_type': 'Choose a JPEG, PNG or WebP photo.',
      'selections.product_image.error.photo_size': 'Choose a photo of 4 MB or less.',
      'selections.product_image.save_failed': "That product image couldn't be saved.",
      // EZD-3130: the Read button of a selection form's product link.
      'selections.link_read.field': 'Product link (optional)',
      'selections.link_read.read': 'Read',
      'selections.link_read.reading': 'Reading page...',
      'selections.link_read.done': 'Filled from the page. Check the values and type what is missing.',
      'selections.link_read.failed': "That page couldn't be read. Enter the details by hand.",
      'selections.link_read.link_required': 'Enter the product link first.',
      // EZD-3128: the tile or plank form.
      'selections.tile_plank.new': 'New tile or plank',
      'selections.tile_plank.edit': 'Edit tile or plank',
      'selections.tile_plank.field.photo': 'Tile photo',
      'selections.tile_plank.field.name': 'Name',
      'selections.tile_plank.field.width': 'Tile width',
      'selections.tile_plank.field.length': 'Tile length',
      'selections.tile_plank.field.pattern': 'Pattern',
      'selections.tile_plank.field.grout_width': 'Grout width',
      'selections.tile_plank.field.grout_color': 'Grout color',
      'selections.tile_plank.pattern.stack': 'Stack',
      'selections.tile_plank.pattern.offset': 'Offset',
      'selections.tile_plank.pattern.herringbone': 'Herringbone',
      'selections.tile_plank.pattern.diagonal': 'Diagonal',
      'selections.tile_plank.photo_alt': 'Photo of {name}',
      'selections.tile_plank.save': 'Save tile or plank',
      'selections.tile_plank.cancel': 'Cancel',
      'selections.tile_plank.error.name_required': 'Enter a name.',
      'selections.tile_plank.error.too_long': 'That is too long.',
      'selections.tile_plank.error.pattern': 'Choose a pattern from the list.',
      'selections.tile_plank.error.grout_required': 'Enter the grout width, like 1/8" or 0.',
      'selections.tile_plank.error.grout_format': 'Use 0, 1/16", 1/8" or 3/16".',
      'selections.tile_plank.error.grout_color': 'Choose a grout color.',
      'selections.tile_plank.save_failed': "That tile or plank couldn't be saved.",
      // EZD-3129: the stone or slab form and the slab's offsets.
      'selections.stone_slab.new': 'New stone or slab',
      'selections.stone_slab.edit': 'Edit stone or slab',
      'selections.stone_slab.field.photo': 'Slab photo',
      'selections.stone_slab.field.name': 'Name',
      'selections.stone_slab.field.width': 'Real width',
      'selections.stone_slab.field.height': 'Real height',
      'selections.stone_slab.field.vein': 'Vein direction',
      'selections.stone_slab.vein.horizontal': 'Horizontal',
      'selections.stone_slab.vein.vertical': 'Vertical',
      'selections.stone_slab.photo_alt': 'Photo of {name}',
      'selections.stone_slab.save': 'Save stone or slab',
      'selections.stone_slab.cancel': 'Cancel',
      'selections.stone_slab.error.name_required': 'Enter a name.',
      'selections.stone_slab.error.too_long': 'That is too long.',
      'selections.stone_slab.error.vein': 'Choose a vein direction from the list.',
      'selections.stone_slab.save_failed': "That stone or slab couldn't be saved.",
      'selections.stone_slab.offset_x': 'Offset X',
      'selections.stone_slab.offset_y': 'Offset Y',
      'selections.stone_slab.offset_format': 'Use 0, 10", -6" or 1\' 2 1/2".',
      'side.room': 'Into {name}',
      'side.outside': 'Outside',
      'side.up': 'Up on the plan',
      'side.down': 'Down on the plan',
      'side.left': 'Left on the plan',
      'side.right': 'Right on the plan',
      'opens.room': 'Opens into {name}',
      'opens.outside': 'Opens outside',
      'opens.up': 'Opens up on the plan',
      'opens.down': 'Opens down on the plan',
      'opens.left': 'Opens left on the plan',
      'opens.right': 'Opens right on the plan',
      'hinge_on.left': 'hinge on the left',
      'hinge_on.right': 'hinge on the right',
      'hinge_on.top': 'hinge at the top',
      'hinge_on.bottom': 'hinge at the bottom',
      door_result: '{opens} \u00b7 {hinge}',
      door_tile: '{opens}, {hinge}',
      door_hint:
        'Left and right as drawn on the plan. On the plan, click the arc to flip the swing, or the hinge dot to flip the hand.',
      'offset.corner': 'to the inside corner at Wall {number}',
      'offset.corner_unnumbered': 'to the inside corner',
      'offset.free_end': 'to the end of the wall',
      rough_opening_value: '{width} \u00d7 {height}',
      layer_value: '{material} {thickness}',
      no_room: 'Not in a room',
      'error.stud_zero': 'That would leave the stud 0" thick',
      'error.no_stud': 'This wall has no stud layer to change',
      'error.layer_zero': 'A layer must be thicker than 0"',
      'error.only_stud': 'The wall needs its stud layer',
      'error.zero': 'Must be more than 0"',
      'error.past_corner': 'That goes past the end of the wall',
      'error.overlap': 'That overlaps another door or window',
      'error.not_on_wall': 'Drag it onto a wall first',
      // EZD-3064 (spec "Inspector fields" Cabinet row; behavior test 2 "Custom height"; assumptions/EZD-3064.md).
      'cabinet.type': 'Type',
      'cabinet.group.base': 'Base',
      'cabinet.group.wall': 'Wall',
      'cabinet.group.tall': 'Tall',
      'cabinet.group.appliance': 'Appliance',
      'cabinet.width': 'Width',
      'cabinet.depth': 'Depth',
      'cabinet.height_wall': "Height (wall's)",
      'cabinet.height_island': "Height (island's)",
      'cabinet.height_peninsula': "Height (peninsula's)",
      'cabinet.height_cabinet': "Height (this cabinet's)",
      'cabinet.top_wall': "Top (wall's)",
      'cabinet.top_cabinet': "Top (this cabinet's)",
      'cabinet.custom_height': 'Custom height',
      'cabinet.position_x': 'Position X',
      'cabinet.position_y': 'Position Y',
      'cabinet.rotate': 'Rotate',
      'cabinet.edit_failed': 'The cabinet could not be changed',
      // EZD-2241 (AC-EZD-2241-1: RNG30 "gas as a choice in the inspector"; assumptions/EZD-2241.md).
      'cabinet.appliance_item': 'Appliance',
      // EZD-3055 (spec "Inspector fields", Wall: "open elevation"; assumptions/EZD-3055.md).
      open_elevation: 'Open elevation',
      // EZD-3063 (spec "Inspector fields", Wall: "base cabinet height, wall cabinet top"; assumptions/EZD-3063.md).
      'field.base_cabinet_height': 'Base cabinet height',
      'field.wall_cabinet_top': 'Wall cabinet top',
    };
    const keysOf = (catalog: object) =>
      Object.keys(catalog)
        .filter((k) => k.startsWith(P))
        .sort();
    const E = en as unknown as Record<string, unknown>;
    expect(keysOf(en)).toEqual(
      Object.keys(expected)
        .map((k) => P + k)
        .sort(),
    );
    for (const [key, value] of Object.entries(expected)) expect(E[P + key], key).toBe(value);
    expect(keysOf(es)).toEqual([]);
  });
});
