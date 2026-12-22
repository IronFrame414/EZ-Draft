// EZD-3001 (spec additions 2026-12-19-model-2-5d-build-spec.md "Acceptance tests > Sample model"; audit decision row 1
// "Keep inside-face"; AC-EZD-3001-1 to -4; vault/build/assumptions/EZD-3001.md): the sample kitchen as a fixed
// fixture. Wall lines are the inside finished faces (schema/wall.ts), so the room is 145 1/2" x 169 1/2" inside, with
// 4 1/2" walls 96" high and the thickness laid outside. Model inches, +x east, +y north; the origin is the room's
// south-west inside corner. The prototype's values are from its north-west inside corner with y south, so a
// prototype y becomes INSIDE_DEPTH - y here. Built from today's shapes; later schema tickets update it. No clock, no
// random source: every call builds the same objects afresh.
import {
  CURRENT_SCHEMA_VERSION,
  newRoomAttributes,
  type CabinetBoxData,
  type CabinetBoxType,
  type CabinetFaceLayout,
  type CabinetFinishedEnds,
  type CabinetGroup,
  type CabinetHostSide,
  type CabinetMemberGeometry,
  type CabinetHingeSide,
  type CabinetRunData,
  type DeviceData,
  type DeviceHost,
  type DeviceKind,
  type OpeningData,
  type Point,
  type RoomData,
  type StoredObject,
  type WallData,
} from '../schema';
import { createWallData } from '../walls/wall';

export const SAMPLE_KITCHEN_INSIDE_WIDTH = 145.5;
export const SAMPLE_KITCHEN_INSIDE_DEPTH = 169.5;
export const SAMPLE_KITCHEN_WALL_HEIGHT = 96;
// The south wall's west part, marked demo.
export const SAMPLE_KITCHEN_DEMO_WALL_LENGTH = 90;

const W = SAMPLE_KITCHEN_INSIDE_WIDTH;
const D = SAMPLE_KITCHEN_INSIDE_DEPTH;

export function sampleKitchenObjectId(n: number): string {
  if (!Number.isInteger(n) || n < 1 || n > 0xfff) throw new RangeError('sample_kitchen_id_range');
  return `5a3d0000-0000-4000-8000-${n.toString(16).padStart(12, '0')}`;
}

type Box = {
  code: string;
  boxType: CabinetBoxType;
  width: number;
  depth: number;
  height: number;
  faceLayout: CabinetFaceLayout;
  hingeSide: CabinetHingeSide;
  finishedEnds?: CabinetFinishedEnds;
  // EZD-3006: the catalog's group and whether the box carries countertop.
  group: CabinetGroup;
  counter: boolean;
};

const base = (code: string, width: number): Box => ({
  code,
  boxType: 'base',
  width,
  depth: 24,
  height: 34.5,
  faceLayout: 'drawer_door_1',
  hingeSide: 'left',
  group: 'base',
  counter: true,
});
const wallBox = (
  code: string,
  width: number,
  height: number,
  faceLayout: CabinetFaceLayout,
): Box => ({
  code,
  boxType: 'wall',
  width,
  depth: 12,
  height,
  faceLayout,
  hingeSide: faceLayout === 'doors_2' ? 'pair' : 'left',
  group: 'wall',
  counter: false,
});

