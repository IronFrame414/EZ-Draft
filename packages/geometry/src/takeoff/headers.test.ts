// EZD-3109 (2.5D build spec "Takeoff > Building materials": "Headers: one per opening in new walls, sized by opening
// width from a header table"; AC-EZD-3109-1 to -3; vault/build/assumptions/EZD-3109.md). The expected lines come from
// the ACs: with the two-row test table (up to 36": size A; up to 72": size B), a New wall with a 32" door, a 36"
// window and a 60" cased opening gives 2 headers of size A (32 <= 36, 36 <= 36) and 1 of size B (36 < 60 <= 72); with
// an empty table the same wall gives one not-set line of 3; an 80" opening is wider than every row and is not set.
import { describe, expect, it } from 'vitest';
import { sampleKitchenModel } from '../fixtures/sample-kitchen';
import {
  CURRENT_SCHEMA_VERSION,
  parseStoredObject,
  type ModelObject,
  type StoredObject,
} from '../schema';
import {
  headerSizeFor,
  headerTakeoff,
  takeoff,
  type TakeoffAllSettings,
  type TakeoffAnyLine,
} from './index';

const uid = (n: number) => `00000000-0000-4000-8000-${(0xe100 + n).toString(16).padStart(12, '0')}`;
const LEVEL = uid(0x01);
type Status = 'new' | 'existing' | 'demo';
type Kind = 'door' | 'window' | 'cased_opening' | 'garage_door';

const TABLE = [
  { width: 36, size: 'A' },
  { width: 72, size: 'B' },
];

const SETTINGS: TakeoffAllSettings = {
  waste: { tile: 10, drywall: 10, paint: 10, trim: 10 },
  pattern: { straight: 0, diagonal: 5, herringbone: 10 },
  tileBoxSqFt: 10,
  drywallSheetSqFt: 32,
  paintCoats: 2,
  paintSqFtPerGallon: 350,
  countertopWaste: 10,
  wireSlack: 15,
  studSpacingIn: 16,
  headerTable: TABLE,
};

const parse = (o: StoredObject): ModelObject => {
  const r = parseStoredObject(o);
  if (!r.ok) throw new Error(`${o.id} ${r.issue.issue}`);
  return r.object;
};
const obj = (id: number, type: string, data: Record<string, unknown>): ModelObject =>
  parse({ id: uid(id), type, schema_version: CURRENT_SCHEMA_VERSION, data } as StoredObject);

const floor = obj(0x01, 'floor', { name: 'First floor', order: 1, heightToNext: null });

const wall = (id: number, a: [number, number], b: [number, number], status: Status = 'new') =>
  obj(id, 'wall', {
    geometry: { start: { x: a[0], y: a[1] }, end: { x: b[0], y: b[1] } },
    status,
    level: LEVEL,
    attributes: {
      thickness: 4.5,
      thicknessSide: 'center',
      height: 96,
      topCutToCeiling: false,
      bearing: false,
      layers: [
        { material: 'drywall', thickness: 0.5 },
        { material: 'stud', thickness: 3.5 },
        { material: 'drywall', thickness: 0.5 },
      ],
    },
  });

// The rough opening is 2" wider than the opening, so a size read from it would land on the wrong row.
const opening = (
  id: number,
  host: ModelObject,
  x: number,
  kind: Kind,
  width: number,
  status: Status = 'new',
) =>
  obj(id, 'opening', {
    geometry: { center: { x, y: 0 }, hostWallId: host.id, axis: null, offset: x },
    status,
    level: LEVEL,
    attributes: {
      kind,
      width,
      height: kind === 'window' ? 48 : 80,
      roughOpening: { width: width + 2, height: 82 },
      sillHeight: kind === 'window' ? 36 : 0,
      swing: kind === 'door' ? 'left' : null,
      hand: kind === 'door' ? 'left' : null,
      impactRating: 'not_rated',
      shutterType: null,
      roughOpeningMode: 'auto',
    },
  });

const headers = (lines: readonly TakeoffAnyLine[]) => lines.filter((l) => l.item === 'headers');

// A 240" New wall with a 32" door, a 36" window and a 60" cased opening.
const W = wall(0x11, [0, 0], [240, 0]);
const D32 = opening(0x21, W, 30, 'door', 32);
const W36 = opening(0x22, W, 100, 'window', 36);
const C60 = opening(0x23, W, 180, 'cased_opening', 60);
const MODEL = [floor, W, D32, W36, C60];

const line = (key: string, ids: string[], set = true) => ({
  roomId: null,
  roomName: null,
  trade: 'framing',
  item: 'headers',
  key,
  unit: 'EA',
  qty: ids.length,
  waste: null,
  total: set ? ids.length : null,
  count: set ? null : { unit: 'EA', value: null },
  sourceIds: ids,
});

