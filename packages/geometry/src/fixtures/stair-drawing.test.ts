// EZD-645 (AC-EZD-645-1 "A straight stair placed with 14 risers at 7 3/4 in. and 10 in. treads gives 13 tread-nosing
// lines and one UP walkline arrow in the drawing list, on the layer of its status"; vault/build/assumptions/EZD-645.md
// Settled "Stair plan symbol (no board)": outline, a line at each tread nosing (risers minus one on a straight stair),
// handrail lines on railed sides, walkline arrow with UP from the bottom nosing). Worked by hand:
// - bottom nosing middle (0, 0), going up +y, 36" wide: the outline runs x -18 to 18;
// - 14 risers give 13 treads, so 13 nosing lines at y 0, 10, 20, ... 120 (10" treads), and the top riser at
//   13 x 10 = 130 closes the outline (the bottom nosing line closes it at the bottom);
// - the walkline arrow runs (0, 0) to (0, 130), its head strokes from (-3, 124) and (3, 124) (6" back, 3" each side);
// - UP sits 6" below the bottom nosing, at (0, -6);
// - one handrail is the right side going up (+x here), 3" inside: x 15, y 0 to 130; both sides add x -15.
// Turned to go up +x from (100, 50): the right side going up is -y, so nosings run from (100 + 10k, 68) to
// (100 + 10k, 32).
import { describe, expect, it } from 'vitest';
import { buildDrawingList } from '../drawing/build';
import type { DrawingItem } from '../drawing/types';
import type { ModelObject, ObjectStatus, Point } from '../schema';
import { parseStoredObject, CURRENT_SCHEMA_VERSION } from '../schema';
import {
  moveStair,
  stairHandrailLines,
  stairItems,
  stairNosingLines,
  stairOutline,
  stairRunIn,
  type StairObject,
} from './stair-drawing';

const F1 = '34234c39-7f4e-4f09-8b77-92e9c457f84b';
const STAIR = '00000000-0000-4000-8000-000000000645';
const p = (x: number, y: number): Point => ({ x, y });

function stair(
  over: Partial<StairObject['data']['attributes']> = {},
  geometry: { point: Point; axis: Point } = { point: p(0, 0), axis: p(0, 1) },
  status: ObjectStatus = 'new',
): StairObject {
  const r = parseStoredObject({
    id: STAIR,
    type: 'stair',
    schema_version: CURRENT_SCHEMA_VERSION,
    data: {
      geometry,
      status,
      level: F1,
      attributes: {
        shape: 'straight',
        width: 36,
        riserCount: 14,
        riserHeight: 7.75,
        treadDepth: 10,
        solidRisers: true,
        handrails: 'none',
        headroom: 80,
        topLanding: 36,
        bottomLanding: 36,
        location: 'interior',
        nosingProjection: null,
        handrailHeight: null,
        handrailProfile: null,
        underStairEnclosed: null,
        existingHandrailSound: null,
        ...over,
      },
    },
  });
  if (!r.ok || r.object.type !== 'stair') throw new Error('stair did not parse');
  return r.object as StairObject;
}

const lines = (items: DrawingItem[]) =>
  items.flatMap((i) => (i.kind === 'line' ? [{ from: i.from, to: i.to }] : []));
// A line straight across the flight going up +y: both ends at the same y, x -18 to 18.
const across = (l: { from: Point; to: Point }) =>
  l.from.y === l.to.y && Math.min(l.from.x, l.to.x) === -18 && Math.max(l.from.x, l.to.x) === 18;