// The prototype's boxes: depths 24" base, drawer base, sink base, dishwasher and tall, 26" RNG30, 30" REF36, 12" wall;
// heights 34 1/2" base, 30" W..30, 15" W3615, 84" T2484, 70" the REF36 space.
const B18 = base('B18', 18);
const B24 = base('B24', 24);
const RNG30: Box = {
  code: 'RNG30',
  boxType: 'appliance_panel',
  width: 30,
  depth: 26,
  height: 34.5,
  faceLayout: 'open',
  hingeSide: 'none',
  group: 'appliance',
  counter: false,
};
const DW24: Box = {
  code: 'DW24',
  boxType: 'appliance_panel',
  width: 24,
  depth: 24,
  height: 34.5,
  faceLayout: 'open',
  hingeSide: 'none',
  group: 'appliance',
  counter: true,
};
const SB36: Box = {
  code: 'SB36',
  boxType: 'sink_base',
  width: 36,
  depth: 24,
  height: 34.5,
  faceLayout: 'false_drawer_doors_2',
  hingeSide: 'pair',
  group: 'base',
  counter: true,
};
const DB24: Box = {
  code: 'DB24',
  boxType: 'drawer_base',
  width: 24,
  depth: 24,
  height: 34.5,
  faceLayout: 'drawers_3',
  hingeSide: 'none',
  group: 'base',
  counter: true,
};
const REF36: Box = {
  code: 'REF36',
  boxType: 'tall',
  width: 36,
  depth: 30,
  height: 70,
  faceLayout: 'open',
  hingeSide: 'none',
  group: 'appliance',
  counter: false,
};
const T2484: Box = {
  code: 'T2484',
  boxType: 'tall',
  width: 24,
  depth: 24,
  height: 84,
  faceLayout: 'doors_2',
  hingeSide: 'pair',
  group: 'tall',
  counter: false,
};
const W1830 = wallBox('W1830', 18, 30, 'door_1');
const W2430 = wallBox('W2430', 24, 30, 'doors_2');
const W3615 = wallBox('W3615', 36, 15, 'doors_2');

/**
 * The prototype's places, in inches along each run from its start. Today's run members stand end to end, so the
 * gaps in the north upper row (over the range and the sink) cannot be stored in the run's list; EZD-3006 stores
 * them as each box's own offset from its wall's start.
 */
export const SAMPLE_KITCHEN_PROTOTYPE_OFFSETS = Object.freeze({
  northBase: Object.freeze([0, 18, 48, 66, 90, 126] as const),
  northUpper: Object.freeze([0, 48, 66, 126] as const),
  // From the east wall's north inside end.
  eastRef36: 24.75,
  eastT2484: 127.75,
  // Along the north wall from its west inside end: the centre of SB36.
  windowCentre: 108,
  // Along the west wall from its south inside end.
  doorCentre: 97.75,
});

const NORTH_BASE: readonly Box[] = [B18, RNG30, B18, DW24, SB36, B18];
const NORTH_UPPER: readonly Box[] = [W1830, W1830, W2430, W1830];
const ISLAND: readonly Box[] = [
  { ...B24, finishedEnds: 'left' },
  DB24,
  { ...B24, finishedEnds: 'right' },
];

type DeviceWall = 'north' | 'west' | 'east' | 'south';
type DevicePlace = {
  kind: DeviceKind;
  wall: DeviceWall;
  point: Point;
  height: number;
  gfci?: boolean;
};

// The prototype's devices at the inside faces. EZD-3014b: each is hosted on its wall's inside face (EZD-3008), at its
// offset from that wall's start and its height; `point` is where that puts it, and is stored with it. The prototype's
// pendants have no device kind yet.
const DEVICES: readonly DevicePlace[] = [
  // North wall, from its west inside end, GFCI at 42".
  ...[8.75, 56.75, 77.75, 135.75].map((x): DevicePlace => ({
    kind: 'receptacle_duplex',
    wall: 'north',
    point: { x, y: D },
    height: 42,
    gfci: true,
  })),
  // West wall, from its south inside end.
  { kind: 'switch_single', wall: 'west', point: { x: 0, y: 79.75 }, height: 48 },
  { kind: 'receptacle_duplex', wall: 'west', point: { x: 0, y: 79.75 }, height: 16 },
  { kind: 'receptacle_duplex', wall: 'west', point: { x: 0, y: 37.75 }, height: 16 },
  // East wall, from its north inside end: the refrigerator's dedicated receptacle.
  { kind: 'receptacle_duplex', wall: 'east', point: { x: W, y: D - 42.75 }, height: 48 },
  // Non-demo south wall, from its east inside end.
  { kind: 'switch_3way', wall: 'south', point: { x: W - 17.75, y: 0 }, height: 48 },
  { kind: 'receptacle_duplex', wall: 'south', point: { x: W - 42.75, y: 0 }, height: 16 },
];
// Recessed lights, prototype (x east, y south from the north-west inside corner).
const RECESSED: readonly Point[] = [
  { x: 29.75, y: 45.75 },
  { x: 105.75, y: 45.75 },
  { x: 29.75, y: 132.75 },
  { x: 105.75, y: 132.75 },
];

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
  height: 42,
  roughOpening: { width: 36.5, height: 42.5 },
  sillHeight: 44,
  swing: null,
  hand: null,
  impactRating: 'not_rated',
  shutterType: null,
  roughOpeningMode: 'typed',
};

