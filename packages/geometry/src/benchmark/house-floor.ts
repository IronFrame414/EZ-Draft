// EZD-3002 (spec additions 2026-12-19 2.5D build spec "Performance targets for one floor of a house (about 40 walls
// and 300 items)"; AC-EZD-3002-1 to -4; vault/build/assumptions/EZD-3002.md): the one-floor house the 2.5D budgets
// are measured at. Exactly 40 walls in closed rooms and exactly 300 other items (openings, cabinets, devices and
// fixtures) on one floor. No randomness, clock or argument. The 3,000-object model beside it (benchmark.ts) is
// unchanged.
//
// Layout: a 4 x 4 grid of 144" rooms (48' x 48' outside the inside faces), walls drawn as in generateBenchmarkModel:
// 5 x 4 east-west walls then 4 x 5 north-south walls (40), exterior walls on their inside face, interior walls on
// their centerline. No room objects: the rooms are the outlines findRoomOutlines finds on the walls.
import {
  CURRENT_SCHEMA_VERSION,
  type CabinetBoxData,
  type CabinetRunData,
  type DeviceKind,
  type FixtureKind,
  type OpeningData,
  type Point,
  type StoredObject,
  type WallData,
} from '../schema';
import { DEFAULT_WALL_LAYERS, createWallData, wallThickness } from '../walls/wall';

export const HOUSE_FLOOR_MIX: Readonly<{
  floor: 1;
  wall: 40;
  opening: 36;
  cabinet_run: 4;
  cabinet_box: 36;
  fixture: 32;
  device: 192;
}> = Object.freeze({
  floor: 1,
  wall: 40,
  opening: 36,
  cabinet_run: 4,
  cabinet_box: 36,
  fixture: 32,
  device: 192,
} as const);

export const HOUSE_FLOOR_OBJECT_COUNT = 341;

export function houseFloorObjectId(n: number): string {
  if (!Number.isInteger(n) || n < 1 || n > HOUSE_FLOOR_OBJECT_COUNT)
    throw new RangeError('house_floor_id_range');
  return `b1000000-0000-4000-8000-${n.toString(16).padStart(12, '0')}`;
}

const ROWS = 4;
const COLS = 4;
const CELL = 144;
const HORIZONTAL = (ROWS + 1) * COLS;

type ThicknessSide = 'left' | 'right' | 'center';

const DOOR: OpeningData['attributes'] = {
  kind: 'door',
  width: 32,
  height: 80,
  roughOpening: { width: 34, height: 82 },
  sillHeight: 0,
  swing: 'left',
  hand: 'left',
  impactRating: 'not_rated',
  shutterType: null,
  roughOpeningMode: 'typed',
};
const WINDOW: OpeningData['attributes'] = {
  kind: 'window',
  width: 36,
  height: 48,
  roughOpening: { width: 36.5, height: 48.5 },
  sillHeight: 36,
  swing: null,
  hand: null,
  impactRating: 'not_rated',
  shutterType: null,
  roughOpeningMode: 'typed',
};

// Each run on a west exterior wall: six 18" bases (108") and three 30" uppers (90"), 18" from the room's south face.
const RUN_INSET = 18;
const BASE: CabinetBoxData['attributes'] = {
  code: 'B18',
  boxType: 'base',
  width: 18,
  depth: 24,
  height: 34.5,
  faceLayout: 'drawer_door_1',
  hingeSide: 'left',
  finishedEnds: 'none',
  catalogItemId: null,
  finish: null,
};
const UPPER: CabinetBoxData['attributes'] = {
  code: 'W3030',
  boxType: 'wall',
  width: 30,
  depth: 12,
  height: 30,
  faceLayout: 'doors_2',
  hingeSide: 'pair',
  finishedEnds: 'none',
  catalogItemId: null,
  finish: null,
};

// Two fixtures in each room, at its middle and 36" south of it.
const FIXTURES: readonly { kind: FixtureKind; width: number; depth: number }[] = [
  { kind: 'toilet', width: 20, depth: 28 },
  { kind: 'lavatory', width: 20, depth: 18 },
  { kind: 'tub', width: 60, depth: 30 },
  { kind: 'sink', width: 33, depth: 22 },
  { kind: 'range', width: 30, depth: 26 },
  { kind: 'refrigerator', width: 36, depth: 30 },
  { kind: 'dishwasher', width: 24, depth: 24 },
  { kind: 'washer', width: 27, depth: 30 },
];

