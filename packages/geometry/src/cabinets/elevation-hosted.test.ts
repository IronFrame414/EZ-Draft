// EZD-3012a (AC-EZD-3012a-2 "Two base cabinets at offsets 0 and 30, each 18" wide, give x 0 and 30, and
// cabinetRunLayout draws the second at x 30 with no countertop across the 12" gap"; AC-EZD-3012a-3). Hand figures: a
// 120" wall from (0,0) to (120,0), thickness to its right, so its left face is the wall's line. Boxes at offsets 0 and
// 30 cover 0-18 and 30-48, a 30 - 18 = 12" gap; each 34 1/2" box takes the 1 1/2" countertop, top 36".
import { describe, expect, it } from 'vitest';
import type { ModelObject } from '../schema';
import { createWallData } from '../walls/wall';
import { cabinetRunLayout } from './elevation';
import type { CabinetRun } from './run';
import { cabinetRunViews } from './run-view';

const LEVEL = '34234c39-7f4e-4f09-8b77-92e9c457f84b';
const WALL = 'aaf876ba-3f51-4bdc-a79b-74af4fe95f45';
let n = 0;
const nextId = () => `00000000-0000-4000-8000-${String(++n).padStart(12, '0')}`;

const wall = (): ModelObject => {
  const made = createWallData({
    start: { x: 0, y: 0 },
    end: { x: 120, y: 0 },
    level: LEVEL,
    thicknessSide: 'right',
  });
  if (!made.ok) throw new Error('wall');
  return { id: WALL, type: 'wall', data: made.data };
};

const b18 = (offset: number | null): ModelObject => ({
  id: nextId(),
  type: 'cabinet_box',
  data: {
    ...(offset === null
      ? {}
      : { geometry: { host: { kind: 'wall', wallId: WALL, side: 'left' }, offset } }),
    status: 'new',
    level: LEVEL,
    attributes: {
      code: 'B18',
      boxType: 'base',
      width: 18,
      depth: 24,
      height: 34.5,
      faceLayout: 'door_1',
      hingeSide: 'left',
      finishedEnds: 'none',
      catalogItemId: null,
      finish: null,
      group: 'base',
      counter: true,
    },
  },
});

const run = (
  members: ModelObject[],
  start = { x: 0, y: 0 },
  axis = { x: 1, y: 0 },
): CabinetRun => ({
  id: nextId(),
  type: 'cabinet_run',
  data: {
    geometry: { hostWallId: WALL, start, axis },
    level: LEVEL,
    attributes: { name: 'Back wall run', base: members.map((m) => m.id), upper: [] },
  },
});

describe('EZD-3012a cabinetRunLayout reads the run view', () => {
  it('AC-EZD-3012a-2: boxes at offsets 0 and 30 stand at x 0 and 30, the countertop stops at the 12" gap', () => {
    const a = b18(0);
    const b = b18(30);
    const r = run([a, b]);
    const objects = [wall(), a, b, r];
    const [view] = cabinetRunViews(objects, LEVEL);
    expect(view!.base.map((m) => [m.member.id, m.x])).toEqual([
      [a.id, 0],
      [b.id, 30],
    ]);
    const layout = cabinetRunLayout(r, objects);
    expect(layout.base.map((s) => [s.id, s.x, s.width])).toEqual([
      [a.id, 0, 18],
      [b.id, 30, 18],
    ]);
    expect(layout.chain).toEqual([
      { id: a.id, x: 0, width: 18 },
      { id: b.id, x: 30, width: 18 },
    ]);
    expect(layout.countertops).toEqual([
      { x: 0, width: 18, bottom: 34.5, top: 36 },
      { x: 30, width: 18, bottom: 34.5, top: 36 },
    ]);
    // The second box's door is drawn at its own x.
    expect(layout.base[1]!.faces[0]!.x).toBe(30);
  });

  it('a run drawn against the wall reads the same boxes from its own start: from (48,0) west, b at 0 and a at 30', () => {
    const a = b18(0);
    const b = b18(30);
    const r = run([a, b], { x: 48, y: 0 }, { x: -1, y: 0 });
    const layout = cabinetRunLayout(r, [wall(), a, b, r]);
    expect(layout.base.map((s) => [s.id, s.x])).toEqual([
      [b.id, 0],
      [a.id, 30],
    ]);
    expect(layout.countertops.map((c) => [c.x, c.width])).toEqual([
      [0, 18],
      [30, 18],
    ]);
  });

  it('AC-EZD-3012a-3: the same boxes with no host stand end to end from the run start, one 36" countertop', () => {
    const a = b18(null);
    const b = b18(null);
    const r = run([a, b]);
    const objects = [wall(), a, b, r];
    expect(cabinetRunViews(objects, LEVEL)).toEqual([]);
    const layout = cabinetRunLayout(r, objects);
    expect(layout.base.map((s) => s.x)).toEqual([0, 18]);
    expect(layout.countertops).toEqual([{ x: 0, width: 36, bottom: 34.5, top: 36 }]);
  });
});
