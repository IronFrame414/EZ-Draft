// EZD-3108 (2.5D build spec "Takeoff > Building materials": "Studs: new walls: length / 16" + 1, plus 2 per corner and
// per wall end, plus king and jack studs per opening"; "Plates: new walls: wall length x 3 (one bottom, two top)";
// AC-EZD-3108-1 to -4; vault/build/assumptions/EZD-3108.md). Every expected number is worked by hand here (from the
// ACs and the ticket's settled rules), never from running the code.
//
// One New wall 96" long, free ends, 16" o.c.: 96 / 16 = 6, + 1 = 7, + 2 x 2 ends = 11 studs; plates 96 x 3 = 288" =
// 24.0 LF. With a 32" door: 11 + 4 (a king and a jack each side) = 15. A 90" wall with a door: 90 / 16 = 5.625, up to
// 6, + 1 = 7, + 4 ends, + 4 = 15 with the door (11 without). Two 96" New walls at a corner: 7 + 7, + 2 for the shared
// corner, + 2 + 2 for the free ends = 20; plates 2 x 288" = 576" = 48.0 LF. At 24" o.c. the 96" wall: 96 / 24 = 4, + 1,
// + 4 ends = 9.
import { describe, expect, it } from 'vitest';
import { sampleKitchenModel } from '../fixtures/sample-kitchen';
import {
  CURRENT_SCHEMA_VERSION,
  parseStoredObject,
  type ModelObject,
  type StoredObject,
} from '../schema';
import { framingTakeoff, takeoff, type TakeoffAllSettings, type TakeoffAnyLine } from './index';

const uid = (n: number) => `00000000-0000-4000-8000-${(0xe000 + n).toString(16).padStart(12, '0')}`;
const LEVEL = uid(0x01);
type Status = 'new' | 'existing' | 'demo';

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

const door = (id: number, host: ModelObject, x: number, status: Status = 'new') =>
  obj(id, 'opening', {
    geometry: { center: { x, y: 0 }, hostWallId: host.id, axis: null, offset: x },
    status,
    level: LEVEL,
    attributes: {
      kind: 'door',
      width: 32,
      height: 80,
      roughOpening: { width: 34, height: 82 },
      sillHeight: 0,
      swing: 'left',
      hand: 'left',
      impactRating: 'not_rated',
      shutterType: null,
      roughOpeningMode: 'auto',
    },
  });

const framing = (lines: readonly TakeoffAnyLine[]) => lines.filter((l) => l.trade === 'framing');
const qtyOf = (lines: readonly TakeoffAnyLine[], item: 'studs' | 'plates') => {
  const found = lines.filter((l) => l.trade === 'framing' && l.item === item);
  expect(found).toHaveLength(1);
  return found[0]!.qty;
};

const W96 = wall(0x11, [0, 0], [96, 0]);

