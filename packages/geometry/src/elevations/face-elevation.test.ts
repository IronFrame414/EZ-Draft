// EZD-3044 · AC-EZD-3044-1 to -4: one wall face's elevation (wall outline, floor line, openings, ceiling outline).
// Expected values come from the acceptance criteria, the 2.5D build spec ("Generated views > Elevations";
// "Elevation orientation": x = offset, or inside length - offset when the wall's direction points to the viewer's
// left) and hand-worked fixtures:
// - The sample kitchen (fixtures/sample-kitchen.ts): 145 1/2" x 169 1/2" inside, 96" walls. The west wall runs south
//   to north with the room on its right face (viewer faces west, north on their right: not mirrored); its door is 32"
//   x 80" centred 97 3/4" from the south end, so x 81 3/4 to 113 3/4. The north wall runs west to east, room on its
//   right face (not mirrored); its window is 36" x 42" on a 44" sill centred at 108, so x 90 to 126, y 44 to 86. The
//   east wall runs south to north with the room on its left face: the viewer faces east with south on their right,
//   so it is mirrored and x = 169 1/2 - offset.
// - A 192" x 144" room drawn counter-clockwise, 96" walls, inside faces on the stored lines (record.test.ts). Its
//   south wall (0,0)-(192,0) is viewed facing south with west on the right: mirrored, x = 192 - s. A soffit 12" down
//   has its underside at 96 - 12 = 84. A vault ridge along y 72 at 144": the gable-end walls (x 0 and x 192, 144"
//   long) rise from 96 at each end to 144 at the middle (72). A tray inset x 24..168 rising 10" steps to 106 there.
import { describe, expect, it } from 'vitest';
import * as elevations from '.';
import type { DrawingList } from '../drawing/types';
import { sampleKitchenModel } from '../fixtures/sample-kitchen';
import { chain, roomObj, uid } from '../rooms/test-utils/fixtures';
import {
  parseStoredObject,
  type CeilingType,
  type ModelObject,
  type Point,
  type RoomCeiling,
  type StoredObject,
} from '../schema';
import type { WallObject } from '../walls/wall';
import { FLOOR_LINE_OVERHANG_IN, wallFaceElevation } from './face-elevation';

const P = (x: number, y: number): Point => ({ x, y });

function parsed(stored: readonly StoredObject[]): ModelObject[] {
  return stored.map((o) => {
    const r = parseStoredObject(o);
    if (!r.ok) throw new Error(`${o.id} ${r.issue.issue}`);
    return r.object;
  });
}

const kitchenStored = () => sampleKitchenModel();
const wallAt = (objects: ModelObject[], start: Point, end: Point) =>
  objects.find(
    (o): o is WallObject =>
      o.type === 'wall' &&
      o.data.geometry.start.x === start.x &&
      o.data.geometry.start.y === start.y &&
      o.data.geometry.end.x === end.x &&
      o.data.geometry.end.y === end.y,
  )!;
const W = 145.5;
const D = 169.5;

// An opening like the kitchen's, on a host wall at an offset.
function opening(
  stored: StoredObject[],
  n: number,
  hostWallId: string,
  offset: number,
  center: Point,
  attrs: Record<string, unknown>,
  status = 'existing',
): StoredObject {
  const base = stored.find((o) => o.type === 'opening')!;
  const data = structuredClone(base.data) as {
    geometry: Record<string, unknown>;
    status: string;
    attributes: Record<string, unknown>;
  };
  data.geometry = { center, hostWallId, axis: null, offset };
  data.status = status;
  data.attributes = { ...data.attributes, ...attrs };
  return { ...base, id: `00000000-0000-4000-8000-${String(900 + n).padStart(12, '0')}`, data };
}

const lineCount = (items: readonly { kind: string }[]) =>
  items.filter((i) => i.kind === 'line').length;

