// EZD-3005 (AC-EZD-3005-1, AC-EZD-3005-2; 2.5D build spec "Model data > Opening"; audit decision row 1 "Keep
// inside-face"): a hosted opening stores its offset, the inches along its wall from the wall's start (the stored
// inside-face line) to its centre, and its centre is wall start + offset x the wall's unit direction. Expected values
// are worked by hand: a 144" x 120" room (roomWalls), a 36" door, and the sample kitchen's north wall from (0, 169 1/2")
// west to east with its window centred 108" along it (AC-EZD-3005-1).
import { describe, expect, it } from 'vitest';
import {
  SAMPLE_KITCHEN_INSIDE_DEPTH,
  SAMPLE_KITCHEN_INSIDE_WIDTH,
  sampleKitchenModel,
} from '../fixtures/sample-kitchen';
import { moveSelection, resizeOpening, resizeWall, slideOpening } from '../moves';
import { parseStoredObject, type ModelObject, type Point } from '../schema';
import { COMPARISON_TOLERANCE_IN } from '../tolerance';
import { deepFreeze, ID, LEVEL_1, roomWalls } from '../walls/test-utils/fixtures';
import { wallLength, type WallObject } from '../walls';
import { setOpeningOffsetLeft } from './edit';
import { openingHostUpdates } from './hosting';
import { atWallOffset, wallOffsetOf } from './offsets';
import type { OpeningObject } from './opening';
import { openingPreview } from './placement';

const P = (x: number, y: number): Point => ({ x, y });
const isWall = (o: ModelObject): o is WallObject => o.type === 'wall';
const isOpening = (o: ModelObject): o is OpeningObject => o.type === 'opening';
const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

// AC-EZD-3005-2: centre = wall start + offset x unit direction, within 1/64".
function expectOnOffset(objects: readonly ModelObject[]): void {
  const walls = objects.filter(isWall);
  for (const o of objects.filter(isOpening)) {
    const g = o.data.geometry;
    if (g.hostWallId === null) continue;
    const host = walls.find((w) => same(w.id, g.hostWallId!))!;
    expect(typeof g.offset, `${o.id} offset`).toBe('number');
    const { start, end } = host.data.geometry;
    const L = wallLength(host.data.geometry);
    const d = { x: (end.x - start.x) / L, y: (end.y - start.y) / L };
    const want = { x: start.x + d.x * g.offset!, y: start.y + d.y * g.offset! };
    expect(Math.abs(g.center.x - want.x), `${o.id} x`).toBeLessThanOrEqual(COMPARISON_TOLERANCE_IN);
    expect(Math.abs(g.center.y - want.y), `${o.id} y`).toBeLessThanOrEqual(COMPARISON_TOLERANCE_IN);
    expect(g.axis, `${o.id} axis`).toBeNull();
  }
}

function placeDoor(walls: WallObject[], host: WallObject, point: Point): OpeningObject {
  const r = openingPreview({ kind: 'door', host, walls, openings: [], point, width: 36, flipped: false });
  if (!r.ok) throw new Error(`placement refused: ${r.reason}`);
  return deepFreeze({ id: ID.D1, type: 'opening', data: r.data });
}

function kitchen(): ModelObject[] {
  return sampleKitchenModel().map((s) => {
    const r = parseStoredObject(s);
    if (!r.ok) throw new Error(`sample kitchen ${s.id} does not parse`);
    return r.object;
  });
}

const replace = (objects: readonly ModelObject[], changed: readonly ModelObject[]): ModelObject[] =>
  objects.map((o) => changed.find((c) => same(c.id, o.id)) ?? o);