// Twelve devices in each room: four receptacles and two switches on the walls, four lights, a smoke detector and a
// data jack. Offsets are from the room's south-west grid corner; a wall device names the cell wall it is on and its
// height (EZD-3014b), and stands on that wall's room face.
const DEVICES: readonly {
  kind: DeviceKind;
  at: Point;
  wall?: 'south' | 'north' | 'west' | 'east';
  height?: number;
}[] = [
  { kind: 'receptacle_duplex', at: { x: 72, y: 6 }, wall: 'south', height: 16 },
  { kind: 'receptacle_duplex', at: { x: 138, y: 72 }, wall: 'east', height: 16 },
  { kind: 'receptacle_duplex', at: { x: 72, y: 138 }, wall: 'north', height: 16 },
  { kind: 'receptacle_duplex', at: { x: 6, y: 134 }, wall: 'west', height: 16 },
  { kind: 'switch_single', at: { x: 138, y: 30 }, wall: 'east', height: 48 },
  { kind: 'switch_single', at: { x: 30, y: 138 }, wall: 'north', height: 48 },
  { kind: 'recessed_light', at: { x: 48, y: 48 } },
  { kind: 'recessed_light', at: { x: 96, y: 48 } },
  { kind: 'recessed_light', at: { x: 48, y: 96 } },
  { kind: 'recessed_light', at: { x: 96, y: 96 } },
  { kind: 'smoke_detector', at: { x: 72, y: 100 } },
  { kind: 'data', at: { x: 120, y: 6 }, wall: 'south', height: 16 },
];