describe('EZD-3044 wallFaceElevation', () => {
  it('is exported from the elevations entry', () => {
    expect(elevations.wallFaceElevation).toBe(wallFaceElevation);
  });

  it('AC-EZD-3044-1: the west elevation is a 169 1/2" x 96" outline, a floor line at 0 and the 32" door from 0 to 80"', () => {
    const objects = parsed(kitchenStored());
    const west = wallAt(objects, P(0, 0), P(0, D));
    const e = wallFaceElevation(objects, west.id, 'right')!;
    // A drawing list on the wall's level.
    const list: DrawingList = e;
    expect(list.level).toBe(west.data.level);
    expect(list.omitted).toEqual([]);
    expect(e.insideLength).toBe(169.5);
    expect(e.height).toBe(96);
    expect(e.outline).toEqual([P(0, 0), P(169.5, 0), P(169.5, 96), P(0, 96)]);
    expect(e.floorLine).toEqual({
      from: P(-FLOOR_LINE_OVERHANG_IN, 0),
      to: P(169.5 + FLOOR_LINE_OVERHANG_IN, 0),
    });
    expect(e.openings).toHaveLength(1);
    const door = e.openings[0]!;
    expect(door).toMatchObject({ kind: 'door', x0: 81.75, x1: 113.75, y0: 0, y1: 80 });
    expect(door.x1 - door.x0).toBe(32);
    // The outline in the cut pen: four lines closing the rectangle.
    const outline = e.items.filter((i) => i.objectId === west.id && i.layer === 'existing');
    expect(outline).toHaveLength(4);
    expect(outline.every((i) => i.kind === 'line' && i.role === 'cut')).toBe(true);
    // The floor line is drawn once, past both ends.
    const floor = e.items.filter(
      (i) => i.kind === 'line' && i.from.y === 0 && i.to.y === 0 && i.from.x < 0,
    );
    expect(floor).toHaveLength(1);
  });

  it('AC-EZD-3044-1: the north elevation holds a 36" window from 44" to 86" centred at x 108', () => {
    const objects = parsed(kitchenStored());
    const north = wallAt(objects, P(0, D), P(W, D));
    const e = wallFaceElevation(objects, north.id, 'right')!;
    expect(e.insideLength).toBe(145.5);
    expect(e.openings).toHaveLength(1);
    const win = e.openings[0]!;
    expect(win).toMatchObject({ kind: 'window', x0: 90, x1: 126, y0: 44, y1: 86 });
    expect((win.x0 + win.x1) / 2).toBe(108);
    // Drawn as the sheet draws it: a rectangle in the beyond pen.
    expect(win.items).toHaveLength(4);
    expect(win.items.every((i) => i.kind === 'line' && i.role === 'beyond')).toBe(true);
    // The kitchen's ceiling is flat at the wall height.
    expect(e.ceiling).toMatchObject({
      kind: 'flat',
      profile: [P(0, 96), P(145.5, 96)],
      soffits: [],
    });
  });

  it('AC-EZD-3044-4: a cased opening is a rectangle from 0 with no leaf; on the mirrored east face it is at length - offset', () => {
    const stored = kitchenStored();
    const objects0 = parsed(stored);
    const east = wallAt(objects0, P(W, 0), P(W, D));
    const cased = opening(stored, 1, east.id, 40, P(W, 40), {
      kind: 'cased_opening',
      width: 36,
      height: 80,
      roughOpening: { width: 38, height: 82 },
      sillHeight: 0,
      swing: null,
      hand: null,
    });
    const objects = parsed([...stored, cased]);
    const e = wallFaceElevation(objects, east.id, 'left')!;
    expect(e.frame).toEqual({ offset: 169.5, along: -1 });
    const o = e.openings.find((x) => x.kind === 'cased_opening')!;
    // Centre at 169 1/2 - 40 = 129 1/2, 36" wide.
    expect(o).toMatchObject({ x0: 111.5, x1: 147.5, y0: 0, y1: 80 });
    expect(o.items).toHaveLength(4);
    expect(lineCount(o.items)).toBe(4);
    expect(o.items.every((i) => i.kind === 'line' && i.role === 'beyond')).toBe(true);
    // Its four lines are the rectangle's edges and nothing crosses it.
    const pts = o.items.flatMap((i) => (i.kind === 'line' ? [i.from, i.to] : []));
    expect(pts.every((p) => (p.x === 111.5 || p.x === 147.5) && (p.y === 0 || p.y === 80))).toBe(
      true,
    );
  });

  it('a demo opening draws in the demo style', () => {
    const stored = kitchenStored();
    const north = wallAt(parsed(stored), P(0, D), P(W, D));
    const demo = opening(stored, 2, north.id, 30, P(30, D), { sillHeight: 40 }, 'demo');
    const e = wallFaceElevation(parsed([...stored, demo]), north.id, 'right')!;
    const o = e.openings.find((x) => x.status === 'demo')!;
    expect(o.items.every((i) => i.layer === 'demo')).toBe(true);
    // A clone of the 32" x 80" door: drawn from 0 though its sill says 40, at x 30 - 16 to 30 + 16.
    expect(o).toMatchObject({ x0: 14, x1: 46, y0: 0, y1: 80 });
  });

  it('a window draws from its sill; a door from 0 whatever its stored sill', () => {
    const stored = kitchenStored();
    const north = wallAt(parsed(stored), P(0, D), P(W, D));
    const win = opening(stored, 3, north.id, 30, P(30, D), {
      kind: 'window',
      width: 24,
      height: 36,
      roughOpening: { width: 24.5, height: 36.5 },
      sillHeight: 40,
      swing: null,
      hand: null,
    });
    const e = wallFaceElevation(parsed([...stored, win]), north.id, 'right')!;
    expect(e.openings.find((x) => x.x0 === 18)).toMatchObject({ x1: 42, y0: 40, y1: 76 });
  });

  it('an unknown wall gives null', () => {
    expect(wallFaceElevation(parsed(kitchenStored()), uid(999), 'left')).toBeNull();
  });
});

