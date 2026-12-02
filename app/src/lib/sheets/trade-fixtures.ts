// EZD-738 test fixtures: a one-room model with a sink (plumbing locations, EZD-729), a toilet (riser, EZD-730), an air
// handler, a condenser and a supply register (EZD-731), a duct run (EZD-743) and a floor and a wall tile layout
// (EZD-733), as stored objects. Shared by the trade sheet tests; no app code imports it.
import { CURRENT_SCHEMA_VERSION, type StoredObject } from '@ezdraft/geometry';

export const FLOOR_ID = '34234c39-7f4e-4f09-8b77-92e9c457f84b';
export const FLOOR2_ID = '44234c39-7f4e-4f09-8b77-92e9c457f84c';
export const WALL_ID = 'aaf876ba-3f51-4bdc-a79b-74af4fe95f45';
export const ROOM_ID = '6a5bae36-e7f4-4459-a3b8-b1528fbd8a21';
export const SINK_ID = '5a1b2c3d-0001-4e00-8a00-000000000001';
export const TOILET_ID = '5a1b2c3d-0002-4e00-8a00-000000000002';
export const AIR_HANDLER_ID = '5a1b2c3d-0003-4e00-8a00-000000000003';
export const CONDENSER_ID = '5a1b2c3d-0004-4e00-8a00-000000000004';
export const SUPPLY_ID = '5a1b2c3d-0005-4e00-8a00-000000000005';
export const RETURN_ID = '5a1b2c3d-0006-4e00-8a00-000000000006';
export const DUCT_ID = 'd0c7a1b2-7e43-4c1a-9b2e-5f6a7b8c9d01';
export const FLOOR_TILE_ID = '7a1e0c3d-5b2f-4e8a-9c61-0d4f3b2a1e01';
export const WALL_TILE_ID = '7a1e0c3d-5b2f-4e8a-9c61-0d4f3b2a1e02';

const v = CURRENT_SCHEMA_VERSION;
const o = (id: string, type: string, data: unknown): StoredObject => ({ id, type, schema_version: v, data });

export const floor = (id = FLOOR_ID, name = 'Floor 1', order = 1) => o(id, 'floor', { name, order });

export const base: StoredObject[] = [
  floor(),
  o(WALL_ID, 'wall', {
    geometry: { start: { x: 0, y: 0 }, end: { x: 120, y: 0 } },
    status: 'new',
    level: FLOOR_ID,
    attributes: {
      thickness: 4.5,
      thicknessSide: 'right',
      height: 96,
      topCutToCeiling: false,
      bearing: false,
      layers: [
        { material: 'drywall', thickness: 0.5 },
        { material: 'stud', thickness: 3.5 },
        { material: 'drywall', thickness: 0.5 },
      ],
    },
  }),
  o(ROOM_ID, 'room', {
    geometry: { boundary: [{ x: 0, y: 0 }, { x: 120, y: 0 }, { x: 120, y: 96 }, { x: 0, y: 96 }] },
    level: FLOOR_ID,
    attributes: {
      name: 'Bath',
      floorLevel: 0,
      photos: [],
      roomType: null,
      floorFinish: '',
      ceilingType: null,
      ceiling: null,
    },
    status: 'existing',
    closureOverride: null,
  }),
];

const fixture = (id: string, kind: string, x: number, status = 'new') =>
  o(id, 'fixture', {
    geometry: { center: { x, y: 13 }, axis: { x: 1, y: 0 } },
    status,
    level: FLOOR_ID,
    attributes: { kind, width: 30, depth: 22 },
  });

export const sink = (status = 'new') => fixture(SINK_ID, 'sink', 30, status);
export const toilet = (status = 'new') => fixture(TOILET_ID, 'toilet', 80, status);
// A range is an appliance: no plumbing locations and not on the riser (EZD-730).
export const range = () => fixture('5a1b2c3d-0009-4e00-8a00-000000000009', 'range', 60);

const hvac = (id: string, kind: string, x: number, y: number, width: number, depth: number, status = 'new') =>
  o(id, 'hvac', {
    geometry: { center: { x, y }, axis: { x: 1, y: 0 } },
    status,
    level: FLOOR_ID,
    attributes: { kind, width, depth },
  });

export const airHandler = () => hvac(AIR_HANDLER_ID, 'air_handler', 100, 70, 24, 24);
export const condenser = () => hvac(CONDENSER_ID, 'condenser', 150, -40, 30, 30, 'existing');
export const supply = () => hvac(SUPPLY_ID, 'supply', 40, 60, 10, 4);
export const returnGrille = () => hvac(RETURN_ID, 'return', 60, 80, 20, 20);

export const duct = () =>
  o(DUCT_ID, 'duct_run', {
    geometry: { points: [{ x: 100, y: 70 }, { x: 40, y: 70 }, { x: 40, y: 60 }] },
    status: 'new',
    level: FLOOR_ID,
    attributes: { kind: 'supply', size: { shape: 'round', diameter: 8 }, startId: AIR_HANDLER_ID, endId: SUPPLY_ID },
  });

export const floorTile = () =>
  o(FLOOR_TILE_ID, 'tile_layout', {
    geometry: { host: { kind: 'floor', roomId: ROOM_ID }, start: { x: 0, y: 0 } },
    status: 'new',
    level: FLOOR_ID,
    attributes: { pattern: 'straight', tileWidth: 12, tileHeight: 24, joint: 0.125 },
  });

export const wallTile = () =>
  o(WALL_TILE_ID, 'tile_layout', {
    geometry: { host: { kind: 'wall', wallId: WALL_ID, side: 'left', height: 60 }, start: { x: 0, y: 0 } },
    status: 'new',
    level: FLOOR_ID,
    attributes: { pattern: 'straight', tileWidth: 12, tileHeight: 24, joint: 0.125 },
  });

// The model with every trade's data.
export const allTrades = (): StoredObject[] => [
  ...base,
  sink(),
  toilet(),
  airHandler(),
  condenser(),
  supply(),
  returnGrille(),
  duct(),
  floorTile(),
  wallTile(),
];