describe('EZD-3005 openings stored as an offset from wall start', () => {
  it('AC-EZD-3005-1 a placed door stores the distance from its wall start to its centre', () => {
    const walls = deepFreeze(roomWalls(144, 120));
    // W1 runs (0, 0) to (144, 0): a door centred at x 72 is 72" from the start.
    const d = placeDoor(walls, walls[0]!, P(72, 0));
    expect(d.data.geometry.offset).toBeCloseTo(72, 9);
    expect(d.data.geometry.center.x).toBeCloseTo(72, 9);
    // W3 runs (144, 120) to (0, 120): a door centred at x 100 is 144 - 100 = 44" from the start.
    const back = placeDoor(walls, walls[2]!, P(100, 120));
    expect(back.data.geometry.offset).toBeCloseTo(44, 9);
    expectOnOffset([...walls, d]);
    expectOnOffset([...walls, back]);
  });

  it('AC-EZD-3005-1 the sample kitchen window is 108" from the north wall start, drawn west to east', () => {
    const objects = kitchen();
    const D = SAMPLE_KITCHEN_INSIDE_DEPTH;
    const walls = objects.filter(isWall);
    const north = walls.find(
      (w) =>
        w.data.geometry.start.x === 0 &&
        w.data.geometry.start.y === D &&
        w.data.geometry.end.x === SAMPLE_KITCHEN_INSIDE_WIDTH,
    )!;
    const stored = objects.filter(isOpening).find((o) => o.data.attributes.kind === 'window')!;
    expect(stored.data.geometry.hostWallId).toBe(north.id);
    expect(stored.data.geometry.offset).toBe(108);
    expectOnOffset(objects);

    // Placing a 36" window at the same spot on an empty north wall stores the same offset.
    const r = openingPreview({
      kind: 'window',
      host: north,
      walls,
      openings: [],
      point: P(108, D),
      width: 36,
      flipped: false,
    });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.data.geometry.offset).toBeCloseTo(108, 9);
    expect(r.data.geometry.center.x).toBeCloseTo(108, 9);
    expect(r.data.geometry.center.y).toBeCloseTo(D, 9);
  });

  it('AC-EZD-3005-2 centre = start + offset x direction after a slide along the wall', () => {
    const walls = deepFreeze(roomWalls(144, 120));
    const d = placeDoor(walls, walls[0]!, P(72, 0));
    const objects = deepFreeze([...walls, d]);

    // A drag to x 100 on W1, then the move tool's re-host (walls unchanged): offset 100.
    const c = slideOpening({ opening: d, objects, target: P(100, 0), captureIn: 6 });
    const slid: OpeningObject = { ...d, data: { ...d.data, geometry: { ...d.data.geometry, center: c } } };
    const [synced] = openingHostUpdates({ level: LEVEL_1, walls, previousWalls: walls, openings: [slid] });
    expect(synced!.data.geometry.offset).toBeCloseTo(100, 9);
    expectOnOffset([...walls, synced!]);

    // The Move tool alone on the door, 10" east: offset 82.
    const moved = moveSelection(objects, [d.id], P(10, 0));
    expect(moved.ok).toBe(true);
    if (!moved.ok) return;
    const after = replace(objects, moved.changed);
    const m = after.filter(isOpening)[0]!;
    expect(m.data.geometry.offset).toBeCloseTo(82, 9);
    expectOnOffset(after);

    // A typed left offset of 30" (no corner wall at the start of W1's bay but W4): left jamb 30", centre 48".
    const typed = setOpeningOffsetLeft(objects, d.id, 30);
    expect(typed.ok).toBe(true);
    if (!typed.ok) return;
    expect(typed.changed[0]!.data.geometry.offset).toBeCloseTo(48, 9);
    expectOnOffset(replace(objects, typed.changed));
  });

  it('AC-EZD-3005-2 centre = start + offset x direction after resizing the opening', () => {
    const walls = deepFreeze(roomWalls(144, 120));
    const d = placeDoor(walls, walls[0]!, P(72, 0));
    const objects = deepFreeze([...walls, d]);
    // 36" to 48", left jamb (x 54) kept: centre 54 + 24 = 78.
    const r = resizeOpening(objects, d.id, 48, 'left');
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.changed[0]!.data.geometry.offset).toBeCloseTo(78, 9);
    expectOnOffset(replace(objects, r.changed));
  });

  it('AC-EZD-3005-2 lengthening a wall 12" at its end leaves every offset unchanged', () => {
    const objects = deepFreeze(kitchen());
    const walls = objects.filter(isWall);
    const D = SAMPLE_KITCHEN_INSIDE_DEPTH;
    const north = walls.find((w) => w.data.geometry.start.x === 0 && w.data.geometry.start.y === D)!;
    const before = new Map(objects.filter(isOpening).map((o) => [o.id, o.data.geometry.offset]));
    const r = resizeWall(objects, north.id, 'end', SAMPLE_KITCHEN_INSIDE_WIDTH + 12);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const after = replace(objects, r.changed);
    const level = north.data.level;
    const hosts = openingHostUpdates({
      level,
      walls: after.filter(isWall),
      previousWalls: walls,
      openings: after.filter(isOpening),
    });
    expect(hosts).toEqual([]);
    for (const o of after.filter(isOpening)) expect(o.data.geometry.offset).toBe(before.get(o.id));
    expect(before.get(objects.filter(isOpening).find((o) => o.data.attributes.kind === 'window')!.id)).toBe(108);
    expectOnOffset(after);
  });

  it('AC-EZD-3005-2 lengthening a wall 12" at its start carries its openings at the same offset', () => {
    const walls = deepFreeze(roomWalls(144, 120));
    const d = placeDoor(walls, walls[0]!, P(72, 0));
    const objects = deepFreeze([...walls, d]);
    // W1's start moves from (0, 0) to (-12, 0) (W4 follows): the door keeps 72" and stands at x 60.
    const r = resizeWall(objects, ID.W1, 'start', 156);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const after = replace(objects, r.changed);
    const o = after.filter(isOpening)[0]!;
    expect(o.data.geometry.offset).toBeCloseTo(72, 9);
    expect(o.data.geometry.center.x).toBeCloseTo(60, 9);
    expectOnOffset(after);
  });

  it('EZD-3005 atWallOffset and wallOffsetOf', () => {
    const [w1, , w3] = roomWalls(144, 120);
    expect(atWallOffset(w3!, 44)).toEqual({ center: P(100, 120), hostWallId: ID.W3, axis: null, offset: 44 });
    expect(wallOffsetOf(w1!, P(30, 0))).toBe(30);
    expect(wallOffsetOf(w3!, P(100, 120))).toBe(44);
  });
});
