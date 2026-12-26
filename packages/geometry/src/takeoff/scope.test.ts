// EZD-3097 (AC-EZD-3097-1, AC-EZD-3097-2; spec additions 2026-12-19 "Takeoff"; audit decision 7 "Takeoff counts every
// non-demo wall": "new work only" stays as a view option): the takeoff's two scopes. A 120" x 96" room inside four
// Existing walls 4.5" thick on centre lines 2.25" outside the room, 96" high, nothing New. Hand figures (AC-EZD-3097-1):
// paint walls = 2 x (120 + 96) x 96 = 41,472 sq in / 144 = 288.0 SF; in the new scope the room has no work, so no line.
import { describe, expect, it } from 'vitest';
import {
  CURRENT_SCHEMA_VERSION,
  parseStoredObject,
  type ModelObject,
  type StoredObject,
} from '../schema';
import {
  countTakeoff,
  roomFinishTakeoff,
  takeoff,
  TAKEOFF_SCOPES,
  type TakeoffAllSettings,
  type TakeoffAnyLine,
  type TakeoffScope,
} from './index';

const uid = (n: number) => `00000000-0000-4000-8000-${n.toString(16).padStart(12, '0')}`;
const LEVEL = uid(0x01);
const ROOM = uid(0x31);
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
};

const parse = (o: StoredObject): ModelObject => {
  const r = parseStoredObject(o);
  if (!r.ok) throw new Error(`${o.id} ${r.issue.issue}`);
  return r.object;
};
const obj = (id: number, type: string, data: Record<string, unknown>): ModelObject =>
  parse({ id: uid(id), type, schema_version: CURRENT_SCHEMA_VERSION, data } as StoredObject);

const wall = (id: number, a: [number, number], b: [number, number], status: Status = 'existing') =>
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