// The 192" x 144" room.
const LEVEL = '11111111-1111-4111-8111-111111111111';
const ROOM = uid(600);
const BOX: Point[] = [P(0, 0), P(192, 0), P(192, 144), P(0, 144)];
const boxWalls = () => chain(1, BOX, 'right', LEVEL);
const SOUTH = uid(1); // (0,0)-(192,0)
const EAST = uid(2); // (192,0)-(192,144)
const WEST = uid(4); // (0,144)-(0,0)

function room(type: CeilingType | null = null, ceiling: RoomCeiling | null = null) {
  const r = roomObj(ROOM, BOX, 'Family room', LEVEL);
  r.data.attributes.ceilingType = type;
  r.data.attributes.ceiling = ceiling;
  return r;
}
function soffit(id: number, ring: Point[], dropHeight: number): ModelObject {
  return {
    id: uid(id),
    type: 'soffit',
    data: { geometry: { boundary: ring }, status: 'new', level: LEVEL, attributes: { dropHeight } },
  } as unknown as ModelObject;
}
function tray(id: number, ring: Point[], depth: number): ModelObject {
  return {
    id: uid(id),
    type: 'ceiling_shape',
    data: {
      geometry: { roomId: ROOM, boundary: ring },
      status: 'new',
      level: LEVEL,
      attributes: { kind: 'tray', depth },
    },
  } as unknown as ModelObject;
}