describe('EZD-3109 headers from a header table', () => {
  it('AC-EZD-3109-1: a 32" door, a 36" window and a 60" cased opening give 2 of size A and 1 of size B', () => {
    expect(headers(takeoff(MODEL, SETTINGS))).toEqual([
      line('A', [D32.id, W36.id]),
      line('B', [C60.id]),
    ]);
  });

  it('AC-EZD-3109-2: an empty table gives one not-set line of 3; an 80" opening is not set with the two rows', () => {
    const empty = headers(takeoff(MODEL, { ...SETTINGS, headerTable: [] }));
    expect(empty).toEqual([line('', [D32.id, W36.id, C60.id], false)]);
    // No table given at all reads the same as an empty one.
    const none: TakeoffAllSettings = { ...SETTINGS };
    delete none.headerTable;
    expect(headers(takeoff(MODEL, none))).toEqual(empty);

    const wide = opening(0x24, W, 220, 'cased_opening', 80);
    expect(headers(takeoff([...MODEL, wide], SETTINGS))).toEqual([
      line('A', [D32.id, W36.id]),
      line('B', [C60.id]),
      line('', [wide.id], false),
    ]);
  });

  it('AC-EZD-3109-3: openings in Existing walls and Demo openings give no header; the sample kitchen has none', () => {
    const existing = wall(0x12, [0, 0], [240, 0], 'existing');
    const inExisting = [
      floor,
      existing,
      opening(0x31, existing, 30, 'door', 32),
      opening(0x32, existing, 100, 'window', 36, 'new'),
    ];
    const demoWall = wall(0x13, [0, 0], [240, 0], 'demo');
    const inDemoWall = [floor, demoWall, opening(0x33, demoWall, 30, 'door', 32, 'demo')];
    const demoOpening = [floor, W, opening(0x34, W, 30, 'door', 32, 'demo')];
    for (const scope of ['all', 'new'] as const) {
      expect(headers(takeoff(inExisting, SETTINGS, { scope }))).toEqual([]);
      expect(headers(takeoff(inDemoWall, SETTINGS, { scope }))).toEqual([]);
      expect(headers(takeoff(demoOpening, SETTINGS, { scope }))).toEqual([]);
      expect(headers(takeoff(sampleKitchenModel().map(parse), SETTINGS, { scope }))).toEqual([]);
    }
  });

  it('gives the same header lines in both scopes, after the studs and plates', () => {
    // An Existing door kept in a New wall still needs its header.
    const model = [...MODEL, opening(0x25, W, 220, 'door', 30, 'existing')];
    const all = takeoff(model, SETTINGS, { scope: 'all' });
    expect(headers(takeoff(model, SETTINGS, { scope: 'new' }))).toEqual(headers(all));
    expect(headers(all)[0]!.qty).toBe(3);
    const framing = all.filter((l) => l.trade === 'framing').map((l) => l.item);
    expect(framing).toEqual(['studs', 'plates', 'headers', 'headers']);
  });

  it('a garage door in a New wall gets a header too (spec "one per opening in new walls")', () => {
    const garage = opening(0x26, W, 220, 'garage_door', 72);
    expect(headers(takeoff([...MODEL, garage], SETTINGS))).toEqual([
      line('A', [D32.id, W36.id]),
      line('B', [C60.id, garage.id]),
    ]);
  });

  it('puts the headers in the room whose outline runs along the wall', () => {
    const room = obj(0x41, 'room', {
      geometry: {
        boundary: [
          { x: 0, y: 2.25 },
          { x: 240, y: 2.25 },
          { x: 240, y: 120 },
          { x: 0, y: 120 },
        ],
      },
      status: 'existing',
      level: LEVEL,
      attributes: {
        name: 'Den',
        floorLevel: 0,
        photos: [],
        roomType: 'living',
        floorFinish: '',
        ceilingType: null,
        ceiling: null,
      },
      closureOverride: null,
    });
    expect(
      headerTakeoff([...MODEL, room], SETTINGS).map((l) => [l.roomId, l.roomName, l.key, l.qty]),
    ).toEqual([
      [room.id, 'Den', 'A', 2],
      [room.id, 'Den', 'B', 1],
    ]);
  });

  it('sizes an opening by the first row whose width is at least its width', () => {
    expect(headerSizeFor(TABLE, 36)).toBe('A');
    expect(headerSizeFor(TABLE, 36.0625)).toBe('B');
    expect(headerSizeFor(TABLE, 72)).toBe('B');
    expect(headerSizeFor(TABLE, 72.0625)).toBeNull();
    expect(headerSizeFor([], 12)).toBeNull();
    expect(headerSizeFor(undefined, 12)).toBeNull();
  });
});