const floor = obj(0x01, 'floor', { name: 'First floor', order: 1, heightToNext: null });
const SOUTH = wall(0x11, [-2.25, -2.25], [122.25, -2.25]);
const EAST = wall(0x12, [122.25, -2.25], [122.25, 98.25]);
const NORTH = wall(0x13, [122.25, 98.25], [-2.25, 98.25]);
const WEST = wall(0x14, [-2.25, 98.25], [-2.25, -2.25]);
const room = obj(0x31, 'room', {
  geometry: {
    boundary: [
      { x: 0, y: 0 },
      { x: 120, y: 0 },
      { x: 120, y: 96 },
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
const EXISTING_ROOM = [floor, SOUTH, EAST, NORTH, WEST, room];

const door = (id: number, status: Status) =>
  obj(id, 'opening', {
    geometry: { center: { x: 60, y: -2.25 }, hostWallId: SOUTH.id, axis: null, offset: 62.25 },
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
const window_ = (status: Status) =>
  obj(0x22, 'opening', {
    geometry: { center: { x: 60, y: 98.25 }, hostWallId: NORTH.id, axis: null, offset: 62.25 },
    status,
    level: LEVEL,
    attributes: {
      kind: 'window',
      width: 36,
      height: 48,
      roughOpening: { width: 38, height: 50 },
      sillHeight: 36,
      swing: null,
      hand: null,
      impactRating: 'not_rated',
      shutterType: null,
      roughOpeningMode: 'auto',
    },
  });
const floorTile = obj(0x61, 'tile_layout', {
  geometry: { host: { kind: 'floor', roomId: ROOM }, start: { x: 0, y: 0 } },
  status: 'new',
  level: LEVEL,
  attributes: { pattern: 'straight', tileWidth: 12, tileHeight: 24, joint: 0.125 },
});
// A base cabinet on the north wall's room face, in a run along it.
const cabinet = (status: Status) => [
  obj(0x41, 'cabinet_box', {
    geometry: { host: { kind: 'wall', wallId: NORTH.id, side: 'left' }, offset: 62.25 },
    status,
    level: LEVEL,
    attributes: {
      code: 'B36',
      boxType: 'base',
      width: 36,
      depth: 24,
      height: 34.5,
      faceLayout: 'doors_2',
      hingeSide: 'pair',
      finishedEnds: 'none',
      catalogItemId: null,
      finish: null,
      group: 'base',
    },
  }),
  obj(0x51, 'cabinet_run', {
    geometry: { hostWallId: NORTH.id, start: { x: 0, y: 96 }, axis: { x: 1, y: 0 } },
    level: LEVEL,
    attributes: { name: 'Run', base: [uid(0x41)], upper: [] },
  }),
];
// A partition across the room.
const partition = (status: Status) => wall(0x15, [60, 0], [60, 96], status);

describe('EZD-3097 takeoff scope', () => {
  it('the scopes are all and new, and all is the default', () => {
    expect(TAKEOFF_SCOPES).toEqual(['all', 'new']);
    const s: TakeoffScope = 'all';
    expect(takeoff(EXISTING_ROOM, SETTINGS)).toEqual(
      takeoff(EXISTING_ROOM, SETTINGS, { scope: s }),
    );
  });

  it('AC-EZD-3097-1: an all-Existing 120" x 96" room gives a 288.0 SF paint walls line in all, and no line in new', () => {
    const all = roomFinishTakeoff(EXISTING_ROOM, SETTINGS, { scope: 'all' });
    const paint = all.filter((l) => l.roomId === ROOM && l.item === 'paint_walls');
    expect(paint).toHaveLength(1);
    expect(paint[0]).toMatchObject({ roomName: 'Den', unit: 'SF', qty: 288 });
    expect(roomFinishTakeoff(EXISTING_ROOM, SETTINGS, { scope: 'new' })).toEqual([]);
    expect(takeoff(EXISTING_ROOM, SETTINGS, { scope: 'new' })).toEqual([]);
  });

  // The base model has a New floor tile layout and a New window, so the room has lines in both scopes (floor tile,
  // paint, base trim, casing) that a counted door, cabinet or wall would change.
  const base = [...EXISTING_ROOM, floorTile, window_('new')];
  // EZD-3105: the lines outside the Demo group (demo.ts).
  const notDemoLines = (ls: readonly TakeoffAnyLine[]) => ls.filter((l) => l.trade !== 'demo');
  const extras: [string, (s: Status) => ModelObject[]][] = [
    ['wall', (s) => [partition(s)]],
    ['opening', (s) => [door(0x21, s)]],
    ['cabinet', cabinet],
  ];

  for (const scope of ['all', 'new'] as const) {
    for (const [name, make] of extras) {
      it(`AC-EZD-3097-2: in the ${scope} scope a Demo ${name} adds nothing to any line`, () => {
        const without = takeoff(base, SETTINGS, { scope });
        expect(without.length).toBeGreaterThan(0);
        // EZD-3105: a Demo object now gives its own Demo line, and adds nothing to any other line.
        const withDemo = takeoff([...base, ...make('demo')], SETTINGS, { scope });
        expect(withDemo.some((l) => l.trade === 'demo')).toBe(true);
        expect(notDemoLines(withDemo)).toEqual(without);
        // The same object, not Demo, is counted (Existing in all, New in both), so the check above has teeth.
        const live = scope === 'all' ? 'existing' : 'new';
        // EZD-3107: in the all scope drywall is each room's net wall area plus its ceiling, so an Existing partition
        // the room's outline does not run along leaves every line as it was; the teeth for walls are in the new scope.
        if (scope === 'all' && name === 'wall')
          expect(takeoff([...base, ...make(live)], SETTINGS, { scope })).toEqual(without);
        else expect(takeoff([...base, ...make(live)], SETTINGS, { scope })).not.toEqual(without);
      });
    }
    it(`AC-EZD-3097-2: in the ${scope} scope a Demo wall, opening and cabinet together add nothing`, () => {
      const demo = extras.flatMap(([, make]) => make('demo'));
      expect(notDemoLines(takeoff([...base, ...demo], SETTINGS, { scope }))).toEqual(
        takeoff(base, SETTINGS, { scope }),
      );
      expect(countTakeoff([...base, ...demo], SETTINGS, { scope })).toEqual(
        countTakeoff(base, SETTINGS, { scope }),
      );
    });
  }
});