describe('EZD-645 stair plan symbol', () => {
  it('AC-1 14 risers at 7 3/4 in. and 10 in. treads: 13 nosing lines, the top riser at 130 in., one UP arrow', () => {
    const s = stair();
    expect(stairRunIn(s)).toBe(130);
    const nosings = stairNosingLines(s);
    expect(nosings).toHaveLength(13);
    nosings.forEach((n, k) => {
      expect(n.from).toEqual(p(-18, 10 * k));
      expect(n.to).toEqual(p(18, 10 * k));
    });
    expect(stairOutline(s)).toEqual([p(-18, 0), p(18, 0), p(18, 130), p(-18, 130)]);

    const items = stairItems(s, 10);
    expect(items.every((i) => i.layer === 'new' && i.objectId === STAIR)).toBe(true);
    const drawn = lines(items);
    // The lines straight across the flight: the 13 nosings below the top riser, and the top riser itself.
    const crossings = drawn.filter(across).map((l) => l.from.y);
    expect(crossings.filter((y) => y < 130).sort((a, b) => a - b)).toEqual(
      Array.from({ length: 13 }, (_, k) => 10 * k),
    );
    expect(crossings.filter((y) => y === 130)).toHaveLength(1);
    // The two outline sides.
    expect(drawn).toContainEqual({ from: p(-18, 0), to: p(-18, 130) });
    expect(drawn).toContainEqual({ from: p(18, 0), to: p(18, 130) });
    // One walkline arrow: the shaft from the bottom nosing to the top riser and two head strokes.
    expect(drawn.filter((l) => l.from.x === 0 && l.to.x === 0)).toEqual([
      { from: p(0, 0), to: p(0, 130) },
    ]);
    expect(drawn).toContainEqual({ from: p(-3, 124), to: p(0, 130) });
    expect(drawn).toContainEqual({ from: p(3, 124), to: p(0, 130) });
    // With no handrails: 3 outline lines + 13 nosings + 3 arrow strokes.
    expect(drawn).toHaveLength(19);
    const texts = items.filter((i) => i.kind === 'text');
    expect(texts).toHaveLength(1);
    expect(texts[0]).toMatchObject({ text: 'UP', at: p(0, -6), rotationDeg: 0 });
  });

  it('handrail lines on the railed sides, 3 in. inside', () => {
    expect(stairHandrailLines(stair({ handrails: 'none' }))).toEqual([]);
    expect(stairHandrailLines(stair({ handrails: 'one_side' }))).toEqual([
      { from: p(15, 0), to: p(15, 130) },
    ]);
    expect(stairHandrailLines(stair({ handrails: 'both_sides' }))).toEqual([
      { from: p(15, 0), to: p(15, 130) },
      { from: p(-15, 0), to: p(-15, 130) },
    ]);
    expect(lines(stairItems(stair({ handrails: 'both_sides' }), 10))).toHaveLength(21);
  });

  it('the symbol turns with the direction of travel', () => {
    const s = stair({}, { point: p(100, 50), axis: p(1, 0) });
    const nosings = stairNosingLines(s);
    expect(nosings).toHaveLength(13);
    nosings.forEach((n, k) => {
      expect(n.from.x).toBeCloseTo(100 + 10 * k, 9);
      expect(n.from.y).toBeCloseTo(68, 9);
      expect(n.to.x).toBeCloseTo(100 + 10 * k, 9);
      expect(n.to.y).toBeCloseTo(32, 9);
    });
    const text = stairItems(s, 10).find((i) => i.kind === 'text');
    expect(text?.kind === 'text' ? text.at : null).toEqual(p(94, 50));
  });

  it('AC-1 in the drawing list of its floor, on the layer of its status', () => {
    for (const status of ['existing', 'demo', 'new'] as const) {
      const objects: ModelObject[] = [
        { id: F1, type: 'floor', data: { name: 'Floor 1', order: 1 } },
        stair({}, undefined, status),
      ];
      const list = buildDrawingList(
        { objects },
        { level: F1, dimensionTextPt: 10, roomHatch: null, roomLabelPt: 11 },
      );
      const mine = list.items.filter((i) => i.objectId === STAIR);
      expect(mine.length, status).toBe(20);
      expect(mine.every((i) => i.layer === status), status).toBe(true);
      expect(lines(mine).filter(across).filter((l) => l.from.y < 130), status).toHaveLength(13);
      expect(mine.filter((i) => i.kind === 'text' && i.text === 'UP'), status).toHaveLength(1);
    }
  });

  it('a move shifts the bottom nosing and keeps the rest', () => {
    const s = stair({ handrails: 'one_side' });
    const moved = moveStair(s, p(24, -12));
    expect(moved.data.geometry).toEqual({ point: p(24, -12), axis: p(0, 1) });
    expect(moved.data.attributes).toEqual(s.data.attributes);
    expect(moved.data.status).toBe('new');
  });
});

describe('EZD-645 stair in the symbol key', () => {
  it('a floor with a stair lists Stair once', async () => {
    const { usedSymbols } = await import('../drawing/symbol-key');
    const rows = usedSymbols([stair(), moveStair(stair(), p(200, 0))], F1).map((s) => [
      s.id,
      s.label,
    ]);
    expect(rows).toEqual([['stair', 'Stair']]);
  });
});