export function generateHouseFloorModel(): StoredObject[] {
  const objects: StoredObject[] = [];
  const push = (type: string, data: unknown) => {
    objects.push({
      id: houseFloorObjectId(objects.length + 1),
      type,
      schema_version: CURRENT_SCHEMA_VERSION,
      data,
    });
  };
  const level = houseFloorObjectId(1);
  const horizontalId = (r: number, c: number) => houseFloorObjectId(2 + r * COLS + c);
  const verticalId = (r: number, c: number) =>
    houseFloorObjectId(2 + HORIZONTAL + r * (COLS + 1) + c);
  const h = wallThickness(DEFAULT_WALL_LAYERS) / 2;

  push('floor', { name: 'Floor 1', order: 1 });

  const wall = (start: Point, end: Point, thicknessSide: ThicknessSide) => {
    const made = createWallData({ start, end, level, thicknessSide });
    if (!made.ok) throw new Error('house_floor_wall_invalid');
    const data: WallData = { ...made.data, status: 'existing' };
    push('wall', data);
  };
  for (let r = 0; r <= ROWS; r++)
    for (let c = 0; c < COLS; c++)
      wall(
        { x: CELL * c, y: CELL * r },
        { x: CELL * (c + 1), y: CELL * r },
        r === 0 ? 'right' : r === ROWS ? 'left' : 'center',
      );
  for (let r = 0; r < ROWS; r++)
    for (let c = 0; c <= COLS; c++)
      wall(
        { x: CELL * c, y: CELL * r },
        { x: CELL * c, y: CELL * (r + 1) },
        c === 0 ? 'left' : c === COLS ? 'right' : 'center',
      );

  const opening = (center: Point, hostWallId: string, attributes: OpeningData['attributes']) => {
    const data: OpeningData = {
      // EZD-3014b: each opening is centred on its wall, CELL / 2 from the wall's start (its EZD-3005 offset).
      geometry: { center, hostWallId, axis: null, offset: CELL / 2 },
      status: 'new',
      level,
      attributes: { ...attributes, roughOpening: { ...attributes.roughOpening } },
    };
    push('opening', data);
  };
  // A door at the middle of each of the 24 interior walls.
  for (let r = 0; r < ROWS; r++)
    for (let c = 1; c < COLS; c++)
      opening({ x: CELL * c, y: CELL * r + CELL / 2 }, verticalId(r, c), DOOR);
  for (let r = 1; r < ROWS; r++)
    for (let c = 0; c < COLS; c++)
      opening({ x: CELL * c + CELL / 2, y: CELL * r }, horizontalId(r, c), DOOR);
  // A window at the middle of each south, north and east exterior wall (12); the west walls carry the cabinets.
  for (let c = 0; c < COLS; c++)
    opening({ x: CELL * c + CELL / 2, y: 0 }, horizontalId(0, c), WINDOW);
  for (let c = 0; c < COLS; c++)
    opening({ x: CELL * c + CELL / 2, y: CELL * ROWS }, horizontalId(ROWS, c), WINDOW);
  for (let r = 0; r < ROWS; r++)
    opening({ x: CELL * COLS, y: CELL * r + CELL / 2 }, verticalId(r, COLS), WINDOW);

  // One cabinet run on each west wall, on its drawn (inside) face, running north; its boxes follow the four runs.
  const runsAt = objects.length;
  const boxId = (run: number, k: number) => houseFloorObjectId(runsAt + 4 + run * 9 + k + 1);
  for (let r = 0; r < ROWS; r++) {
    const data: CabinetRunData = {
      geometry: {
        hostWallId: verticalId(r, 0),
        start: { x: 0, y: CELL * r + (r === 0 ? 0 : h) + RUN_INSET },
        axis: { x: 0, y: 1 },
      },
      level,
      attributes: {
        name: `Run ${r + 1}`,
        base: [0, 1, 2, 3, 4, 5].map((k) => boxId(r, k)),
        upper: [6, 7, 8].map((k) => boxId(r, k)),
      },
    };
    push('cabinet_run', data);
  }
  // EZD-3014b: each box is hosted on its run's wall, on the room's (east, right-hand) face, which is the wall's stored
  // line: its offset from the wall's start is the run's start (the run inset, past the half thickness above the first
  // row) plus the widths before it in its row, so it stands where the run's list put it.
  for (let r = 0; r < ROWS; r++)
    for (let k = 0; k < 9; k++) {
      const upper = k >= 6;
      const attributes = upper ? UPPER : BASE;
      const along = (r === 0 ? 0 : h) + RUN_INSET + (upper ? k - 6 : k) * attributes.width;
      const data: CabinetBoxData = {
        geometry: {
          host: { kind: 'wall', wallId: verticalId(r, 0), side: 'right' },
          offset: along,
        },
        status: 'new',
        level,
        attributes: { ...attributes, group: upper ? 'wall' : 'base' },
      };
      push('cabinet_box', data);
    }

  for (let i = 0; i < 2 * ROWS * COLS; i++) {
    const room = i % (ROWS * COLS);
    const r = Math.floor(room / COLS);
    const c = room % COLS;
    const f = FIXTURES[i % FIXTURES.length]!;
    push('fixture', {
      geometry: {
        center: { x: CELL * c + CELL / 2, y: CELL * r + CELL / 2 - (i < ROWS * COLS ? 0 : 36) },
        axis: { x: 1, y: 0 },
      },
      status: 'new',
      level,
      attributes: { kind: f.kind, width: f.width, depth: f.depth },
    });
  }

  // EZD-3014b: a wall device is hosted on the room's face of the cell wall it stands by (EZD-3008), at its offset
  // from that wall's start and its kind's usual height; its plan point is on that face (a perimeter wall's stored line,
  // an inner wall's line plus or minus its half thickness). Ceiling devices are ceiling-hosted at their points.
  for (let r = 0; r < ROWS; r++)
    for (let c = 0; c < COLS; c++)
      for (const d of DEVICES) {
        const x = CELL * c + d.at.x;
        const y = CELL * r + d.at.y;
        const { wall: place, height } = d;
        if (place === undefined || height === undefined) {
          push('device', {
            geometry: { point: { x, y }, host: { kind: 'ceiling' } },
            status: 'new',
            level,
            attributes: { kind: d.kind },
          });
          continue;
        }
        // The cell's four inside faces.
        const south = CELL * r + (r === 0 ? 0 : h);
        const north = CELL * (r + 1) - (r === ROWS - 1 ? 0 : h);
        const west = CELL * c + (c === 0 ? 0 : h);
        const east = CELL * (c + 1) - (c === COLS - 1 ? 0 : h);
        const at = {
          south: {
            wallId: horizontalId(r, c),
            side: 'left',
            offset: d.at.x,
            point: { x, y: south },
          },
          north: {
            wallId: horizontalId(r + 1, c),
            side: 'right',
            offset: d.at.x,
            point: { x, y: north },
          },
          west: { wallId: verticalId(r, c), side: 'right', offset: d.at.y, point: { x: west, y } },
          east: {
            wallId: verticalId(r, c + 1),
            side: 'left',
            offset: d.at.y,
            point: { x: east, y },
          },
        }[place];
        push('device', {
          geometry: {
            point: at.point,
            host: { kind: 'wall', wallId: at.wallId, side: at.side, offset: at.offset, height },
          },
          status: 'new',
          level,
          attributes: { kind: d.kind },
        });
      }

  return objects;
}