describe('EZD-3108 studs and plates for new walls', () => {
  it('AC-EZD-3108-1: one New 96" wall with free ends: 11 studs and 24.0 LF of plates', () => {
    const lines = takeoff([floor, W96], SETTINGS);
    expect(framing(lines)).toEqual([
      {
        roomId: null,
        roomName: null,
        trade: 'framing',
        item: 'studs',
        key: '',
        unit: 'EA',
        qty: 11,
        waste: null,
        total: 11,
        count: null,
        sourceIds: [W96.id],
      },
      {
        roomId: null,
        roomName: null,
        trade: 'framing',
        item: 'plates',
        key: '',
        unit: 'LF',
        qty: 24,
        waste: null,
        total: 24,
        count: null,
        sourceIds: [W96.id],
      },
    ]);
  });

  it('AC-EZD-3108-2: a 32" door adds 4 studs (15); a 90" wall with the door has 15 (11 + 4)', () => {
    const d = door(0x21, W96, 48);
    const lines = takeoff([floor, W96, d], SETTINGS);
    expect(qtyOf(lines, 'studs')).toBe(15);
    expect(framing(lines).find((l) => l.item === 'studs')!.sourceIds).toEqual([W96.id, d.id]);
    // Plates are the wall's length x 3, the door does not change them.
    expect(qtyOf(lines, 'plates')).toBe(24);

    const w90 = wall(0x12, [0, 0], [90, 0]);
    expect(qtyOf(takeoff([floor, w90], SETTINGS), 'studs')).toBe(11);
    expect(qtyOf(takeoff([floor, w90, door(0x22, w90, 45)], SETTINGS), 'studs')).toBe(15);
  });

  it('AC-EZD-3108-3: two New 96" walls at a corner: 20 studs and 48.0 LF of plates', () => {
    const north = wall(0x13, [96, 0], [96, 96]);
    const lines = takeoff([floor, W96, north], SETTINGS);
    expect(qtyOf(lines, 'studs')).toBe(20);
    expect(qtyOf(lines, 'plates')).toBe(48);
    // The corner is the same one whichever way the second wall is drawn.
    const reversed = wall(0x14, [96, 96], [96, 0]);
    expect(qtyOf(takeoff([floor, W96, reversed], SETTINGS), 'studs')).toBe(20);
  });

  it('AC-EZD-3108-4: at 24" o.c. the 96" wall has 9 studs; the sample kitchen has no stud or plate line', () => {
    expect(qtyOf(takeoff([floor, W96], { ...SETTINGS, studSpacingIn: 24 }), 'studs')).toBe(9);
    const kitchen = sampleKitchenModel().map(parse);
    for (const scope of ['all', 'new'] as const)
      expect(framing(takeoff(kitchen, SETTINGS, { scope }))).toEqual([]);
  });

  it('reads 16" o.c. when the settings give no stud spacing', () => {
    const noSpacing: TakeoffAllSettings = { ...SETTINGS };
    delete noSpacing.studSpacingIn;
    expect(qtyOf(takeoff([floor, W96], noSpacing), 'studs')).toBe(11);
  });

  it('counts New walls only, the same in both scopes; a Demo opening adds no studs', () => {
    expect(framing(takeoff([floor, wall(0x15, [0, 0], [96, 0], 'existing')], SETTINGS))).toEqual(
      [],
    );
    expect(framing(takeoff([floor, wall(0x16, [0, 0], [96, 0], 'demo')], SETTINGS))).toEqual([]);
    const model = [floor, W96, door(0x23, W96, 48, 'demo')];
    expect(qtyOf(takeoff(model, SETTINGS), 'studs')).toBe(11);
    expect(framing(takeoff(model, SETTINGS, { scope: 'new' }))).toEqual(
      framing(takeoff(model, SETTINGS, { scope: 'all' })),
    );
    // An Existing door in a New wall is not Demo, so it adds its king and jack studs: 11 + 4.
    expect(qtyOf(takeoff([floor, W96, door(0x24, W96, 48, 'existing')], SETTINGS), 'studs')).toBe(
      15,
    );
  });

  it('a New wall meeting an Existing wall keeps 2 studs at that end', () => {
    // 96" New wall (7 + 2 + 2 = 11) whose end meets an Existing wall: the Existing wall gives nothing.
    const existing = wall(0x17, [96, 0], [96, 96], 'existing');
    expect(qtyOf(takeoff([floor, W96, existing], SETTINGS), 'studs')).toBe(11);
  });

  it('puts the lines in the room whose outline runs along the wall', () => {
    const room = obj(0x31, 'room', {
      geometry: {
        boundary: [
          { x: 0, y: 2.25 },
          { x: 96, y: 2.25 },
          { x: 96, y: 96 },
          { x: 0, y: 96 },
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
    const lines = framingTakeoff([floor, W96, room], SETTINGS);
    expect(lines.map((l) => [l.roomId, l.roomName, l.item, l.qty])).toEqual([
      [room.id, 'Den', 'studs', 11],
      [room.id, 'Den', 'plates', 24],
    ]);
  });
});