/** The sample kitchen: one floor, five walls, the room, a door, a window, four cabinet runs and their boxes, devices. */
export function sampleKitchenModel(): StoredObject[] {
  const objects: StoredObject[] = [];
  const push = (type: string, data: unknown): string => {
    const id = sampleKitchenObjectId(objects.length + 1);
    objects.push({ id, type, schema_version: CURRENT_SCHEMA_VERSION, data });
    return id;
  };

  const level = push('floor', { name: 'Floor 1', order: 1 });

  // Horizontal walls run west to east, vertical walls south to north; the thickness lies outside the room.
  const wall = (
    start: Point,
    end: Point,
    thicknessSide: 'left' | 'right',
    status: WallData['status'],
  ): string => {
    const made = createWallData({ start, end, level, thicknessSide, status });
    if (!made.ok) throw new Error('sample_kitchen_wall_invalid');
    return push('wall', made.data);
  };
  const demo = SAMPLE_KITCHEN_DEMO_WALL_LENGTH;
  wall({ x: 0, y: 0 }, { x: demo, y: 0 }, 'right', 'demo');
  const south = wall({ x: demo, y: 0 }, { x: W, y: 0 }, 'right', 'existing');
  const east = wall({ x: W, y: 0 }, { x: W, y: D }, 'right', 'existing');
  const north = wall({ x: 0, y: D }, { x: W, y: D }, 'left', 'existing');
  const west = wall({ x: 0, y: 0 }, { x: 0, y: D }, 'left', 'existing');

  const room: RoomData = {
    geometry: {
      boundary: [
        { x: 0, y: 0 },
        { x: W, y: 0 },
        { x: W, y: D },
        { x: 0, y: D },
      ],
    },
    status: 'existing',
    level,
    attributes: { ...newRoomAttributes('Kitchen'), roomType: 'kitchen' },
    closureOverride: null,
  };
  push('room', room);

  // EZD-3005: each opening stores its offset from its wall's start (the west wall runs south to north from the
  // origin, the north wall west to east from x 0), so the offset is the centre's y or x.
  const opening = (
    center: Point,
    offset: number,
    hostWallId: string,
    attributes: OpeningData['attributes'],
  ) => {
    const data: OpeningData = {
      geometry: { center, hostWallId, axis: null, offset },
      status: 'existing',
      level,
      attributes: { ...attributes, roughOpening: { ...attributes.roughOpening } },
    };
    push('opening', data);
  };
  const at = SAMPLE_KITCHEN_PROTOTYPE_OFFSETS;
  opening({ x: 0, y: at.doorCentre }, at.doorCentre, west, DOOR);
  opening({ x: at.windowCentre, y: D }, at.windowCentre, north, WINDOW);

  const box = (b: Box, geometry?: CabinetMemberGeometry): string => {
    const data: CabinetBoxData = {
      ...(geometry === undefined
        ? {}
        : {
            geometry: {
              host: { ...geometry.host },
              offset: geometry.offset,
              ...(geometry.position === undefined ? {} : { position: { ...geometry.position } }),
              ...(geometry.rotation === undefined ? {} : { rotation: geometry.rotation }),
            },
          }),
      status: 'new',
      level,
      attributes: {
        code: b.code,
        boxType: b.boxType,
        width: b.width,
        depth: b.depth,
        height: b.height,
        faceLayout: b.faceLayout,
        hingeSide: b.hingeSide,
        finishedEnds: b.finishedEnds ?? 'none',
        catalogItemId: null,
        finish: null,
        group: b.group,
        counter: b.counter,
      },
    };
    return push('cabinet_box', data);
  };
  // A run's start is the end of its back where its first member stands; members stand end to end along `axis`.
  // EZD-3006: a wall run's members also carry their own host (the wall's inside face) and offset from the wall's
  // start; `offsets` lists them in row order, base then upper.
  type WallPlace = { side: CabinetHostSide; base: readonly number[]; upper: readonly number[] };
  const run = (
    name: string,
    hostWallId: string | null,
    start: Point,
    axis: Point,
    baseRow: readonly Box[],
    upperRow: readonly Box[],
    place?: WallPlace,
  ) => {
    const placed = (offsets: readonly number[] | undefined) => (b: Box, i: number) =>
      box(
        b,
        hostWallId === null || place === undefined || offsets === undefined
          ? undefined
          : { host: { kind: 'wall', wallId: hostWallId, side: place.side }, offset: offsets[i]! },
      );
    const baseIds = baseRow.map(placed(place?.base));
    const upperIds = upperRow.map(placed(place?.upper));
    const data: CabinetRunData = {
      geometry: { hostWallId, start: { ...start }, axis: { ...axis } },
      level,
      attributes: { name, base: baseIds, upper: upperIds },
    };
    push('cabinet_run', data);
  };
  // The north wall runs west to east with its thickness to the left (outside), so the room is on its right face; the
  // east wall runs south to north with its thickness to the right, so the room is on its left face. An east-wall box's
  // near edge to the wall's start (its south end) is D - (prototype offset from the north end) - its width.
  run('North wall', north, { x: 0, y: D }, { x: 1, y: 0 }, NORTH_BASE, NORTH_UPPER, {
    side: 'right',
    base: at.northBase,
    upper: at.northUpper,
  });
  const ref36 = D - at.eastRef36 - REF36.width;
  const t2484 = D - at.eastT2484 - T2484.width;
  run('Refrigerator', east, { x: W, y: D - at.eastRef36 }, { x: 0, y: -1 }, [REF36], [W3615], {
    side: 'left',
    base: [ref36],
    upper: [ref36],
  });
  run('Pantry', east, { x: W, y: D - at.eastT2484 }, { x: 0, y: -1 }, [T2484], [], {
    side: 'left',
    base: [t2484],
    upper: [],
  });
  // Off every wall the front is the axis's left side (north here); boxes centred at prototype y 75 3/4", 24" deep.
  // EZD-3007: the island run is kind 'island' and its boxes are hosted on it, each at its offset from the run's start,
  // its footprint centre and rotation 0 (width along +x, as the run's axis). The boxes are pushed before the run, so
  // the run's id is the one after theirs.
  const islandBack = D - 75.75 - 12;
  const islandStart = { x: 49.75 - 12, y: islandBack };
  const islandRunId = sampleKitchenObjectId(objects.length + ISLAND.length + 1);
  let islandAt = 0;
  const islandIds = ISLAND.map((b) => {
    const offset = islandAt;
    islandAt += b.width;
    return box(b, {
      host: { kind: 'run', runId: islandRunId },
      offset,
      position: { x: islandStart.x + offset + b.width / 2, y: islandBack + b.depth / 2 },
      rotation: 0,
    });
  });
  const islandRun: CabinetRunData = {
    geometry: { hostWallId: null, start: { ...islandStart }, axis: { x: 1, y: 0 } },
    level,
    attributes: { name: 'Island', base: islandIds, upper: [], kind: 'island' },
  };
  if (push('cabinet_run', islandRun) !== islandRunId) throw new Error('sample_kitchen_island_id');

  // EZD-3014b: the room is on the north and west walls' right faces and the east and south walls' left faces (as the
  // cabinet runs); each face is its wall's stored line, so the offset is the point's distance from the wall's start.
  const hostOf = (d: DevicePlace): DeviceHost => {
    const on = {
      north: { wallId: north, side: 'right', offset: d.point.x },
      west: { wallId: west, side: 'right', offset: d.point.y },
      east: { wallId: east, side: 'left', offset: d.point.y },
      south: { wallId: south, side: 'left', offset: d.point.x - demo },
    } as const;
    return { kind: 'wall', ...on[d.wall], height: d.height };
  };
  const device = (kind: DeviceKind, point: Point, host: DeviceHost, gfci: boolean) => {
    const data: DeviceData = {
      geometry: { point: { ...point }, host },
      status: 'new',
      level,
      attributes: { kind, ...(gfci ? { protection: 'gfci' as const } : {}) },
    };
    push('device', data);
  };
  for (const d of DEVICES) device(d.kind, d.point, hostOf(d), d.gfci === true);
  for (const p of RECESSED)
    device('recessed_light', { x: p.x, y: D - p.y }, { kind: 'ceiling' }, false);

  return objects;
}
