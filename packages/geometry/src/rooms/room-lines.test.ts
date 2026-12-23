// EZD-3026 (AC-EZD-3026-1 to -4; 2.5D build spec "Geometry and height rules > Rooms and areas"; audit decision row 1
// "Keep inside-face", behavior test 10 as decided): room area to one decimal, room lines close and split rooms, demo
// walls count toward the loop. Expected values come from the AC text (120 x 96 / 144 = 80.0; 145.5 x 169.5 / 144 =
// 171.27 → 171.3; 60 x 96 / 144 = 40.0) and the takeoff's own definitions, never from running the code.
import { describe, expect, it } from 'vitest';
import { buildDrawingList } from '../drawing/build';
import type { DrawingView } from '../drawing/types';
import { sampleKitchenModel, SAMPLE_KITCHEN_DEMO_WALL_LENGTH } from '../fixtures/sample-kitchen';
import { parseStoredObject, type ModelObject, type Point } from '../schema';
import { takeoff } from '../takeoff/counts';
import type { WallObject } from '../walls/wall';
import {
  formatAreaTenths,
  formatRoomAreaLabel,
  outlineAreaSqIn,
  roomAreaLabelText,
  roomAreaSqFt,
  roomAreaTenthsSqFt,
} from './area';
import { findRoomOutlines, type RoomLineEdge } from './outlines';
import { reconcileRooms, type RoomObject } from './sync';
import { findClosures } from './closure';
import { chain, F1, openChain, roomObj, uid, wallObj } from './test-utils/fixtures';

const P = (x: number, y: number): Point => ({ x, y });
const view = (level: string): DrawingView => ({
  level,
  dimensionTextPt: 6.75,
  roomHatch: { angleDeg: 45, spacingIn: 6 },
  roomLabelPt: 11.25,
});
const draw = (objects: ModelObject[], level: string) =>
  buildDrawingList({ objects }, view(level), []);
const R = (w: number, d: number): Point[] => [P(0, 0), P(w, 0), P(w, d), P(0, d)];

const roomLine = (
  n: number,
  start: Point,
  end: Point,
  level = F1,
): RoomLineEdge & {
  type: 'room_line';
} => ({ id: uid(n), type: 'room_line', data: { geometry: { start, end }, level } });

function ids(): () => string {
  let n = 900;
  return () => uid(n++);
}

describe('EZD-3026 area to one decimal', () => {
  it('EZD-3026 A1 square inches / 144, halves up to 0.1, shown with one decimal', () => {
    expect(roomAreaTenthsSqFt(R(120, 96))).toBe(80);
    expect(roomAreaTenthsSqFt(R(145.5, 169.5))).toBe(171.3);
    // 144 x 1.5 = 216 sq in = 1.5 SF; 144 x 0.05 x 10 → a half tenth rounds up: 7.2 sq in = 0.05 SF → 0.1.
    expect(roomAreaTenthsSqFt(R(144, 1.5))).toBe(1.5);
    expect(roomAreaTenthsSqFt(R(144, 0.05))).toBe(0.1);
    expect(roomAreaTenthsSqFt([P(0, 0), P(1, 1)])).toBe(0);
    expect(formatAreaTenths(80)).toBe('80.0');
    expect(formatAreaTenths(171.3)).toBe('171.3');
    expect(formatAreaTenths(40000)).toBe('40,000.0');
    expect(formatAreaTenths(1234.5)).toBe('1,234.5');
    expect(formatRoomAreaLabel('Kitchen', 171.3)).toBe('KITCHEN · 171.3 SF');
    expect(() => formatAreaTenths(-1)).toThrow('room_area');
    expect(() => formatAreaTenths(Number.NaN)).toThrow('room_area');
    // Whole feet stay for the code-rule callers.
    expect(roomAreaSqFt(R(145.5, 169.5))).toBe(171);
  });
});

describe("AC-EZD-3026-1 typed 10', 8', 10', 8'", () => {
  it('AC-EZD-3026-1 the walls close a room 120" x 96" inside and its label reads 80.0 SF', () => {
    const walls = chain(1, R(120, 96), 'right');
    const outlines = findRoomOutlines(walls, F1);
    expect(outlines).toHaveLength(1);
    expect(outlineAreaSqIn(outlines[0]!.boundary)).toBeCloseTo(120 * 96, 9);
    expect(roomAreaLabelText('Room 1', outlines[0]!.boundary)).toBe('ROOM 1 · 80.0 SF');

    const rec = reconcileRooms(walls, F1, ids());
    expect(rec.create).toHaveLength(1);
    const room = rec.create[0]!;
    const list = draw([...walls, room], F1);
    const labels = list.items.flatMap((i) =>
      i.kind === 'text' && i.layer === 'rooms' ? [i.text] : [],
    );
    expect(labels).toEqual(['ROOM 1 · 80.0 SF']);
  });
});