describe('EZD-3044 ceiling outline', () => {
  it('AC-EZD-3044-2: a soffit 12" down along the wall drops the line to 84" across its width and leaves 96" elsewhere', () => {
    const objects = [
      ...boxWalls(),
      room(),
      // Along the south wall from x 24 to 96, 24" deep: s 24..96, so x 192 - 96 = 96 to 192 - 24 = 168.
      soffit(10, [P(24, 0), P(96, 0), P(96, 24), P(24, 24)], 12),
    ];
    const e = wallFaceElevation(objects, SOUTH, 'left')!;
    expect(e.frame).toEqual({ offset: 192, along: -1 });
    expect(e.ceiling!.kind).toBe('soffit');
    expect(e.ceiling!.profile).toEqual([
      P(0, 96),
      P(96, 96),
      P(96, 84),
      P(168, 84),
      P(168, 96),
      P(192, 96),
    ]);
    expect(e.ceiling!.soffits).toEqual([
      { soffitId: uid(10), x0: 96, x1: 168, bottom: 84, top: 96 },
    ]);
    // The soffit's rectangle is drawn under its own id.
    expect(lineCount(e.items.filter((i) => i.objectId === uid(10)))).toBe(4);
  });

  it('AC-EZD-3044-2: a soffit along the next wall meets this face end-on at the corner; one off every wall is not drawn', () => {
    const objects = [
      ...boxWalls(),
      room(),
      // Along the east wall, 24" deep: on the south face its edge (168,0)-(192,0) is s 168..192, x 0..24.
      soffit(11, [P(168, 0), P(192, 0), P(192, 144), P(168, 144)], 12),
      // In the middle of the room, touching no wall.
      soffit(12, [P(60, 60), P(120, 60), P(120, 90), P(60, 90)], 12),
    ];
    const e = wallFaceElevation(objects, SOUTH, 'left')!;
    expect(e.ceiling!.profile).toEqual([P(0, 84), P(24, 84), P(24, 96), P(192, 96)]);
    expect(e.ceiling!.soffits.map((s) => s.soffitId)).toEqual([uid(11)]);
    // On the east face the soffit runs its whole length.
    const east = wallFaceElevation(objects, EAST, 'left')!;
    expect(east.ceiling!.profile).toEqual([P(0, 84), P(144, 84)]);
  });

  it('AC-EZD-3044-3: a vault shows the ceiling rising from the low height to the ridge and back on a gable-end wall', () => {
    const ceiling: RoomCeiling = {
      heightsBy: 'pitch',
      wallHeights: [],
      pointHeights: [],
      pitch: 8,
      ridge: { start: P(0, 72), end: P(192, 72), height: 144 },
    };
    const objects = [...boxWalls(), room('vaulted', ceiling)];
    for (const id of [EAST, WEST]) {
      const e = wallFaceElevation(objects, id, 'left')!;
      expect(e.insideLength).toBe(144);
      expect(e.ceiling!.kind).toBe('vaulted');
      expect(e.ceiling!.profile).toEqual([P(0, 96), P(72, 144), P(144, 96)]);
      // The wall's top is cut to the same slope (wallTopProfile).
      expect(e.outline).toEqual([P(0, 0), P(144, 0), P(144, 96), P(72, 144), P(0, 96)]);
      expect(e.top).toBe(144);
    }
    // An eave wall, along the ridge, stays at the low height.
    const eave = wallFaceElevation(objects, SOUTH, 'left')!;
    expect(eave.ceiling!.profile).toEqual([P(0, 96), P(192, 96)]);
  });

  it('AC-EZD-3044-3: a tray shows the step at its inset', () => {
    const objects = [
      ...boxWalls(),
      room(),
      // Inset x 24..168 rising 10": on the south face (x = 192 - s) the step is at x 24 and 168, up to 106.
      tray(20, [P(24, 24), P(168, 24), P(168, 120), P(24, 120)], 10),
    ];
    const e = wallFaceElevation(objects, SOUTH, 'left')!;
    expect(e.ceiling!.kind).toBe('tray');
    expect(e.ceiling!.profile).toEqual([
      P(0, 96),
      P(24, 96),
      P(24, 106),
      P(168, 106),
      P(168, 96),
      P(192, 96),
    ]);
    expect(e.top).toBe(106);
  });
});
