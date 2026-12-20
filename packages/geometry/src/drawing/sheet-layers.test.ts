// EZD-3074 (AC-EZD-3074-1 to -3; spec additions 2026-12-19-model-2-5d-build-spec.md "Flattened plan sheets",
// "Sheets and export", Behavior test 7; audit decision 2, A-1 is the original layout): the sheet layer table and the
// filter. Expected rows are the ticket's rows from the spec, written out here, not read from the code.
import { describe, expect, it } from 'vitest';
import type { StoredObject } from '../schema';
import { MODEL_LAYERS, type ModelLayer } from './model-layers';
import { SHEET_GRAY_INK, sheetSvg } from './sheet-svg';
import { SHEET_KINDS, SHEET_LAYER_TABLE, sheetLayerDrawing, sheetLayerRow } from './sheet-layers';
import type { DrawingItem, DrawingList } from './types';

const CAB: ModelLayer[] = ['base_cabinets', 'wall_cabinets', 'tall_cabinets'];
const EXPECTED: Record<string, { visible: ModelLayer[]; dark: ModelLayer[] }> = {
  floor_plan: {
    visible: ['walls', 'doors_windows', ...CAB, 'dimensions'],
    dark: ['walls', 'doors_windows', ...CAB, 'dimensions'],
  },
  demolition: { visible: ['walls', 'demo', 'doors_windows'], dark: ['demo'] },
  electrical: {
    visible: ['walls', 'doors_windows', ...CAB, 'electrical', 'lighting'],
    dark: ['electrical', 'lighting'],
  },
  plumbing: {
    visible: ['walls', 'doors_windows', 'base_cabinets', 'tall_cabinets', 'plumbing'],
    dark: ['plumbing'],
  },
  cabinet_plan: { visible: ['walls', 'doors_windows', ...CAB], dark: [...CAB] },
  existing_layout: {
    visible: ['walls', 'doors_windows', ...CAB, 'dimensions'],
    dark: ['walls', 'doors_windows', ...CAB, 'dimensions'],
  },
};
const sorted = (a: readonly string[]) => [...a].sort();

describe('EZD-3074 AC-EZD-3074-1: the table rows', () => {
  it('has the seven sheet kinds', () => {
    expect(sorted(SHEET_KINDS)).toEqual(
      sorted(['floor_plan', 'demolition', 'electrical', 'plumbing', 'cabinet_plan', 'custom', 'existing_layout']),
    );
  });

  for (const [kind, row] of Object.entries(EXPECTED)) {
    it(`${kind}: visible and dark sets are the spec row`, () => {
      const got = sheetLayerRow(kind as keyof typeof SHEET_LAYER_TABLE);
      expect(sorted(got.visible)).toEqual(sorted(row.visible));
      expect(sorted(got.dark)).toEqual(sorted(row.dark));
    });
  }

  it('custom: the given combination, all of it dark', () => {
    const given: ModelLayer[] = ['walls', 'plumbing', 'dimensions'];
    const got = sheetLayerRow('custom', given);
    expect(sorted(got.visible)).toEqual(sorted(given));
    expect(sorted(got.dark)).toEqual(sorted(given));
  });

  it('every dark layer is also visible, on every kind, and every layer is one of the ten', () => {
    for (const kind of SHEET_KINDS) {
      const row = sheetLayerRow(kind, [...MODEL_LAYERS]);
      for (const l of row.dark) expect(row.visible).toContain(l);
      for (const l of row.visible) expect(MODEL_LAYERS).toContain(l);
    }
  });
});