function sample(): ModelObject[] {
  return sampleKitchenModel().map((o) => {
    const r = parseStoredObject(o);
    if (!r.ok) throw new Error(`${o.id} ${o.type}`);
    return r.object;
  });
}

describe('AC-EZD-3026-2 the sample kitchen', () => {
  it('AC-EZD-3026-2 the room reads 171.3 SF with its 90" demo wall counting toward the loop', () => {
    const objects = sample();
    const walls = objects.filter((o): o is WallObject => o.type === 'wall');
    const demo = walls.filter((w) => w.data.status === 'demo');
    expect(demo).toHaveLength(1);
    const g = demo[0]!.data.geometry;
    expect(Math.hypot(g.end.x - g.start.x, g.end.y - g.start.y)).toBe(
      SAMPLE_KITCHEN_DEMO_WALL_LENGTH,
    );
    expect(SAMPLE_KITCHEN_DEMO_WALL_LENGTH).toBe(90);

    const outlines = findRoomOutlines(walls, demo[0]!.data.level);
    expect(outlines).toHaveLength(1);
    expect(outlines[0]!.wallIds).toContain(demo[0]!.id);
    expect(roomAreaTenthsSqFt(outlines[0]!.boundary)).toBe(171.3);

    // Without the demo wall the loop is open: no room.
    const withoutDemo = walls.filter((w) => w.data.status !== 'demo');
    expect(findRoomOutlines(withoutDemo, demo[0]!.data.level)).toEqual([]);

    // The stored room matches the outline, so reconcile keeps it; its plan label reads 171.3 SF.
    const room = objects.find((o): o is RoomObject => o.type === 'room')!;
    const rec = reconcileRooms(objects, room.data.level, ids());
    expect(rec).toEqual({ create: [], update: [], delete: [] });
    const list = draw(objects, room.data.level);
    const label = list.items.find(
      (i) => i.kind === 'text' && i.layer === 'rooms' && i.objectId === room.id,
    );
    expect(label && label.kind === 'text' ? label.text : null).toBe('KITCHEN · 171.3 SF');
  });
});

describe('AC-EZD-3026-3 a room line closes a U', () => {
  // Three walls: west (0,96)→(0,0), south (0,0)→(120,0), east (120,0)→(120,96); open along the north, y = 96.
  const u = () => openChain(1, [P(0, 96), P(0, 0), P(120, 0), P(120, 96)], 'right');
  const across = roomLine(50, P(120, 96), P(0, 96));

  it('AC-EZD-3026-3 the U with a room line across its open end is one room of 80.0 SF', () => {
    const walls = u();
    expect(findRoomOutlines(walls, F1)).toEqual([]);
    const outlines = findRoomOutlines(walls, F1, [across]);
    expect(outlines).toHaveLength(1);
    expect(roomAreaTenthsSqFt(outlines[0]!.boundary)).toBe(80);
    // The room line is not a wall.
    expect(outlines[0]!.wallIds).toEqual(walls.map((w) => w.id));
  });

  it('AC-EZD-3026-3 reconcile makes the room with the line and deletes it once the line is gone', () => {
    const walls: ModelObject[] = u();
    const made = reconcileRooms([...walls, across], F1, ids());
    expect(made.create).toHaveLength(1);
    expect(roomAreaTenthsSqFt(made.create[0]!.data.geometry.boundary)).toBe(80);
    const room = made.create[0]!;
    const kept = reconcileRooms([...walls, across, room], F1, ids());
    expect(kept).toEqual({ create: [], update: [], delete: [] });
    const gone = reconcileRooms([...walls, room], F1, ids());
    expect(gone).toEqual({ create: [], update: [], delete: [room.id] });
  });

  it('AC-EZD-3026-3 a room line on another level closes nothing', () => {
    const other = roomLine(51, P(120, 96), P(0, 96), '22222222-2222-4222-8222-222222222222');
    expect(findRoomOutlines(u(), F1, [other])).toEqual([]);
  });
});

