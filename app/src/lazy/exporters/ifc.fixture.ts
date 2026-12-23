// EZD-1021: the model the IFC tests export. Test-only. Sizes in inches.
// Floor 1 (no floor-to-floor height typed):
// - Wall A, Existing: (0,0) to (120,0), 4.5" thick on its left (+y), 96" high; on it Door 1 (36" x 80", sill 0,
//   centre x 30) and a window (36" x 48", sill 36", centre x 90).
// - Wall B, New: (0,60) to (120,60), the same size, no openings.
// - Wall C, Demo: (0,200) to (120,200), with a Demo window on it (neither is exported).
// - A cabinet run on wall A from (0,0) along +x: two New base boxes, B36 then B24 (36" and 24" wide, 24" deep,
//   34.5" high), and a Demo base box (not exported). Wall A's body is on the run's left, so the boxes stand to its
//   right (−y).
// Floor 2: Wall D, New: (0,0) to (0,144), 108" high.
import { CURRENT_SCHEMA_VERSION, createWallData, type Point } from '@ezdraft/geometry';
import type { Objects } from '../../editor/model/patches';
import type { ObjectValue } from '../../lib/outbox/model-api';

export const PROJECT = '99999999-9999-4999-8999-999999999999';
export const FLOOR_1 = '10000000-0000-4000-8000-000000000001';
export const FLOOR_2 = '10000000-0000-4000-8000-000000000002';
export const WALL_A = '20000000-0000-4000-8000-00000000000a';
export const WALL_B = '20000000-0000-4000-8000-00000000000b';
export const WALL_C = '20000000-0000-4000-8000-00000000000c';
export const WALL_D = '20000000-0000-4000-8000-00000000000d';
export const DOOR = '30000000-0000-4000-8000-000000000001';
export const WINDOW = '30000000-0000-4000-8000-000000000002';
export const WINDOW_DEMO = '30000000-0000-4000-8000-000000000003';
export const RUN = '40000000-0000-4000-8000-000000000001';
export const BOX_36 = '50000000-0000-4000-8000-000000000001';
export const BOX_24 = '50000000-0000-4000-8000-000000000002';
export const BOX_DEMO = '50000000-0000-4000-8000-000000000003';

const v = (type: string, data: unknown): ObjectValue => ({
  type,
  schemaVersion: CURRENT_SCHEMA_VERSION,
  data: data as Record<string, unknown>,
});

function wall(start: Point, end: Point, level: string, status: 'existing' | 'new' | 'demo', height = 96): ObjectValue {
  const made = createWallData({ start, end, level, thicknessSide: 'left', status });
  if (!made.ok) throw new Error('wall');
  return v('wall', { ...made.data, attributes: { ...made.data.attributes, height } });
}

// EZD-3014b: each opening carries its offset from its wall's start (EZD-3005); every wall here starts at x = 0 and runs
// east, so the offset is the centre's x.
function opening(
  kind: 'door' | 'window',
  host: string,
  center: Point,
  size: { width: number; height: number; sill: number },
  status: 'existing' | 'new' | 'demo',
  number?: number,
): ObjectValue {
  return v('opening', {
    geometry: { center, hostWallId: host, axis: null, offset: center.x },
    status,
    level: FLOOR_1,
    attributes: {
      kind,
      width: size.width,
      height: size.height,
      roughOpening: { width: size.width, height: size.height },
      sillHeight: size.sill,
      ...(number === undefined ? {} : { number }),
      swing: kind === 'door' ? 'left' : null,
      hand: kind === 'door' ? 'left' : null,
      impactRating: 'not_rated',
      shutterType: null,
      roughOpeningMode: 'typed',
    },
  });
}

// EZD-3014b: each box is hosted on wall A's right (−y) face, the wall's stored line, at its offset from the wall's start
// (EZD-3006): the widths before it in the run, B36 at 0, B24 at 36, the Demo B18 at 60.
const box = (code: string, width: number, status: 'new' | 'demo', offset: number): ObjectValue =>
  v('cabinet_box', {
    geometry: { host: { kind: 'wall', wallId: WALL_A, side: 'right' }, offset },
    status,
    level: FLOOR_1,
    attributes: {
      code,
      boxType: 'base',
      width,
      depth: 24,
      height: 34.5,
      faceLayout: 'doors_2',
      hingeSide: 'pair',
      finishedEnds: 'none',
      catalogItemId: null,
      finish: null,
    },
  });

export function ifcFixture(): Objects {
  return new Map<string, ObjectValue>([
    [FLOOR_1, v('floor', { name: 'Floor 1', order: 1 })],
    [FLOOR_2, v('floor', { name: 'Floor 2', order: 2 })],
    [WALL_A, wall({ x: 0, y: 0 }, { x: 120, y: 0 }, FLOOR_1, 'existing')],
    [WALL_B, wall({ x: 0, y: 60 }, { x: 120, y: 60 }, FLOOR_1, 'new')],
    [WALL_C, wall({ x: 0, y: 200 }, { x: 120, y: 200 }, FLOOR_1, 'demo')],
    [WALL_D, wall({ x: 0, y: 0 }, { x: 0, y: 144 }, FLOOR_2, 'new', 108)],
    [DOOR, opening('door', WALL_A, { x: 30, y: 0 }, { width: 36, height: 80, sill: 0 }, 'existing', 1)],
    [WINDOW, opening('window', WALL_A, { x: 90, y: 0 }, { width: 36, height: 48, sill: 36 }, 'new')],
    [WINDOW_DEMO, opening('window', WALL_C, { x: 60, y: 200 }, { width: 36, height: 48, sill: 36 }, 'demo')],
    [
      RUN,
      v('cabinet_run', {
        geometry: { hostWallId: WALL_A, start: { x: 0, y: 0 }, axis: { x: 1, y: 0 } },
        level: FLOOR_1,
        attributes: { name: 'Kitchen run', base: [BOX_36, BOX_24, BOX_DEMO], upper: [] },
      }),
    ],
    [BOX_36, box('B36', 36, 'new', 0)],
    [BOX_24, box('B24', 24, 'new', 36)],
    [BOX_DEMO, box('B18', 18, 'demo', 60)],
  ]);
}
