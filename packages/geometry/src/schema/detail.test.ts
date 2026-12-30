// EZD-801 (S10 Data shown; S10 Decisions 2 and 10; 03c detail; vault/build/assumptions/EZD-801.md Settled "Where details
// live", "the whole `detail` data shape up front"; AC-EZD-801-1): the detail schema, through the one stored-object
// reader. Expected values come from S10 (scales, starts, line roles, hatches, default sheet A5.0, title required) and
// the board S10Detail's sample text.
import { describe, expect, it } from 'vitest';
import {
  DETAIL_HATCHES,
  DETAIL_SCALES,
  DETAIL_STARTS,
  LINE_ROLES,
  OBJECT_TYPES,
  fileRefs,
  hasLevel,
  newDetailData,
  parseModelDocument,
  parseStoredObject,
} from './index';
import { CURRENT_SCHEMA_VERSION } from './migrate';

const ID = '00000000-0000-4000-8000-0000000000d1';
const LAYER = '00000000-0000-4000-8000-0000000000d2';
const SHAPE = '00000000-0000-4000-8000-0000000000d3';
const FILE = '00000000-0000-4000-8000-0000000000d4';

type Rec = Record<string, unknown>;

const base = (): Rec =>
  newDetailData({
    number: 3,
    title: 'Floating shelf at range wall',
    scale: 'nts',
    start: 'blank',
    layerId: LAYER,
    layerName: 'Layer 1',
  }) as unknown as Rec;
const parse = (data: unknown) =>
  parseStoredObject({ id: ID, type: 'detail', schema_version: CURRENT_SCHEMA_VERSION, data });
const ok = (data: unknown) => parse(data).ok;