describe('AC-EZD-3026-4 a room line splits a room', () => {
  const box = () => chain(1, R(120, 96), 'right');
  const middle = roomLine(50, P(60, 0), P(60, 96));
  const SETTINGS = {
    waste: { tile: 10, drywall: 10, paint: 5, trim: 10 },
    pattern: { straight: 0, diagonal: 2, herringbone: 5 },
    tileBoxSqFt: 10,
    drywallSheetSqFt: 32,
    paintCoats: 2,
    paintSqFtPerGallon: 350,
    countertopWaste: 10,
    wireSlack: 15,
  };
  const WALL_ITEMS = ['drywall', 'paint_walls', 'base_trim', 'casing', 'wall_tile'];
  const wallTotals = (objects: readonly ModelObject[]) => {
    const out: Record<string, number> = {};
    for (const l of takeoff(objects, SETTINGS)) {
      if (!WALL_ITEMS.includes(l.item)) continue;
      out[`${l.item} ${l.unit}`] = (out[`${l.item} ${l.unit}`] ?? 0) + l.qty;
    }
    for (const k of Object.keys(out)) out[k] = Math.round(out[k]! * 10) / 10;
    return out;
  };

  it('AC-EZD-3026-4 a room line across the middle of a 120" x 96" room gives two rooms of 40.0 SF', () => {
    const outlines = findRoomOutlines(box(), F1, [middle]);
    expect(outlines).toHaveLength(2);
    expect(outlines.map((o) => roomAreaTenthsSqFt(o.boundary))).toEqual([40, 40]);
    for (const o of outlines) expect(o.wallIds).not.toContain(middle.id);
  });

  it('AC-EZD-3026-4 the room line adds no wall area, trim or wall count to the takeoff or wall list', () => {
    const walls: ModelObject[] = box();
    const one = reconcileRooms(walls, F1, ids()).create;
    const two = reconcileRooms([...walls, middle], F1, ids()).create;
    expect(one).toHaveLength(1);
    expect(two).toHaveLength(2);
    const plain = [...walls, ...one];
    const split = [...walls, middle, ...two];

    const before = wallTotals(plain);
    // The walls' room faces: 432" around x 96" high / 144 = 288 SF to paint; 432" / 12 = 36 LF of base.
    expect(before['paint_walls SF']).toBe(288);
    expect(before['base_trim LF']).toBe(36);
    expect(wallTotals(split)).toEqual(before);

    // The wall list: only wall objects are walls, and no outline names the line.
    expect(split.filter((o) => o.type === 'wall')).toHaveLength(4);
    const listed = new Set(findRoomOutlines(box(), F1, [middle]).flatMap((o) => o.wallIds));
    expect([...listed].sort()).toEqual(walls.map((w) => w.id).sort());
  });

  it('AC-EZD-3026-4 the plan draws no wall for a room line', () => {
    const walls: ModelObject[] = box();
    const plain = draw(walls, F1);
    const withLine = draw([...walls, middle], F1);
    const wallItems = (l: typeof plain) =>
      l.items.filter((i) => i.layer === 'existing' || i.layer === 'demo' || i.layer === 'new')
        .length;
    expect(wallItems(withLine)).toBe(wallItems(plain));
    expect(withLine.items.some((i) => 'objectId' in i && i.objectId === middle.id)).toBe(false);
  });
});

describe('EZD-3026 demo walls', () => {
  it('EZD-3026 D1 a box closed by a demo wall is a room', () => {
    const walls = chain(1, R(120, 96), 'right').map((w, i) =>
      i === 2 ? { ...w, data: { ...w.data, status: 'demo' as const } } : w,
    );
    const outlines = findRoomOutlines(walls, F1);
    expect(outlines).toHaveLength(1);
    expect(outlines[0]!.wallIds).toContain(walls[2]!.id);
    expect(roomAreaTenthsSqFt(outlines[0]!.boundary)).toBe(80);
    const rec = reconcileRooms(walls, F1, ids());
    expect(rec.create).toHaveLength(1);
  });

  it('EZD-3026 D2 a wall on another level is not part of the loop', () => {
    const walls = chain(1, R(120, 96), 'right');
    walls[3] = wallObj(uid(4), P(0, 96), P(0, 0), 'right', '22222222-2222-4222-8222-222222222222');
    expect(findRoomOutlines(walls, F1)).toEqual([]);
  });
});

// A chain 144" x 120" inside whose west side stops 6" short of its start: a gap of 6" (09j Closure: up to 12").
const GAP_PTS = (dx: number, dy: number) =>
  [P(0, 0), P(144, 0), P(144, 120), P(0, 120), P(0, 6)].map((q) => P(q.x + dx, q.y + dy));

describe('EZD-3026 room lines and gaps', () => {
  it('EZD-3026 G1 with no room lines a stored gap room inside a closed room is kept', () => {
    const outer = chain(20, R(400, 400), 'right');
    const inner = openChain(1, GAP_PTS(100, 100), 'right');
    const walls = [...outer, ...inner];
    const gap = findClosures(walls, F1).find((r) => r.kind === 'gap');
    expect(gap?.kind).toBe('gap');
    const made = reconcileRooms(walls, F1, ids()).create;
    expect(made).toHaveLength(1);
    const gapRoom = roomObj(uid(70), gap!.kind === 'gap' ? gap!.boundary : [], 'Gap room');
    const rec = reconcileRooms([...walls, ...made, gapRoom], F1, ids());
    expect(rec.delete).toEqual([]);
    expect(rec.create).toEqual([]);
  });

  it('EZD-3026 G2 a room line across a 6" gap gives one room of 120.0 SF, not a second gap room', () => {
    const walls = openChain(1, GAP_PTS(0, 0), 'right');
    const line = roomLine(50, P(0, 6), P(0, 0));
    const rec = reconcileRooms([...walls, line], F1, ids());
    expect(rec.create).toHaveLength(1);
    expect(roomAreaTenthsSqFt(rec.create[0]!.data.geometry.boundary)).toBe(120);
  });
});