// Behavior test 7's model: a wall, a door, a base cabinet, a receptacle and a sink.
const LEVEL = '00000000-0000-4000-8000-0000000000f1';
const id = (n: number) => `00000000-0000-4000-8000-${n.toString(16).padStart(12, '0')}`;
const objects: StoredObject[] = [
  { id: id(1), type: 'wall', schema_version: 1, data: { status: 'existing', level: LEVEL, attributes: {} } },
  { id: id(2), type: 'opening', schema_version: 1, data: { status: 'existing', level: LEVEL, attributes: { kind: 'door' } } },
  { id: id(3), type: 'cabinet_box', schema_version: 1, data: { status: 'new', level: LEVEL, attributes: { boxType: 'base', code: 'B24' } } },
  { id: id(4), type: 'device', schema_version: 1, data: { status: 'new', level: LEVEL, attributes: { kind: 'receptacle_duplex' } } },
  { id: id(5), type: 'fixture', schema_version: 1, data: { status: 'new', level: LEVEL, attributes: { kind: 'sink' } } },
];
const line = (objectId: string, layer: DrawingItem['layer'], x: number): DrawingItem => ({
  kind: 'line',
  layer,
  objectId,
  role: 'cut',
  from: { x, y: 0 },
  to: { x, y: 10 },
});
const list = (): DrawingList => ({
  level: LEVEL,
  omitted: [],
  items: [
    line(id(1), 'existing', 0),
    line(id(2), 'existing', 1),
    line(id(3), 'new', 2),
    line(id(4), 'new', 3),
    line(id(5), 'new', 4),
  ],
});
const penOf = (l: DrawingList) => Object.fromEntries(l.items.map((i) => [i.objectId, i.pen ?? 'dark']));

describe('EZD-3074 AC-EZD-3074-2: Behavior test 7 at the function', () => {
  it('electrical: wall, door and cabinet gray, receptacle dark, sink dropped', () => {
    expect(penOf(sheetLayerDrawing(list(), 'electrical', objects))).toEqual({
      [id(1)]: 'gray',
      [id(2)]: 'gray',
      [id(3)]: 'gray',
      [id(4)]: 'dark',
    });
  });

  it('floor plan: wall and door dark, receptacle and sink dropped', () => {
    const got = penOf(sheetLayerDrawing(list(), 'floor_plan', objects));
    expect(got[id(1)]).toBe('dark');
    expect(got[id(2)]).toBe('dark');
    expect(id(4) in got).toBe(false);
    expect(id(5) in got).toBe(false);
  });

  it('a dimension item is on the dimensions layer whatever object it measures', () => {
    const l: DrawingList = { ...list(), items: [line(id(1), 'dimensions', 0)] };
    expect(sheetLayerDrawing(l, 'electrical', objects).items).toEqual([]);
    expect(sheetLayerDrawing(l, 'floor_plan', objects).items).toHaveLength(1);
  });

  it('a demo item prints dark on the demolition plan and is dropped from the floor plan', () => {
    const demoWall: StoredObject = { ...objects[0]!, data: { status: 'demo', level: LEVEL, attributes: {} } };
    const l: DrawingList = { ...list(), items: [line(id(1), 'demo', 0)] };
    expect(penOf(sheetLayerDrawing(l, 'demolition', [demoWall]))).toEqual({ [id(1)]: 'dark' });
    expect(sheetLayerDrawing(l, 'floor_plan', [demoWall]).items).toEqual([]);
  });
});

const deepFreeze = <T>(v: T): T => {
  if (typeof v === 'object' && v !== null) {
    for (const k of Object.keys(v)) deepFreeze((v as Record<string, unknown>)[k]);
    Object.freeze(v);
  }
  return v;
};

describe('EZD-3074 AC-EZD-3074-3: input unchanged, one gray pen', () => {
  it('does not change its input list', () => {
    const input = deepFreeze(list());
    const before = structuredClone(input);
    expect(() => sheetLayerDrawing(input, 'electrical', objects)).not.toThrow();
    expect(input).toEqual(before);
  });

  it('the sheet SVG strokes and fills gray-pen items in SHEET_GRAY_INK, and other items in black', () => {
    const l = sheetLayerDrawing(list(), 'electrical', objects);
    const text: DrawingItem = {
      kind: 'text',
      layer: 'existing',
      objectId: id(1),
      pen: 'gray',
      text: 'X',
      font: 'dm-mono-400',
      sizePt: 9,
      widthPt: 6,
      at: { x: 0, y: 5 },
      rotationDeg: 0,
      align: 'center',
    };
    const svg = sheetSvg(
      { ...l, items: [...l.items, text] },
      { scale: 0.25 / 12, area: { x: 0, y: 0, width: 10, height: 10 } },
    ).markup;
    expect(svg.split(`stroke="${SHEET_GRAY_INK}"`).length - 1).toBe(3);
    expect(svg.split('stroke="#000000"').length - 1).toBe(1);
    expect(svg).toContain(`fill="${SHEET_GRAY_INK}"`);
  });
});