describe('EZD-801 detail schema', () => {
  it('is an object type with no level, and a new one keeps the schema version', () => {
    expect(OBJECT_TYPES).toContain('detail');
    expect(CURRENT_SCHEMA_VERSION).toBe(9); // EZD-3003: the v8 to v9 step
    const r = parse(base());
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(hasLevel(r.object)).toBe(false);
    expect(fileRefs(r.object)).toEqual([]);
    // A detail in a document needs no floor.
    const doc = parseModelDocument({
      objects: [{ id: ID, type: 'detail', schema_version: CURRENT_SCHEMA_VERSION, data: base() }],
    });
    expect(doc.ok).toBe(true);
  });

  it('a new detail starts on sheet A-4 (A5.0 before EZD-3075a) with one layer and nothing drawn', () => {
    const d = base();
    expect(d.sheet).toBe('A-4');
    expect(d.layers).toEqual([{ id: LAYER, name: 'Layer 1', visible: true, locked: false }]);
    for (const k of ['shapes', 'hatches', 'parts', 'keynotes', 'leaders', 'texts', 'dimensions', 'breaks', 'steps'])
      expect(d[k]).toEqual([]);
    expect(d.placement).toBeNull();
    expect(d.underlay).toBeNull();
    expect(d.librarySourceId).toBeNull();
  });

  it('the scales, starts, line roles and hatches are the spec lists', () => {
    // S10 Decision 2: 3/4", 1", 1 1/2", 3", 6" = 1'-0", full size; NTS beside them.
    expect(DETAIL_SCALES).toEqual(['3/4', '1', '1-1/2', '3', '6', 'full']);
    for (const scale of [...DETAIL_SCALES, 'nts']) expect(ok({ ...base(), scale })).toBe(true);
    expect(ok({ ...base(), scale: '1/4' })).toBe(false);
    // S10 Decision 10: Blank, Cut from model, Parts, Underlay, Copy saved detail.
    expect(DETAIL_STARTS).toEqual(['blank', 'cut', 'parts', 'underlay', 'copy']);
    expect(LINE_ROLES).toEqual(['cut', 'beyond', 'hidden', 'center']);
    // S10 Hatch swatch: Wood, Steel, Gypsum, CMU, then plywood, MDF, concrete, insulation, tile, epoxy/grout, custom.
    expect(DETAIL_HATCHES.slice(0, 4)).toEqual(['wood', 'steel', 'gypsum', 'cmu']);
    expect(DETAIL_HATCHES).toHaveLength(11);
  });

  it('the title is required', () => {
    expect(ok({ ...base(), title: '' })).toBe(false);
    expect(ok({ ...base(), title: '   ' })).toBe(false);
    expect(ok({ ...base(), title: 'x'.repeat(121) })).toBe(false);
    expect(ok({ ...base(), title: 'D-3 Floating shelf at range wall' })).toBe(true);
  });

  it('holds the board content: a part, a keynote, a step, shapes of every kind and a hatch', () => {
    const d = {
      ...base(),
      shapes: [
        { id: SHAPE, kind: 'rectangle', role: 'cut', layer: LAYER, a: { x: 0, y: 0 }, b: { x: 10, y: 1.75 } },
        { id: ID, kind: 'line', role: 'beyond', layer: LAYER, a: { x: 0, y: 0 }, b: { x: 0, y: 48 } },
        {
          id: LAYER,
          kind: 'polyline',
          role: 'hidden',
          layer: LAYER,
          points: [
            { x: 0, y: 0 },
            { x: 1, y: 1 },
          ],
          closed: false,
        },
        { id: FILE, kind: 'circle', role: 'center', layer: LAYER, center: { x: 0, y: 0 }, radius: 0.25 },
        { id: ID, kind: 'arc', role: 'cut', layer: LAYER, center: { x: 0, y: 0 }, radius: 1, start: 0, end: 1.5 },
        {
          id: ID,
          kind: 'stroke',
          role: 'cut',
          layer: LAYER,
          points: [
            { x: 0, y: 0 },
            { x: 2, y: 3 },
          ],
        },
      ],
      hatches: [{ id: ID, pattern: 'steel', libraryHatchId: null, shapeId: SHAPE, layer: LAYER }],
      parts: [
        {
          id: ID,
          name: 'Steel rod, 1/2" dia',
          size: '11" · welded to plate',
          qty: 3,
          existing: false,
          libraryPartId: null,
          shapeIds: [SHAPE],
        },
        { id: ID, name: 'Gypsum board', size: '1/2" · patch at notch', qty: 1, existing: true, libraryPartId: null, shapeIds: [] },
      ],
      keynotes: [{ id: ID, number: 2, text: '1/2" steel rod, 3 per shelf, welded to plate', bubble: { x: 4, y: 2 } }],
      steps: [{ id: ID, text: 'Lag plate, check level across all rods', layer: null }],
    };
    expect(ok(d)).toBe(true);
    expect(ok({ ...d, shapes: [{ ...d.shapes[3], radius: 0 }] })).toBe(false);
    expect(ok({ ...d, shapes: [{ ...d.shapes[0], role: 'heavy' }] })).toBe(false);
    expect(ok({ ...d, hatches: [{ ...d.hatches[0], pattern: 'brick' }] })).toBe(false);
    expect(ok({ ...d, parts: [{ ...d.parts[0], qty: 0 }] })).toBe(false);
    expect(ok({ ...d, keynotes: [{ ...d.keynotes[0], number: 0 }] })).toBe(false);
    expect(ok({ ...d, extra: 1 })).toBe(false);
  });

  it('an underlay names its source file, a photo, image or PDF', () => {
    const r = parse({ ...base(), start: 'underlay', underlay: { sourceFileId: FILE, page: 1, calibration: null } });
    expect(r.ok).toBe(true);
    if (r.ok) expect(fileRefs(r.object)).toEqual([{ fileId: FILE, kinds: ['photo', 'image', 'pdf'] }]);
  });

  it('a number below 1 or a missing field is refused', () => {
    expect(ok({ ...base(), number: 0 })).toBe(false);
    const rest: Record<string, unknown> = { ...base() };
    delete rest.steps;
    expect(ok(rest)).toBe(false);
  });
});
