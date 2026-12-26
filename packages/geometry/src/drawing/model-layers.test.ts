// EZD-3035 (AC-EZD-3035-1 to -4; spec additions 2026-12-19-model-2-5d-build-spec.md "Generated views > Layers"):
// the ten layers and the layer of each object type. Expected layers come from the spec's Layers table and the AC
// text. The display names are checked in app/src/editor/layers/model-layer-names.test.ts.
import { describe, expect, it } from 'vitest';
import { sampleKitchenModel } from '../fixtures/sample-kitchen';
import type { StoredObject } from '../schema';
import { MODEL_LAYERS, modelLayerOf } from './model-layers';

const LEVEL = '00000000-0000-4000-8000-0000000000f1';
let n = 0;
const obj = (type: string, data: unknown): StoredObject => {
  n += 1;
  return { id: `00000000-0000-4000-8000-${n.toString(16).padStart(12, '0')}`, type, schema_version: 1, data };
};
const point = { x: 10, y: 10 };
const device = (kind: string, status = 'new') =>
  obj('device', { geometry: { point }, status, level: LEVEL, attributes: { kind } });

describe('EZD-3035 AC-EZD-3035-1: one list of ten layers in the spec order', () => {
  it('MODEL_LAYERS is the ten ids, in order', () => {
    expect(MODEL_LAYERS).toEqual([
      'walls',
      'demo',
      'doors_windows',
      'base_cabinets',
      'wall_cabinets',
      'tall_cabinets',
      'electrical',
      'lighting',
      'plumbing',
      'dimensions',
    ]);
  });
});

describe('EZD-3035 AC-EZD-3035-2: the sample kitchen', () => {
  const model = sampleKitchenModel();
  const layersOf = (pick: (o: StoredObject) => boolean) =>
    model.filter(pick).map((o) => modelLayerOf(o, model));
  const code = (o: StoredObject) => (o.data as { attributes?: { code?: string } }).attributes?.code;
  const box = (c: string) => (o: StoredObject) => o.type === 'cabinet_box' && code(o) === c;

  it('the 90" south wall is demo and the other four walls are walls', () => {
    const walls = model.filter((o) => o.type === 'wall');
    expect(walls).toHaveLength(5);
    const demo = walls.filter((w) => {
      const g = (w.data as { geometry: { start: { x: number; y: number }; end: { x: number; y: number } } }).geometry;
      return g.start.y === 0 && g.end.y === 0 && Math.abs(g.end.x - g.start.x) === 90;
    });
    expect(demo).toHaveLength(1);
    expect(modelLayerOf(demo[0]!, model)).toBe('demo');
    const others = walls.filter((w) => w !== demo[0]).map((w) => modelLayerOf(w, model));
    expect(others).toEqual(['walls', 'walls', 'walls', 'walls']);
  });

  it('the door and the window are doors and windows', () => {
    expect(layersOf((o) => o.type === 'opening')).toEqual(['doors_windows', 'doors_windows']);
  });

  it.each(['B18', 'SB36', 'DB24', 'DW24'])('every %s is base cabinets', (c) => {
    const layers = layersOf(box(c));
    expect(layers.length).toBeGreaterThan(0);
    expect(new Set(layers)).toEqual(new Set(['base_cabinets']));
  });

  it('every W1830 is wall cabinets', () => {
    const layers = layersOf(box('W1830'));
    expect(layers).toHaveLength(3);
    expect(new Set(layers)).toEqual(new Set(['wall_cabinets']));
  });

  it.each(['T2484', 'RNG30', 'REF36'])('%s is tall cabinets', (c) => {
    expect(layersOf(box(c))).toEqual(['tall_cabinets']);
  });

  it('the island run, with no host wall, is base cabinets', () => {
    const island = model.find(
      (o) => o.type === 'cabinet_run' && (o.data as { attributes: { name: string } }).attributes.name === 'Island',
    );
    expect(island).toBeDefined();
    expect(modelLayerOf(island!, model)).toBe('base_cabinets');
  });

  it('a wall-hosted run, such as the Pantry run, has no layer of its own', () => {
    const pantry = model.find(
      (o) => o.type === 'cabinet_run' && (o.data as { attributes: { name: string } }).attributes.name === 'Pantry',
    );
    expect(pantry).toBeDefined();
    expect(modelLayerOf(pantry!, model)).toBeNull();
  });
});

describe('EZD-3035 AC-EZD-3035-3: devices, fixtures, utility points and dimensions', () => {
  it('a duplex receptacle and a switch are electrical', () => {
    expect(modelLayerOf(device('receptacle_duplex'), [])).toBe('electrical');
    expect(modelLayerOf(device('switch_single'), [])).toBe('electrical');
  });
  it('a recessed light, a wall sconce and a ceiling fan are lighting', () => {
    for (const kind of ['recessed_light', 'wall_sconce', 'ceiling_fan']) {
      expect(modelLayerOf(device(kind), []), kind).toBe('lighting');
    }
  });
  it('an ice maker box, a sink and a drain utility point are plumbing', () => {
    expect(modelLayerOf(device('ice_maker_box'), [])).toBe('plumbing');
    const sink = obj('fixture', {
      geometry: { center: point, axis: { x: 1, y: 0 } },
      status: 'new',
      level: LEVEL,
      attributes: { kind: 'sink' },
    });
    expect(modelLayerOf(sink, [])).toBe('plumbing');
    const drain = obj('utility_point', {
      geometry: { point },
      status: 'new',
      level: LEVEL,
      attributes: { kind: 'drain', volts: null, amps: null, servesObjectId: null },
    });
    expect(modelLayerOf(drain, [])).toBe('plumbing');
  });
  it('an electric utility point, an appliance connection, is electrical', () => {
    const electric = obj('utility_point', {
      geometry: { point },
      status: 'new',
      level: LEVEL,
      attributes: { kind: 'electric', volts: 240, amps: 30, servesObjectId: null },
    });
    expect(modelLayerOf(electric, [])).toBe('electrical');
  });
  it('a dimension is dimensions', () => {
    const dim = obj('dimension', {
      geometry: { start: point, end: { x: 40, y: 10 }, offset: 12 },
      status: 'new',
      level: LEVEL,
      attributes: { kind: 'linear' },
    });
    expect(modelLayerOf(dim, [])).toBe('dimensions');
  });
  it('a demo-status receptacle is demo', () => {
    expect(modelLayerOf(device('receptacle_duplex', 'demo'), [])).toBe('demo');
  });
});

describe('EZD-3035 AC-EZD-3035-4: types the Layers table does not name', () => {
  it('a room, a text note and a beam return null', () => {
    const model = sampleKitchenModel();
    const room = model.find((o) => o.type === 'room');
    expect(room).toBeDefined();
    expect(modelLayerOf(room!, model)).toBeNull();
    const text = obj('text', { geometry: { point }, level: LEVEL, attributes: { text: 'Note' } });
    expect(modelLayerOf(text, [])).toBeNull();
    const beam = obj('beam', {
      geometry: { start: point, end: { x: 100, y: 10 } },
      status: 'demo',
      level: LEVEL,
      attributes: {},
    });
    expect(modelLayerOf(beam, [])).toBeNull();
    // A service panel is not in the Electrical row (receptacles, switches, dedicated circuits, connections).
    const panel = obj('panel', { geometry: { point }, status: 'new', level: LEVEL, attributes: {} });
    expect(modelLayerOf(panel, [])).toBeNull();
  });
});

// EZD-3041 (spec "Layers" Plumbing row "fixtures, supplies and drains, and ice maker boxes"; ticket "sink, toilet,
// tub, shower and the other plumbing kinds ... appliances such as the range stay off it"; AC-EZD-3041-2).
describe('EZD-3041 plumbing fixtures and appliances', () => {
  const fixture = (kind: string, status = 'new') =>
    obj('fixture', {
      geometry: { center: point, axis: { x: 1, y: 0 } },
      status,
      level: LEVEL,
      attributes: { kind },
    });
  it('a sink, a toilet, a lavatory, a tub, a prefab shower and the other plumbing kinds are plumbing', () => {
    for (const kind of [
      'sink',
      'toilet',
      'lavatory',
      'tub',
      'shower_prefab',
      'shower_head',
      'shower_handle',
      'floor_drain',
      'water_heater',
      'disposal',
    ])
      expect(modelLayerOf(fixture(kind), []), kind).toBe('plumbing');
  });
  it('AC-EZD-3041-2 a range, a microwave and the other appliances are not on the Plumbing layer', () => {
    for (const kind of [
      'range',
      'microwave',
      'cooktop',
      'hood',
      'refrigerator',
      'dishwasher',
      'washer',
      'dryer',
      'wall_oven',
    ])
      expect(modelLayerOf(fixture(kind), []), kind).toBeNull();
  });
  it('a custom tile shower is plumbing; a demo toilet is demo', () => {
    const shower = obj('tile_shower', { geometry: {}, status: 'new', level: LEVEL, attributes: {} });
    expect(modelLayerOf(shower, [])).toBe('plumbing');
    expect(modelLayerOf(fixture('toilet', 'demo'), [])).toBe('demo');
  });
  it('a demo-status range and a demo-status microwave are still on Demo', () => {
    expect(modelLayerOf(fixture('range', 'demo'), [])).toBe('demo');
    expect(modelLayerOf(fixture('microwave', 'demo'), [])).toBe('demo');
    expect(modelLayerOf(fixture('range', 'existing'), [])).toBeNull();
  });
});
